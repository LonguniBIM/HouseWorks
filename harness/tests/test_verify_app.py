"""Tests for verify_app.py doctor diagnostics and launch pre-S1 safety."""

from __future__ import annotations

from pathlib import Path

from harness.scripts.verify_app import cmd_launch, run_doctor


def test_verify_app_doctor_succeeds_on_houseworks_repo(tmp_path: Path) -> None:
    """run_doctor passes on HouseWorks root with active hooks, model-policy, specs, and agy primary."""
    repo_root = Path(__file__).resolve().parents[2]
    report = run_doctor(repo_root, tmp_path / "rt")
    assert report["ok"] is True, report
    assert report["specs_present"] is True
    assert report["hooks"]["ok"] is True
    assert report["hooks"]["deny_probe"] == "deny"
    assert report["hooks"]["allow_probe"] == "allow"
    assert report["model_policy"]["ok"] is True
    assert report["codex_room_assets_ok"] is True
    assert report["tools"]["agy"] is not None


def test_verify_app_launch_blocks_cleanly_before_s1_runtime_exists(tmp_path: Path) -> None:
    """Launch refuses with exit code 2 when no worker/frontend/root package.json exists yet."""
    assert cmd_launch(tmp_path, 18499, "auto") == 2
