"""Tests for receipt.py covering NC-6/NC-8 SHA-pinned receipt gating and frozen cleanup."""

from __future__ import annotations

import json
from pathlib import Path

from harness.scripts import task_runner
from harness.scripts.receipt import cleanup_verified_frozen_trees, evaluate_receipt


def test_evaluate_receipt_verifies_aligned_phase0_artifacts_and_blocks_mismatch(tmp_path: Path) -> None:
    """Receipt returns VERIFIED only when verifier and review candidate SHAs match; mismatched SHAs block."""
    base_sha = "1" * 40
    cand_sha = "a" * 40
    wrong_sha = "b" * 40

    verifier_ok = {
        "phase": 0,
        "git_sha": cand_sha,
        "status": "VERIFIED",
        "source_mode": "frozen_commit_archive",
        "worktree_dirty": False,
        "frozen_tree_sha256": "c" * 64,
        "steps": [
            {"name": "arch_check", "status": "PASSED", "exit_code": 0},
            {"name": "harness_ruff", "status": "PASSED", "exit_code": 0},
            {"name": "harness_pytest", "status": "PASSED", "exit_code": 0},
        ],
    }
    review_ok = {
        "revision_sha": cand_sha,
        "frozen_tree_sha256": "c" * 64,
        "passes_completed": 2,
        "independent_contexts": True,
        "blocking_open_count": 0,
        "unsupported_count": 0,
        "review_gate_status": "PASSED",
        "errors": [],
        "findings": [],
        "consolidated_findings": [],
    }

    verified = evaluate_receipt(
        task_id="hw-s0",
        phase=0,
        base_sha=base_sha,
        candidate_sha=cand_sha,
        verifier_data=verifier_ok,
        review_data=review_ok,
        repo_root=tmp_path,
        require_frozen=True,
        verify_red_proof=False,
    )
    assert verified["conclusion"] == "VERIFIED", verified["blockers"] + verified["failures"]

    # NC-6: Stale review SHA blocks receipt even when verifier passed
    review_stale = dict(review_ok, revision_sha=wrong_sha)
    blocked = evaluate_receipt(
        task_id="hw-s0",
        phase=0,
        base_sha=base_sha,
        candidate_sha=cand_sha,
        verifier_data=verifier_ok,
        review_data=review_stale,
        repo_root=tmp_path,
        require_frozen=True,
        verify_red_proof=False,
    )
    assert blocked["conclusion"] == "BLOCKED"
    issues = blocked["blockers"] + blocked["failures"]
    assert any("mismatch" in r.lower() or wrong_sha in r for r in issues)


def test_evaluate_receipt_phase1_requires_app_step_and_cleanup_deletes_only_verified_frozen(
    tmp_path: Path,
) -> None:
    """Phase >= 1 blocks without HouseWorks app step; cleanup removes frozen/houseworks after VERIFIED."""
    base_sha = "1" * 40
    cand_sha = "a" * 40
    verifier_no_app = {
        "phase": 1,
        "git_sha": cand_sha,
        "status": "VERIFIED",
        "source_mode": "worktree",
        "steps": [
            {"name": "arch_check", "status": "PASSED", "exit_code": 0},
            {"name": "harness_ruff", "status": "PASSED", "exit_code": 0},
            {"name": "harness_pytest", "status": "PASSED", "exit_code": 0},
        ],
    }
    res_p1 = evaluate_receipt(
        task_id="hw-s1",
        phase=1,
        base_sha=base_sha,
        candidate_sha=cand_sha,
        verifier_data=verifier_no_app,
        review_data=None,
        repo_root=tmp_path,
    )
    assert res_p1["conclusion"] == "BLOCKED"

    # Cleanup test on frozen/houseworks requires published receipt.json, receipt.md, and VERIFIED ledger
    run_dir = tmp_path / "harness" / "runs" / "hw-s0"
    frozen_hw = run_dir / "frozen" / "houseworks"
    frozen_hw.mkdir(parents=True)
    (frozen_hw / "marker.txt").write_text("temp frozen file\n", encoding="utf-8")
    audit_file = run_dir / "consolidated-review.json"
    audit_file.write_text(json.dumps({"revision_sha": cand_sha}), encoding="utf-8")
    receipt_obj = {"conclusion": "VERIFIED", "task_id": "hw-s0", "candidate_sha": cand_sha}
    (run_dir / "receipt.json").write_text(json.dumps(receipt_obj), encoding="utf-8")
    (run_dir / "receipt.md").write_text("# Verified Receipt\n", encoding="utf-8")
    ledger_path = run_dir / "ledger.json"
    task_runner.save_ledger(
        ledger_path,
        {
            "task_id": "hw-s0",
            "root_task_id": "hw-s0",
            "state": "VERIFIED",
            "candidate_sha": cand_sha,
            "budget_limit_usd": 5.0,
            "spent_api_equiv_usd": 0.0,
            "events": [{"kind": "G5_VERIFIED", "detail": {"candidate_sha": cand_sha}}],
        },
    )

    cleanup_res = cleanup_verified_frozen_trees(
        receipt_data=receipt_obj,
        repo_root=tmp_path,
        task_id="hw-s0",
        out_dir=run_dir,
        ledger_path=ledger_path,
    )
    assert cleanup_res["status"] == "CLEANED", cleanup_res
    assert not frozen_hw.exists()
    assert audit_file.is_file()
