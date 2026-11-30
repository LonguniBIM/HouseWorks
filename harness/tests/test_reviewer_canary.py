"""Tests for HouseWorks reviewer_canary.py synthetic cases."""

from __future__ import annotations

from pathlib import Path

from harness.scripts.reviewer_canary import CANARY_CASES, _create_synthetic_repo


def test_canary_cases_cover_four_houseworks_scenarios(tmp_path: Path) -> None:
    """All 4 HouseWorks canary specs materialize clean base->candidate git histories."""
    assert len(CANARY_CASES) == 4
    case_ids = [c.case_id for c in CANARY_CASES]
    assert case_ids == [
        "case1_clean_reward_calculator",
        "case2_pass1_partial_mutation_bug",
        "case3_sec001_secret_exposure",
        "case4_weak_mock_sut_tests",
    ]
    assert CANARY_CASES[0].expected_status == "PASSED"
    assert all(c.expected_status == "CHANGES_REQUESTED" for c in CANARY_CASES[1:])
    assert CANARY_CASES[2].require_pass2_blocking is True

    repo_dir = tmp_path / "canary_case1"
    base_sha, cand_sha = _create_synthetic_repo(repo_dir, CANARY_CASES[0])
    assert len(base_sha) == 40
    assert len(cand_sha) == 40
    assert base_sha != cand_sha
    assert (repo_dir / "packages" / "domain" / "scoring.py").is_file()
