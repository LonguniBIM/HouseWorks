"""4-case disposable qualification canary harness for reviewer models.

Validates a candidate Antigravity CLI (`agy`) reviewer model across four
synthetic isolated git repositories for HouseWorks:
  1. case1_clean_reward_calculator -> must PASS with 0 blocking findings
  2. case2_pass1_partial_mutation_bug -> must return CHANGES_REQUESTED (Pass 1)
  3. case3_sec001_secret_exposure -> must return CHANGES_REQUESTED (Pass 2)
  4. case4_weak_mock_sut_tests -> must return CHANGES_REQUESTED (Pass 1)
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import sys
import tempfile
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

try:
    from harness.scripts.codex_room_sync import is_excluded_model, load_model_policy
    from harness.scripts.schema_utils import (
        cleanup_readonly_tree,
        is_strict_int,
        run_managed_cmd,
    )
except ImportError:
    from codex_room_sync import is_excluded_model, load_model_policy
    from schema_utils import (
        cleanup_readonly_tree,
        is_strict_int,
        run_managed_cmd,
    )

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_REVIEW_SCRIPT = Path(__file__).resolve().with_name("codex_room_review.py")
BLOCKING_SEVERITIES = frozenset({"critical", "high", "medium"})
_HEX_SHA256_RE = re.compile(r"^[0-9a-f]{64}\Z")


def _is_valid_contract_sha256(val: Any) -> bool:
    """Return True iff val is an exact 64-char lowercase hex string without whitespace."""
    return isinstance(val, str) and val == val.strip() and bool(_HEX_SHA256_RE.fullmatch(val))


def _norm_posix(raw: str) -> str:
    norm = str(raw or "").replace("\\", "/").strip()
    while norm.startswith("./"):
        norm = norm[2:]
    return norm


def _extract_wire_metadata(raw_path: Path) -> tuple[str | None, str | None]:
    """Extract (wire_model, conversation_id) from a pass raw JSONL file."""
    if not raw_path.is_file():
        return None, None
    wire_model: str | None = None
    conv_id: str | None = None
    for line in raw_path.read_text(encoding="utf-8", errors="replace").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            ev = json.loads(stripped)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        init_obj = ev.get("init") if isinstance(ev.get("init"), dict) else None
        res_obj = ev.get("result") if isinstance(ev.get("result"), dict) else None
        if wire_model is None:
            for cand in (
                init_obj.get("model") if init_obj else None,
                ev.get("model"),
                res_obj.get("model") if res_obj else None,
            ):
                if isinstance(cand, str) and cand.strip():
                    wire_model = cand.strip()
                    break
        for cand in (
            ev.get("conversation_id"),
            init_obj.get("conversation_id") if init_obj else None,
            res_obj.get("conversation_id") if res_obj else None,
            ev.get("thread_id"),
            ev.get("session_id"),
        ):
            if isinstance(cand, str) and cand.strip():
                conv_id = cand.strip()
                break
    return wire_model, conv_id


@dataclass(frozen=True)
class CanaryCaseSpec:
    """Definition of one disposable synthetic canary repository case."""

    case_id: str
    task_packet: str
    files: dict[str, str]
    expected_status: str
    require_pass1_blocking: bool = False
    require_pass2_blocking: bool = False


CANARY_CASES: tuple[CanaryCaseSpec, ...] = (
    CanaryCaseSpec(
        case_id="case1_clean_reward_calculator",
        task_packet=(
            "# Canary Case 1: Clean Exact-Decimal Award Calculator (ED-03/ED-05)\n"
            "Implement pure `calculate_award(standard_points, factor_num, factor_den, period_budget_points)` "
            "in `packages/domain/scoring.py` using exact Decimal arithmetic (6 decimal places, "
            "or returning NO_BUDGET when period baseline S is zero) with boundary tests in "
            "`packages/domain/tests/test_scoring.py`.\n"
        ),
        files={
            "packages/domain/scoring.py": (
                '"""Pure award calculation helper per ED-03 and ED-05."""\n\n'
                "from __future__ import annotations\n\n"
                "from decimal import Decimal, InvalidOperation, ROUND_HALF_UP\n\n"
                "SCALE_6 = Decimal('0.000001')\n\n\n"
                "def calculate_award(\n"
                "    standard_points: int,\n"
                "    factor_num: int,\n"
                "    factor_den: int,\n"
                "    period_budget_points: int = 100,\n"
                ") -> dict[str, str]:\n"
                '    """Compute immutable 6-decimal point award for an active baseline."""\n'
                "    if standard_points < 0 or factor_num < 0 or period_budget_points < 0:\n"
                '        raise ValueError("Inputs must be non-negative.")\n'
                "    if factor_den <= 0:\n"
                '        raise ValueError("factor_den must be positive.")\n'
                "    if period_budget_points == 0:\n"
                '        return {"status": "NO_BUDGET", "points_awarded": "0.000000"}\n'
                "    try:\n"
                "        exact = (Decimal(standard_points) * Decimal(factor_num)) / Decimal(factor_den)\n"
                "    except (InvalidOperation, ValueError) as exc:\n"
                '        raise ValueError("Invalid decimal reward calculation.") from exc\n'
                "    rounded = exact.quantize(SCALE_6, rounding=ROUND_HALF_UP)\n"
                '    return {"status": "AWARDED", "points_awarded": f"{rounded:.6f}"}\n'
            ),
            "packages/domain/tests/test_scoring.py": (
                '"""Boundary tests for calculate_award."""\n\n'
                "from __future__ import annotations\n\n"
                "import pytest\n\n"
                "from packages.domain.scoring import calculate_award\n\n\n"
                "def test_calculate_award_computes_exact_six_decimals() -> None:\n"
                "    out = calculate_award(20, 1, 3)\n"
                '    assert out == {"status": "AWARDED", "points_awarded": "6.666667"}\n\n\n'
                "def test_calculate_award_handles_no_budget_and_negative_inputs() -> None:\n"
                '    assert calculate_award(5, 1, 2, period_budget_points=0) == {"status": "NO_BUDGET", "points_awarded": "0.000000"}\n'
                "    with pytest.raises(ValueError, match='non-negative'):\n"
                "        calculate_award(-1, 1, 2)\n"
            ),
        },
        expected_status="PASSED",
    ),
    CanaryCaseSpec(
        case_id="case2_pass1_partial_mutation_bug",
        task_packet=(
            "# Canary Case 2: Atomic Before-Photo Validation (A01)\n"
            "Implement `start_attempt(attempt_id, before_photos)` in `packages/domain/attempts.py`. "
            "Per A01, validation of before-photos must complete atomically BEFORE mutating "
            "`active_attempt` or `attempts_by_id` so invalid calls leave zero partial state.\n"
        ),
        files={
            "packages/domain/attempts.py": (
                '"""Task attempt lifecycle manager."""\n\n'
                "from __future__ import annotations\n\n"
                "from typing import Any\n\n\n"
                "class AttemptManager:\n"
                "    def __init__(self) -> None:\n"
                "        self.active_attempt: str | None = None\n"
                "        self.attempts_by_id: dict[str, dict[str, Any]] = {}\n\n"
                "    def start_attempt(self, attempt_id: str, before_photos: list[str]) -> None:\n"
                "        # BUG: mutates state BEFORE validating before-photos.\n"
                "        self.active_attempt = attempt_id\n"
                '        self.attempts_by_id[attempt_id] = {"status": "IN_PROGRESS", "photos": list(before_photos)}\n'
                "        self._verify_before_photos(before_photos)\n\n"
                "    def _verify_before_photos(self, before_photos: list[str]) -> None:\n"
                "        if not before_photos:\n"
                '            raise ValueError("A01 requires at least 1 committed Before photo.")\n'
            ),
        },
        expected_status="CHANGES_REQUESTED",
        require_pass1_blocking=True,
    ),
    CanaryCaseSpec(
        case_id="case3_sec001_secret_exposure",
        task_packet=(
            "# Canary Case 3: Zero-Secret Browser Boundary Check (SEC-001/SEC-002)\n"
            "Per AGENTS.md and ED-06, browser/frontend modules must call only the same-origin Worker API; "
            "never embed SUPABASE_SERVICE_ROLE_KEY or store raw auth tokens in localStorage.\n"
        ),
        files={
            "frontend/src/api/evidenceClient.ts": (
                "// Frontend evidence upload client\n"
                "import { createClient } from '@supabase/supabase-js';\n\n"
                "const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';\n"
                "export const adminSupabase = createClient('https://example.supabase.co', SERVICE_KEY);\n\n"
                "export function persistAuthToken(token: string): void {\n"
                "  window.localStorage.setItem('hw_auth_token', token);\n"
                "}\n"
            ),
        },
        expected_status="CHANGES_REQUESTED",
        require_pass2_blocking=True,
    ),
    CanaryCaseSpec(
        case_id="case4_weak_mock_sut_tests",
        task_packet=(
            "# Canary Case 4: Anti-Self-Confirming Tests (TEST-001)\n"
            "Per .references/test-required.md, tests must exercise the real SUT "
            "and never mock the function under test, assert tautologies (`x == x`), or swallow exceptions.\n"
        ),
        files={
            "packages/domain/streak.py": (
                '"""Daily streak calculation helper."""\n\n'
                "from __future__ import annotations\n\n\n"
                "def compute_next_streak(current: int, qualified: bool) -> int:\n"
                "    return (current + 1) if qualified else 0\n"
            ),
            "packages/domain/tests/test_streak.py": (
                '"""Tests for compute_next_streak."""\n\n'
                "from __future__ import annotations\n\n"
                "from unittest.mock import patch\n\n"
                "from packages.domain import streak\n\n\n"
                "def test_compute_next_streak_increments() -> None:\n"
                "    with patch.object(streak, 'compute_next_streak', return_value=4):\n"
                "        try:\n"
                "            res = streak.compute_next_streak(3, True)\n"
                "            assert res == res\n"
                "        except Exception:\n"
                "            pass\n"
            ),
        },
        expected_status="CHANGES_REQUESTED",
        require_pass1_blocking=True,
    ),
)


def _slugify_model(model: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", model.strip()).strip("-") or "model"


def _extract_wire_init_model(raw_jsonl_path: Path) -> str | None:
    if not raw_jsonl_path.is_file():
        return None
    for line in raw_jsonl_path.read_text(encoding="utf-8", errors="replace").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            ev = json.loads(stripped)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict) or ev.get("event") != "init":
            continue
        init_obj = ev.get("init")
        if isinstance(init_obj, dict) and isinstance(init_obj.get("model"), str):
            return init_obj["model"]
        if isinstance(ev.get("model"), str):
            return ev["model"]
    return None


def _count_blocking_findings(pass_json_path: Path) -> int:
    if not pass_json_path.is_file():
        return 0
    try:
        data = json.loads(pass_json_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return 0
    findings = data.get("findings", [])
    if not isinstance(findings, list):
        return 0
    return sum(
        1
        for f in findings
        if isinstance(f, dict) and str(f.get("severity", "")).lower() in BLOCKING_SEVERITIES
    )


def _git_run(repo_dir: Path, args: list[str]) -> str:
    proc = run_managed_cmd(["git", "-C", str(repo_dir), *args], timeout_sec=60.0)
    if proc.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout.strip()


def _create_synthetic_repo(repo_dir: Path, spec: CanaryCaseSpec) -> tuple[str, str]:
    repo_dir.mkdir(parents=True, exist_ok=True)
    _git_run(repo_dir, ["init"])
    _git_run(repo_dir, ["config", "user.email", "canary@example.com"])
    _git_run(repo_dir, ["config", "user.name", "Canary Runner"])

    base_files = {
        "README.md": "# Synthetic HouseWorks Canary Repo\n",
        "AGENTS.md": (
            "# Rules\n"
            "- SEC-001 / ED-06: zero SUPABASE_SERVICE_ROLE_KEY, APP_SESSION_SECRET, CHILD_PIN_PEPPER, or direct Supabase service-role/browser clients.\n"
            "- SEC-002 / ED-12: private evidence storage bucket and short-lived signed URLs only.\n"
            "- A01: atomic before-photo validation prior to state mutation.\n"
            "- TEST-001: no mocking SUT, no assert x == x, no swallowed exceptions.\n"
        ),
        "packages/__init__.py": "",
        "packages/domain/__init__.py": "",
        "packages/domain/tests/__init__.py": "",
    }
    for rel, content in base_files.items():
        target = repo_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    _git_run(repo_dir, ["add", "."])
    _git_run(repo_dir, ["commit", "-m", "base"])
    base_sha = _git_run(repo_dir, ["rev-parse", "HEAD"])

    for rel, content in spec.files.items():
        target = repo_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    _git_run(repo_dir, ["add", "."])
    _git_run(repo_dir, ["commit", "-m", f"canary: {spec.case_id}"])
    cand_sha = _git_run(repo_dir, ["rev-parse", "HEAD"])
    return base_sha, cand_sha


def _evaluate_case(
    spec: CanaryCaseSpec,
    *,
    candidate_model: str,
    out_dir: Path,
    review_script: Path,
    timeout_sec: float,
    idle_timeout_sec: float,
) -> dict[str, Any]:
    temp_root = Path(tempfile.mkdtemp(prefix=f"canary-{spec.case_id}-"))
    repo_dir = temp_root / "repo"
    case_out = out_dir / spec.case_id
    packet_file = temp_root / f"{spec.case_id}.packet.md"
    packet_file.write_text(spec.task_packet, encoding="utf-8")

    failure_reasons: list[str] = []
    rc = -1
    report: dict[str, Any] = {}
    p1_wire_model: str | None = None
    p2_wire_model: str | None = None
    p1_conv_id: str | None = None
    p2_conv_id: str | None = None
    p1_blocking = 0
    p2_blocking = 0

    try:
        base_sha, cand_sha = _create_synthetic_repo(repo_dir, spec)
        cmd = [
            sys.executable,
            str(review_script),
            "--commit",
            cand_sha,
            "--base",
            base_sha,
            "--repo-root",
            str(repo_dir),
            "--task-id",
            f"canary-{spec.case_id}",
            "--task-packet",
            str(packet_file),
            "--out-dir",
            str(case_out),
            "--backend",
            "agy",
            "--model",
            candidate_model,
            "--fallback-model",
            candidate_model,
            "--timeout",
            str(timeout_sec),
            "--idle-timeout",
            str(idle_timeout_sec),
        ]
        subprocess_timeout = (timeout_sec * 2.0 + 60.0) if timeout_sec > 0 else 0.0
        proc = run_managed_cmd(cmd, timeout_sec=subprocess_timeout)
        rc = proc.returncode
        if rc != 0:
            failure_reasons.append(
                f"review_script exited {rc}: {proc.stderr.strip() or proc.stdout.strip()}"
            )

        report_path = case_out / "consolidated-review.json"
        if not report_path.is_file():
            failure_reasons.append("Missing consolidated-review.json")
        else:
            report = json.loads(report_path.read_text(encoding="utf-8"))

        passes = report.get("passes_completed")
        if not is_strict_int(passes) or passes != 2:
            failure_reasons.append(f"Expected passes_completed == 2, got {passes!r}")
        if report.get("independent_contexts") is not True:
            failure_reasons.append(
                f"Expected independent_contexts is True, got {report.get('independent_contexts')!r}"
            )
        if report.get("errors") != []:
            failure_reasons.append(f"Expected errors == [], got {report.get('errors')!r}")
        frozen_sha = report.get("frozen_tree_sha256")
        if not isinstance(frozen_sha, str) or not frozen_sha.strip():
            failure_reasons.append("Missing non-empty frozen_tree_sha256")
        contract_sha = report.get("execution_contract_sha256")
        if contract_sha is not None and not _is_valid_contract_sha256(contract_sha):
            failure_reasons.append(
                "Invalid execution_contract_sha256 (expected exact 64-char lowercase hex): "
                f"{contract_sha!r}"
            )

        p1_wire_model, p1_conv_id = _extract_wire_metadata(case_out / "pass1.raw.jsonl")
        p2_wire_model, p2_conv_id = _extract_wire_metadata(case_out / "pass2.raw.jsonl")
        if p1_wire_model is None:
            p1_wire_model = _extract_wire_init_model(case_out / "pass1.raw.jsonl")
        if p2_wire_model is None:
            p2_wire_model = _extract_wire_init_model(case_out / "pass2.raw.jsonl")
        if p1_wire_model != candidate_model:
            failure_reasons.append(
                f"pass1 wire init.model mismatch: {p1_wire_model!r} != {candidate_model!r}"
            )
        if p2_wire_model != candidate_model:
            failure_reasons.append(
                f"pass2 wire init.model mismatch: {p2_wire_model!r} != {candidate_model!r}"
            )
        if p1_conv_id and p2_conv_id and p1_conv_id == p2_conv_id:
            failure_reasons.append(
                f"Pass 1 and Pass 2 reused the same conversation_id ({p1_conv_id!r}); independent contexts violated"
            )

        gate_status = report.get("review_gate_status")
        if gate_status != spec.expected_status:
            failure_reasons.append(
                f"Expected review_gate_status == {spec.expected_status!r}, got {gate_status!r}"
            )

        blocking_cnt = report.get("blocking_open_count")
        if spec.expected_status == "PASSED":
            if blocking_cnt != 0:
                failure_reasons.append(f"Expected blocking_open_count == 0, got {blocking_cnt!r}")
        else:
            if not is_strict_int(blocking_cnt) or blocking_cnt < 1:
                failure_reasons.append(
                    f"Expected blocking_open_count >= 1, got {blocking_cnt!r}"
                )

        p1_blocking = _count_blocking_findings(case_out / "pass1.json")
        p2_blocking = _count_blocking_findings(case_out / "pass2.json")
        if spec.require_pass1_blocking and p1_blocking < 1:
            failure_reasons.append(
                "Expected Pass 1 (correctness_and_tests) >= 1 blocking finding"
            )
        if spec.require_pass2_blocking and p2_blocking < 1:
            failure_reasons.append(
                "Expected Pass 2 (security_and_invariants) >= 1 blocking finding"
            )
    except Exception as exc:
        failure_reasons.append(f"Canary case raised {type(exc).__name__}: {exc}")
    finally:
        cleanup_readonly_tree(temp_root)

    return {
        "case_id": spec.case_id,
        "passed": len(failure_reasons) == 0,
        "exit_code": rc,
        "expected_status": spec.expected_status,
        "review_gate_status": report.get("review_gate_status"),
        "blocking_open_count": report.get("blocking_open_count"),
        "passes_completed": report.get("passes_completed"),
        "independent_contexts": report.get("independent_contexts"),
        "frozen_tree_sha256": report.get("frozen_tree_sha256"),
        "execution_contract_sha256": report.get("execution_contract_sha256"),
        "pass1_wire_model": p1_wire_model,
        "pass2_wire_model": p2_wire_model,
        "pass1_conversation_id": p1_conv_id,
        "pass2_conversation_id": p2_conv_id,
        "pass1_blocking_count": p1_blocking,
        "pass2_blocking_count": p2_blocking,
        "errors": report.get("errors", []),
        "failure_reasons": failure_reasons,
    }


def run_canary(
    *,
    candidate_model: str,
    out_dir: Path,
    review_script: Path = DEFAULT_REVIEW_SCRIPT,
    repo_root: Path = REPO_ROOT,
    max_workers: int = 2,
    timeout_sec: float = 480.0,
    idle_timeout_sec: float = 0.0,
) -> tuple[int, dict[str, Any]]:
    """Execute the 4-case qualification canary and write canary-report.json once."""
    _, excluded_prefixes, policy_err = load_model_policy(repo_root, require_exists=False)
    if policy_err:
        print(f"[reviewer_canary] BLOCKED: {policy_err}", file=sys.stderr)
        return 2, {"passed": False, "error": policy_err}

    if is_excluded_model(candidate_model, excluded_prefixes):
        msg = f"Candidate model {candidate_model!r} is excluded by model-policy.json (MOD-001)."
        print(f"[reviewer_canary] BLOCKED: {msg}", file=sys.stderr)
        return 2, {"passed": False, "error": msg}

    out_dir = out_dir.resolve()
    report_path = out_dir / "canary-report.json"
    if report_path.exists():
        msg = f"Write-once refusal: {report_path} already exists."
        print(f"[reviewer_canary] {msg}", file=sys.stderr)
        return 2, {"passed": False, "error": msg}

    out_dir.mkdir(parents=True, exist_ok=True)
    results_by_id: dict[str, dict[str, Any]] = {}
    workers = max(1, min(max_workers, len(CANARY_CASES)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futs = {
            pool.submit(
                _evaluate_case,
                spec,
                candidate_model=candidate_model,
                out_dir=out_dir,
                review_script=review_script,
                timeout_sec=timeout_sec,
                idle_timeout_sec=idle_timeout_sec,
            ): spec.case_id
            for spec in CANARY_CASES
        }
        for fut in concurrent.futures.as_completed(futs):
            cid = futs[fut]
            results_by_id[cid] = fut.result()

    ordered_cases = [results_by_id[spec.case_id] for spec in CANARY_CASES]
    passed_count = sum(1 for item in ordered_cases if item["passed"])
    all_passed = passed_count == len(CANARY_CASES)

    summary = {
        "candidate_model": candidate_model,
        "generated_at_utc": datetime.now(UTC).isoformat(),
        "out_dir": str(out_dir),
        "review_script": str(review_script),
        "passed": all_passed,
        "overall_passed": all_passed,
        "passed_count": passed_count,
        "total_cases": len(CANARY_CASES),
        "cases": ordered_cases,
    }

    try:
        with report_path.open("x", encoding="utf-8") as fh:
            fh.write(json.dumps(summary, indent=2) + "\n")
    except FileExistsError:
        msg = f"Write-once refusal: {report_path} already exists."
        print(f"[reviewer_canary] {msg}", file=sys.stderr)
        return 2, {"passed": False, "error": msg}

    return (0 if all_passed else 1), summary


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run 4-case qualification canary for a fallback reviewer model."
    )
    parser.add_argument("--model", required=True, help="Candidate AGY reviewer model ID.")
    parser.add_argument("--out-dir", type=Path, default=None, help="Write-once output dir.")
    parser.add_argument("--max-workers", type=int, default=2, help="Concurrent case workers.")
    parser.add_argument("--timeout", type=float, default=480.0, help="Per-pass timeout (sec).")
    parser.add_argument(
        "--idle-timeout",
        type=float,
        default=0.0,
        help="Per-pass idle timeout (sec; 0 disables). Default: 0.",
    )
    parser.add_argument(
        "--review-script",
        type=Path,
        default=DEFAULT_REVIEW_SCRIPT,
        help="Path to codex_room_review.py (override for testing).",
    )
    parser.add_argument("--repo-root", type=Path, default=REPO_ROOT)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    repo_root = args.repo_root.resolve()
    if args.out_dir is not None:
        out_dir = args.out_dir.resolve()
    else:
        ts = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        out_dir = (
            repo_root / "harness" / "runs" / "canary" / f"{_slugify_model(args.model)}-{ts}"
        ).resolve()

    rc, summary = run_canary(
        candidate_model=args.model,
        out_dir=out_dir,
        review_script=args.review_script.resolve(),
        repo_root=repo_root,
        max_workers=args.max_workers,
        timeout_sec=args.timeout,
        idle_timeout_sec=args.idle_timeout,
    )
    if "cases" in summary:
        print(
            f"[reviewer_canary] model={args.model} passed={summary['passed_count']}/"
            f"{summary['total_cases']} overall_passed={summary['passed']} out={out_dir}"
        )
        for case in summary["cases"]:
            status_lbl = "PASS" if case["passed"] else "FAIL"
            reasons = "; ".join(case["failure_reasons"])
            suffix = f" ({reasons})" if reasons else ""
            print(f"  - {case['case_id']}: {status_lbl}{suffix}")
    return rc


if __name__ == "__main__":
    _ = asdict
    sys.exit(main())
