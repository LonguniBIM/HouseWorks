"""Tests for build_verifier.py covering Phase 0, Phase >= 1 gating, and Vitest validation."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from harness.scripts.build_verifier import _validate_vitest_report, run_verifier


def test_validate_vitest_report_rejects_zero_tests_and_accepts_real_pass(tmp_path: Path) -> None:
    """Ensure --passWithNoTests (numTotalTests=0) or failed suites fail JSON report validation."""
    empty_report = tmp_path / "empty.json"
    empty_report.write_text(
        json.dumps(
            {
                "success": True,
                "numFailedTestSuites": 0,
                "numFailedTests": 0,
                "numTotalTests": 0,
                "numPassedTests": 0,
            }
        ),
        encoding="utf-8",
    )
    ok_empty, err_empty, _ = _validate_vitest_report(empty_report)
    assert ok_empty is False
    assert "0" in err_empty or "numTotalTests" in err_empty

    failed_report = tmp_path / "failed.json"
    failed_report.write_text(
        json.dumps(
            {
                "success": True,
                "numFailedTestSuites": 1,
                "numFailedTests": 0,
                "numTotalTests": 2,
                "numPassedTests": 2,
            }
        ),
        encoding="utf-8",
    )
    ok_failed, err_failed, _ = _validate_vitest_report(failed_report)
    assert ok_failed is False
    assert "numFailedTestSuites" in err_failed

    good_report = tmp_path / "good.json"
    good_report.write_text(
        json.dumps(
            {
                "success": True,
                "numFailedTestSuites": 0,
                "numFailedTests": 0,
                "numTotalTests": 3,
                "numPassedTests": 3,
            }
        ),
        encoding="utf-8",
    )
    ok_good, err_good, counts = _validate_vitest_report(good_report)
    assert ok_good is True, err_good
    assert counts == {
        "numTotalTests": 3,
        "numPassedTests": 3,
        "numFailedTests": 0,
        "numFailedTestSuites": 0,
    }


def test_build_verifier_phase0_frozen_and_phase1_blocked_without_app(tmp_path: Path) -> None:
    """Phase 0 passes on a clean frozen harness commit; Phase 1 returns BLOCKED when app suite is absent."""
    repo = tmp_path / "hw"
    (repo / "harness" / "scripts").mkdir(parents=True)
    (repo / "harness" / "tests").mkdir(parents=True)

    scripts_src = Path(__file__).resolve().parents[1] / "scripts"
    for mod in ("__init__.py", "arch_check.py", "schema_utils.py", "codex_room_sync.py"):
        (repo / "harness" / "scripts" / mod).write_text(
            (scripts_src / mod).read_text(encoding="utf-8"), encoding="utf-8"
        )
    (repo / "harness" / "__init__.py").write_text("", encoding="utf-8")
    (repo / "harness" / "tests" / "__init__.py").write_text("", encoding="utf-8")
    (repo / "harness" / "tests" / "test_smoke_unit.py").write_text(
        "def test_add() -> None:\n    assert 2 + 3 == 5\n", encoding="utf-8"
    )
    (repo / "pyproject.toml").write_text(
        (Path(__file__).resolve().parents[2] / "pyproject.toml").read_text(encoding="utf-8"),
        encoding="utf-8",
    )

    for cmd in (
        ["git", "-C", str(repo), "init"],
        ["git", "-C", str(repo), "config", "user.email", "hw@example.com"],
        ["git", "-C", str(repo), "config", "user.name", "HW"],
        ["git", "-C", str(repo), "add", "."],
        ["git", "-C", str(repo), "commit", "-m", "s0"],
    ):
        subprocess.run(cmd, check=True, capture_output=True)

    phase0 = run_verifier(repo, phase=0, strict_clean=True, commit_sha="HEAD")
    assert phase0["status"] == "VERIFIED", phase0
    assert phase0["source_mode"] == "frozen_commit_archive"

    phase1 = run_verifier(repo, phase=1, strict_clean=True, commit_sha="HEAD")
    assert phase1["status"] == "BLOCKED"
    assert any(s["name"] == "app_suite" and s["status"] == "BLOCKED" for s in phase1["steps"])
