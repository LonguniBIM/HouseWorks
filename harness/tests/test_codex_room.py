"""Tests for codex_room_review.py covering NC-6, NC-7, and Opus primary -> Carbon fallback."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

from harness.scripts import codex_room_review
from harness.scripts.codex_room_sync import load_model_policy


def _git(repo: Path, *args: str) -> str:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"git {args} failed: {proc.stderr or proc.stdout}"
    return proc.stdout.strip()


def _make_pass_payload(
    sha: str,
    lens: str,
    *,
    verdict: str = "APPROVE",
    findings: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "revision_sha": sha,
        "lens": lens,
        "verdict": verdict,
        "summary": f"{lens} evaluated {sha}",
        "findings": findings or [],
        "test_quality_issues": [],
        "unverified_areas": [],
    }


def _create_mini_review_repo(tmp_path: Path) -> tuple[Path, str, str]:
    repo = tmp_path / "hw_repo"
    (repo / "harness" / "scripts").mkdir(parents=True)
    (repo / "packages" / "domain").mkdir(parents=True)
    (repo / "harness" / "model-policy.json").write_text(
        (Path(__file__).resolve().parents[1] / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    (repo / "packages" / "domain" / "scoring.py").write_text("SCALE = 6\n", encoding="utf-8")
    _git(repo, "init")
    _git(repo, "config", "user.email", "hw@example.com")
    _git(repo, "config", "user.name", "HouseWorks")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "base")
    base_sha = _git(repo, "rev-parse", "HEAD")

    (repo / "packages" / "domain" / "scoring.py").write_text("SCALE = 6\nRATE = 1\n", encoding="utf-8")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "candidate")
    cand_sha = _git(repo, "rev-parse", "HEAD")
    return repo, base_sha, cand_sha


def test_houseworks_model_policy_primary_opus_and_neon_fallback() -> None:
    """Verify model-policy.json sets AGY claude-opus-5-5-high primary and gemini-4-neon-medium fallback."""
    repo_root = Path(__file__).resolve().parents[2]
    policy, excluded, err = load_model_policy(repo_root, require_exists=True)
    assert err is None
    backend, model, cfg_err = codex_room_review.extract_primary_reviewer_config(policy, excluded)
    assert cfg_err is None
    assert backend == "agy"
    assert model == "claude-opus-5-5-high"

    routes, routes_err = codex_room_review.extract_qualified_routes(policy, excluded)
    assert routes_err is None
    assert routes == ["gemini-4-neon-medium"]
    assert codex_room_review.resolve_quota_pool("claude-opus-5-5-high", policy) == "anthropic_agy"
    assert codex_room_review.resolve_quota_pool("gemini-4-neon-medium", policy) == "gemini_agy"
    route_cfg = codex_room_review.resolve_route_execution_settings(policy, "agy", "gemini-4-neon-medium")
    assert route_cfg["parallel_passes"] is False


def test_extract_primary_reviewer_rejects_excluded_model() -> None:
    """MOD-001: Excluded models configured in independent_reviewer_primary are blocked."""
    bad_policy = {
        "roles": {
            "independent_reviewer_primary": {
                "backend": "agy",
                "selected_model": "gemini-3.8-flash-high",
            }
        }
    }
    _, _, err = codex_room_review.extract_primary_reviewer_config(bad_policy, ("gemini-3.8-flash",))
    assert err is not None
    assert "MOD-001" in err


def test_consolidate_reviews_nc6_rejects_stale_sha_and_single_pass_blocking() -> None:
    """NC-6 & single-pass rule: Stale SHA returns BLOCKED; single blocking pass returns CHANGES_REQUESTED."""
    real_sha = "a" * 40
    stale_sha = "b" * 40
    p1_stale = _make_pass_payload(stale_sha, "correctness_and_tests")
    p2_ok = _make_pass_payload(real_sha, "security_and_invariants")

    stale_report = codex_room_review.consolidate_reviews(
        p1_stale, p2_ok, expected_sha=real_sha, verify_reproduction=False
    )
    assert stale_report["review_gate_status"] == "BLOCKED"
    assert any("revision_sha mismatch" in e for e in stale_report["errors"])

    finding = {
        "id": "HW-1",
        "severity": "critical",
        "category": "SEC-001",
        "file": "frontend/src/api.ts",
        "line_start": 1,
        "line_end": 1,
        "title": "Exposed SUPABASE_SERVICE_ROLE_KEY in frontend",
        "behavior_affected": "Browser API client leaks secret",
        "trigger_condition": "Always",
        "evidence": "process.env.SUPABASE_SERVICE_ROLE_KEY",
        "verification_method": "Inspect file",
        "reproduction": None,
        "plan_ref": "SEC-001",
    }
    p1_clean = _make_pass_payload(real_sha, "correctness_and_tests", verdict="APPROVE")
    p2_sec = _make_pass_payload(
        real_sha, "security_and_invariants", verdict="CHANGES_REQUESTED", findings=[finding]
    )
    mixed = codex_room_review.consolidate_reviews(
        p1_clean, p2_sec, expected_sha=real_sha, verify_reproduction=False
    )
    assert mixed["review_gate_status"] == "CHANGES_REQUESTED", mixed["errors"]
    assert mixed["blocking_open_count"] == 1


def test_main_auto_runs_opus_primary_and_falls_back_only_on_quota(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify --backend auto tries claude-opus-5-5-high first and falls back to gemini-4-carbon-high ONLY on quota."""
    repo, base_sha, cand_sha = _create_mini_review_repo(tmp_path)
    monkeypatch.setattr(codex_room_review, "resolve_agy_command", lambda: ["agy"])

    def _run_scenario(mode: str, out_sub: str) -> tuple[int, dict[str, Any], list[tuple[str, str]]]:
        calls: list[tuple[str, str]] = []

        def fake_agy_pass(**kwargs: Any) -> dict[str, Any] | None:
            model = str(kwargs["model"])
            pass_name = str(kwargs["pass_name"])
            lens = codex_room_review.PASS_LENS_MAP[pass_name]
            out_dir = Path(kwargs["out_dir"])
            calls.append((pass_name, model))

            if mode == "quota_fallback" and model == "claude-opus-5-5-high":
                (out_dir / f"{pass_name}.stderr.log").write_text(
                    'AGY_ERROR: {"error_code": 429, "status": "RESOURCE_EXHAUSTED", "short_error": "quota exhausted"}\n',
                    encoding="utf-8",
                )
                return None
            if mode == "auth_error" and model == "claude-opus-5-5-high":
                (out_dir / f"{pass_name}.stderr.log").write_text(
                    'AGY_ERROR: {"error_code": 401, "status": "UNAUTHENTICATED", "short_error": "invalid credentials"}\n',
                    encoding="utf-8",
                )
                return None

            payload = _make_pass_payload(cand_sha, lens, verdict="APPROVE")
            (out_dir / f"{pass_name}.json").write_text(json.dumps(payload), encoding="utf-8")
            return payload

        monkeypatch.setattr(codex_room_review, "_run_agy_pass", fake_agy_pass)
        out_dir = tmp_path / out_sub
        rc = codex_room_review.main(
            [
                "--backend",
                "auto",
                "--repo-root",
                str(repo),
                "--commit",
                cand_sha,
                "--base",
                base_sha,
                "--task-id",
                f"t-{out_sub}",
                "--out-dir",
                str(out_dir),
            ]
        )
        report = json.loads((out_dir / "consolidated-review.json").read_text(encoding="utf-8"))
        return rc, report, calls

    rc1, rep1, calls1 = _run_scenario("primary_ok", "out_primary")
    assert rc1 == 0, rep1
    assert rep1["review_gate_status"] == "PASSED"
    assert rep1["review_model"] == "claude-opus-5-5-high"
    assert rep1["fallback_used"] is False
    assert all(m == "claude-opus-5-5-high" for _, m in calls1)

    rc2, rep2, calls2 = _run_scenario("quota_fallback", "out_quota")
    assert rc2 == 0, rep2
    assert rep2["review_gate_status"] == "PASSED"
    assert rep2["review_model"] == "gemini-4-neon-medium"
    assert rep2["fallback_used"] is True
    assert calls2[0][1] == "claude-opus-5-5-high"
    assert any(m == "gemini-4-neon-medium" for _, m in calls2)

    # NC-7: AUTH_ERROR never falls back to gemini-4-neon-medium
    rc3, rep3, calls3 = _run_scenario("auth_error", "out_auth")
    assert rc3 == 2
    assert rep3["review_gate_status"] == "BLOCKED_AUTH"
    assert rep3["fallback_used"] is False
    assert all(m == "claude-opus-5-5-high" for _, m in calls3)
