"""Tests for red_proof_verifier.py covering NC-8 RED->GREEN proof enforcement."""

from __future__ import annotations

import subprocess
from pathlib import Path

from harness.scripts.red_proof_verifier import verify_red_proof_in_frozen_trees


def _git(repo: Path, *args: str) -> str:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"git {args} failed: {proc.stderr or proc.stdout}"
    return proc.stdout.strip()


def _init_git_pair(
    tmp_path: Path,
    *,
    buggy_impl: str,
    fixed_impl: str,
    test_code: str,
) -> tuple[Path, str, str]:
    repo = tmp_path / "repo"
    (repo / "packages" / "domain" / "tests").mkdir(parents=True)
    (repo / "packages" / "__init__.py").write_text("", encoding="utf-8")
    (repo / "packages" / "domain" / "__init__.py").write_text("", encoding="utf-8")
    (repo / "packages" / "domain" / "tests" / "__init__.py").write_text("", encoding="utf-8")
    (repo / "packages" / "domain" / "scoring.py").write_text(buggy_impl, encoding="utf-8")

    _git(repo, "init")
    _git(repo, "config", "user.email", "hw@example.com")
    _git(repo, "config", "user.name", "HouseWorks Test")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "base")
    base_sha = _git(repo, "rev-parse", "HEAD")

    (repo / "packages" / "domain" / "scoring.py").write_text(fixed_impl, encoding="utf-8")
    (repo / "packages" / "domain" / "tests" / "test_red_proof_ed03.py").write_text(
        test_code, encoding="utf-8"
    )
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "fix")
    cand_sha = _git(repo, "rev-parse", "HEAD")
    return repo, base_sha, cand_sha


def test_red_proof_accepts_real_bugfix_transition(tmp_path: Path) -> None:
    """Real test failing on base commit and passing on candidate commit passes G2 verification."""
    repo, base_sha, cand_sha = _init_git_pair(
        tmp_path,
        buggy_impl="def award(pts: int) -> str:\n    return f'{pts * 100:.2f}'\n",
        fixed_impl="def award(pts: int) -> str:\n    return f'{pts * 100:.6f}'\n",
        test_code=(
            "from packages.domain.scoring import award\n\n"
            "def test_hw_red_proof_six_decimals() -> None:\n"
            "    assert award(3) == '300.000000'\n"
        ),
    )

    status, _, details = verify_red_proof_in_frozen_trees(
        repo_root=repo,
        base_sha=base_sha,
        candidate_sha=cand_sha,
        red_proof={
            "red_test_command": "pytest packages/domain/tests/test_red_proof_ed03.py -q",
            "green_test_command": "pytest packages/domain/tests/test_red_proof_ed03.py -q",
            "red_exit_code": 1,
            "green_exit_code": 0,
            "red_test_files": ["packages/domain/tests/test_red_proof_ed03.py"],
        },
    )
    assert status == "PASSED", details
    assert details["red_observed_exit_code"] == 1
    assert details["green_observed_exit_code"] == 0


def test_red_proof_nc8_rejects_already_passing_or_skipped_test(tmp_path: Path) -> None:
    """NC-8: A proof whose red command passes on base commit or uses skipped assertions is rejected."""
    repo, base_sha, cand_sha = _init_git_pair(
        tmp_path,
        buggy_impl="def award(pts: int) -> str:\n    return f'{pts * 100:.6f}'\n",
        fixed_impl="def award(pts: int) -> str:\n    return f'{pts * 100:.6f}'\n",
        test_code=(
            "from packages.domain.scoring import award\n\n"
            "def test_hw_red_proof_tautology() -> None:\n"
            "    assert award(3) == '300.000000'\n"
        ),
    )

    status, msg, _ = verify_red_proof_in_frozen_trees(
        repo_root=repo,
        base_sha=base_sha,
        candidate_sha=cand_sha,
        red_proof={
            "red_test_command": "pytest packages/domain/tests/test_red_proof_ed03.py -q",
            "green_test_command": "pytest packages/domain/tests/test_red_proof_ed03.py -q",
            "red_exit_code": 1,
            "green_exit_code": 0,
            "red_test_files": ["packages/domain/tests/test_red_proof_ed03.py"],
        },
    )
    assert status in {"FAILED", "BLOCKED"}
    assert "passed" in msg.lower() or "expected red failure" in msg.lower()
