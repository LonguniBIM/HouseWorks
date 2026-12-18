"""Boundary and failure tests for adapted harness upgrades (Groups 1-4)."""

from __future__ import annotations

import json
import subprocess
import tarfile
from pathlib import Path
from typing import Any

import pytest

from harness.scripts import (
    build_verifier,
    codex_room_review,
    reviewer_canary,
    schema_utils,
    semantic_gate,
    semantic_gate_g4,
    task_runner,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def _init_git_repo(repo_dir: Path, files: dict[str, str], msg: str = "init") -> str:
    repo_dir.mkdir(parents=True, exist_ok=True)
    for rel, content in files.items():
        target = repo_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
    for cmd in (
        ["git", "-C", str(repo_dir), "init"],
        ["git", "-C", str(repo_dir), "config", "user.email", "hw@example.com"],
        ["git", "-C", str(repo_dir), "config", "user.name", "HouseWorks"],
        ["git", "-C", str(repo_dir), "add", "."],
        ["git", "-C", str(repo_dir), "commit", "-m", msg],
    ):
        subprocess.run(cmd, check=True, capture_output=True)
    return subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def test_schema_utils_needs_full_harness_suite_and_changed_files(tmp_path: Path) -> None:
    """Unified suite selection distinguishes product commits from harness/.agents/AGENTS.md commits."""
    assert schema_utils.needs_full_harness_suite(None) is True
    assert schema_utils.needs_full_harness_suite(["frontend/src/App.tsx", "worker/src/index.ts"]) is False
    assert schema_utils.needs_full_harness_suite(["packages/domain/math.ts", "supabase/migrations/001.sql"]) is False
    assert schema_utils.needs_full_harness_suite(["harness/scripts/build_verifier.py"]) is True
    assert schema_utils.needs_full_harness_suite([".agents/hooks.json"]) is True
    assert schema_utils.needs_full_harness_suite(["AGENTS.md"]) is True

    repo = tmp_path / "repo"
    sha = _init_git_repo(repo, {"frontend/src/a.ts": "export const a = 1;\n"})
    changed = schema_utils.changed_files_for_commit(repo, sha)
    assert changed == ["frontend/src/a.ts"]
    assert schema_utils.changed_files_for_commit(repo, "--bad-flag") is None


def test_schema_utils_tar_link_filter_rejects_absolute_and_traversal() -> None:
    """TarInfo filter blocks absolute and parent-traversing symlinks/hardlinks while keeping safe links."""
    abs_sym = tarfile.TarInfo("bad_abs")
    abs_sym.type = tarfile.SYMTYPE
    abs_sym.linkname = "/etc/passwd"
    assert schema_utils._is_unsafe_tar_link(abs_sym) is True

    up_sym = tarfile.TarInfo("bad_up")
    up_sym.type = tarfile.SYMTYPE
    up_sym.linkname = "../secret.env"
    assert schema_utils._is_unsafe_tar_link(up_sym) is True

    safe_sym = tarfile.TarInfo("ok_rel")
    safe_sym.type = tarfile.SYMTYPE
    safe_sym.linkname = "sibling.txt"
    assert schema_utils._is_unsafe_tar_link(safe_sym) is False

    reg = tarfile.TarInfo("regular.txt")
    reg.type = tarfile.REGTYPE
    assert schema_utils._is_unsafe_tar_link(reg) is False


def test_build_verifier_suite_selection_and_xdist_fail_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Product commits pick CORE_HARNESS_GUARD_TESTS; missing xdist on full suite fails closed BLOCKED."""
    repo = tmp_path / "hw_bv"
    files = {
        "frontend/src/main.ts": "export const x = 1;\n",
        "harness/scripts/arch_check.py": "import sys; print('{}'); sys.exit(0)\n",
    }
    for rel in build_verifier.CORE_HARNESS_GUARD_TESTS:
        files[rel] = "def test_ok():\n    assert 1 + 1 == 2\n"
    sha = _init_git_repo(repo, files)

    assert build_verifier._select_harness_pytest_targets(repo, ["frontend/src/main.ts"]) == list(
        build_verifier.CORE_HARNESS_GUARD_TESTS
    )
    assert build_verifier._select_harness_pytest_targets(repo, ["harness/scripts/arch_check.py"]) == list(
        build_verifier.FULL_HARNESS_SUITE
    )
    assert build_verifier._select_harness_pytest_targets(
        repo, ["frontend/src/main.ts"], force_full=True
    ) == list(build_verifier.FULL_HARNESS_SUITE)

    # Simulate missing pytest-xdist on full_harness_tests=True -> must fail closed BLOCKED (exit 2)
    monkeypatch.setattr(build_verifier, "_xdist_available", lambda *_a, **_kw: False)
    monkeypatch.setattr(
        build_verifier,
        "_run_step",
        lambda name, cmd, cwd, **_kw: {
            "name": name,
            "command": cmd,
            "cwd": str(cwd),
            "status": "PASSED",
            "exit_code": 0,
            "duration_ms": 1,
            "stdout_sha256": "0" * 64,
            "stderr_sha256": "0" * 64,
            "summary": "ok",
        },
    )
    report = build_verifier.run_verifier(repo, phase=0, commit_sha=sha, full_harness_tests=True)
    assert report["status"] == "BLOCKED"
    pytest_steps = [s for s in report["steps"] if s["name"] == "harness_pytest"]
    assert len(pytest_steps) == 1
    assert pytest_steps[0]["status"] == "BLOCKED"
    assert pytest_steps[0]["exit_code"] == 2
    assert "pytest-xdist" in pytest_steps[0]["summary"]


def test_g3_auto_sync_ledger_and_task_runner_deadlines(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """VERIFIED G3 syncs ledger.json to REVIEW_FROZEN_G4 without overriding halted states, and scales timeouts."""
    repo = tmp_path / "hw_sync"
    (repo / "harness").mkdir(parents=True)
    (repo / "harness" / "model-policy.json").write_text(
        (REPO_ROOT / "harness" / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    run_dir = repo / "harness" / "runs" / "hw-sync-1"
    run_dir.mkdir(parents=True)
    base_sha = "a" * 40
    cand_sha = "b" * 40
    (run_dir / "packet.md").write_text("# Task Packet\n", encoding="utf-8")
    (run_dir / "readiness.json").write_text(
        json.dumps(
            {
                "status": "VALID",
                "root_task_id": "hw-sync-1",
                "task_id": "hw-sync-1",
                "packet_version": 1,
                "base_sha": base_sha,
                "budget_usd": 6.0,
            }
        ),
        encoding="utf-8",
    )
    out_path = run_dir / "verifier.json"
    report = {"status": "VERIFIED", "git_sha": cand_sha}

    ledger_path = build_verifier._sync_g3_ledger_if_applicable(
        report=report,
        out_path=out_path,
        repo_root=repo,
    )
    assert ledger_path is not None and ledger_path.is_file()
    ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    assert ledger["state"] == "REVIEW_FROZEN_G4"
    assert ledger["candidate_sha"] == cand_sha

    # Halted ledger state must NOT be overwritten
    ledger["state"] = "PAUSED_BUDGET"
    ledger_path.write_text(json.dumps(ledger, indent=2), encoding="utf-8")
    res_halted = task_runner.sync_ledger_for_verified_g3(
        root_task_id="hw-sync-1",
        task_id="hw-sync-1",
        packet_version=1,
        base_sha=base_sha,
        candidate_sha="c" * 40,
        repo_root=repo,
    )
    assert res_halted is None
    assert json.loads(ledger_path.read_text(encoding="utf-8"))["state"] == "PAUSED_BUDGET"

    # Verify timeout scaling in run_verifier_gate_step
    captured: list[tuple[list[str], float | None]] = []

    def _fake_managed(stage: str, cmd: list[str], **_kw: Any) -> subprocess.CompletedProcess[str]:
        captured.append((cmd, _kw.get("timeout_override")))
        return subprocess.CompletedProcess(cmd, 0, stdout="{}", stderr="")

    monkeypatch.setattr(task_runner, "run_managed_stage_cmd", _fake_managed)
    monkeypatch.setattr(task_runner, "changed_files_for_commit", lambda _r, _s: ["frontend/src/App.tsx"])
    task_runner.run_verifier_gate_step(phase=1, commit_sha=cand_sha, out_json=out_path, repo_root=repo)
    assert captured[-1][1] == 600

    monkeypatch.setattr(task_runner, "changed_files_for_commit", lambda _r, _s: ["harness/scripts/receipt.py"])
    task_runner.run_verifier_gate_step(phase=1, commit_sha=cand_sha, out_json=out_path, repo_root=repo)
    assert captured[-1][1] == 900
    assert "600" in captured[-1][0]
    assert "900" in captured[-1][0]


def test_semantic_gate_layer_tags_lockstep_and_projection_loss_telemetry(tmp_path: Path) -> None:
    """Layer tags cover config/tests/docs, stay in lockstep with G4.5, and log projection-loss telemetry."""
    all_tags = semantic_gate.map_paths_to_layer_tags(
        [
            "packages/domain/scoring.ts",
            "supabase/migrations/001.sql",
            "worker/src/index.ts",
            "frontend/src/App.tsx",
            "harness/scripts/brief_gate.py",
            "package.json",
            "frontend/src/App.test.tsx",
            "docs/ROADMAP.md",
        ]
    )
    assert set(all_tags) == {
        "layer:domain",
        "layer:supabase",
        "layer:worker",
        "layer:frontend",
        "layer:harness",
        "layer:config",
        "layer:tests",
        "layer:docs",
    }
    assert set(all_tags).issubset(set(semantic_gate_g4.FINDING_LAYER_PRECEDENCE))

    # Readiness status parity accepts both VALID and READY
    run_dir = tmp_path / "harness" / "runs" / "t-valid"
    run_dir.mkdir(parents=True)
    pkt = run_dir / "packet.md"
    pkt.write_text("# Packet\n", encoding="utf-8")
    pkt_sha = semantic_gate.sha256_bytes(pkt.read_bytes())
    rdy = run_dir / "readiness.json"
    rdy.write_text(json.dumps({"status": "VALID", "packet_sha256": pkt_sha}), encoding="utf-8")
    found_pkt, found_rdy = semantic_gate._extract_packet_and_readiness_from_brief(
        "Read harness/runs/t-valid/packet.md and harness/runs/t-valid/readiness.json",
        repo_root=tmp_path,
    )
    assert found_pkt == pkt.resolve()
    assert found_rdy == rdy.resolve()

    # Projection rejection records telemetry loss under lock with error_detail=None
    state_dir = tmp_path / "state"
    ok, warn = semantic_gate.append_telemetry_loss(
        state_dir=state_dir,
        root_task_id="t-loss",
        task_id="t-loss",
        packet_version=1,
        readiness_sha256="a" * 64,
        policy_sha256="b" * 64,
        loss_reason="packet_projection_rejected",
    )
    assert ok is True and warn is None
    assert (state_dir / "telemetry-loss.jsonl.lock").exists()
    lines = (state_dir / "telemetry-loss.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    assert json.loads(lines[0])["loss_reason"] == "packet_projection_rejected"


def test_semantic_gate_g4_single_lock_bootstrap_missing_ledger(tmp_path: Path) -> None:
    """G4.5 atomically bootstraps missing retry ledgers on finalized CHANGES_REQUESTED and refuses otherwise."""
    repo = tmp_path / "hw_g4"
    (repo / "harness").mkdir(parents=True)
    (repo / "harness" / "model-policy.json").write_text(
        (REPO_ROOT / "harness" / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    run_dir = repo / "harness" / "runs" / "hw-retry-1"
    review_dir = run_dir / "review-r1"
    review_dir.mkdir(parents=True)

    base_sha = "1" * 40
    rev_sha = "2" * 40
    readiness_path = run_dir / "readiness.json"
    readiness_path.write_text(
        json.dumps(
            {
                "status": "VALID",
                "root_task_id": "hw-retry-1",
                "task_id": "hw-retry-1",
                "packet_version": 1,
                "base_sha": base_sha,
                "budget_usd": 6.0,
            }
        ),
        encoding="utf-8",
    )
    review_path = review_dir / "consolidated-review.json"
    review_path.write_text(
        json.dumps(
            {
                "review_gate_status": "CHANGES_REQUESTED",
                "blocking_open_count": 1,
                "revision_sha": rev_sha,
            }
        ),
        encoding="utf-8",
    )
    tracker_path = run_dir / "g4-tracker.json"
    tracker_path.write_text(
        json.dumps(
            {
                "g4_rounds_total": 1,
                "completed_attempts": {
                    review_dir.resolve().as_posix(): {"candidate_sha": rev_sha},
                },
            }
        ),
        encoding="utf-8",
    )
    ledger_path = run_dir / "ledger.json"

    # Must bootstrap cleanly when missing
    bootstrapped = semantic_gate_g4.bootstrap_missing_g4_ledger_if_applicable(
        review_path=review_path,
        ledger_path=ledger_path,
        tracker_path=tracker_path,
        readiness_path=readiness_path,
        repo_root=repo,
    )
    assert bootstrapped is True
    assert ledger_path.is_file()
    ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    assert ledger["state"] == "ACTIVE_PEER_G1"
    assert ledger["last_g4_status"] == "CHANGES_REQUESTED"
    assert ledger["g4_rounds_total"] == 1
    assert any(ev["kind"] == "G4_CHANGES_REQUESTED_BOOTSTRAP" for ev in ledger["events"])

    # Second call when ledger already exists must return False (idempotent no-op)
    assert (
        semantic_gate_g4.bootstrap_missing_g4_ledger_if_applicable(
            review_path=review_path,
            ledger_path=ledger_path,
            tracker_path=tracker_path,
            readiness_path=readiness_path,
            repo_root=repo,
        )
        is False
    )

    # Path outside harness/runs/ must be refused
    outside_ledger = tmp_path / "ledger.json"
    assert (
        semantic_gate_g4.bootstrap_missing_g4_ledger_if_applicable(
            review_path=review_path,
            ledger_path=outside_ledger,
            tracker_path=tracker_path,
            readiness_path=readiness_path,
            repo_root=repo,
        )
        is False
    )
    assert not outside_ledger.exists()


def test_codex_room_and_canary_contract_helpers(tmp_path: Path) -> None:
    """Execution contract digest, wire metadata extraction, and critical security guard behave deterministically."""
    d1 = codex_room_review.compute_execution_contract_sha256(
        backend="agy",
        model="claude-opus-5-5-high",
        parallel_passes=False,
        launch_stagger_sec=0.0,
        quota_pool="anthropic_agy",
        max_transient_retries=1,
        review_script_sha256="a" * 64,
        sync_script_sha256="b" * 64,
        pass1_prompt_sha256="c" * 64,
        pass2_prompt_sha256="d" * 64,
        schema_sha256="e" * 64,
    )
    assert reviewer_canary._is_valid_contract_sha256(d1) is True
    assert reviewer_canary._is_valid_contract_sha256("not-a-sha") is False

    raw = tmp_path / "pass1.raw.jsonl"
    raw.write_text(
        json.dumps({"init": {"model": "claude-opus-5-5-high", "conversation_id": "conv-123"}}) + "\n",
        encoding="utf-8",
    )
    assert codex_room_review._extract_pass_raw_metadata(raw) == ("claude-opus-5-5-high", "conv-123")
    assert reviewer_canary._extract_wire_metadata(raw) == ("claude-opus-5-5-high", "conv-123")

    assert (
        codex_room_review._is_critical_security_or_secret_finding(
            {"severity": "critical", "title": "SEC-001 browser imports SUPABASE_SERVICE_ROLE_KEY"}
        )
        is True
    )
    assert (
        codex_room_review._is_critical_security_or_secret_finding(
            {"severity": "medium", "title": "Minor CSS alignment"}
        )
        is False
    )
