"""Tests for task_runner.py ledger pricing and primary Opus / fallback Carbon AGY billing."""

from __future__ import annotations

import json
from pathlib import Path

from harness.scripts import task_runner


def test_task_runner_pricing_and_primary_fallback_agy_billing(tmp_path: Path) -> None:
    """Primary untagged AGY logs bill to claude-opus-5-5-high; fallback logs bill to gemini-4-carbon-high."""
    repo_root = tmp_path / "repo"
    (repo_root / "harness").mkdir(parents=True)
    (repo_root / "harness" / "model-policy.json").write_text(
        (Path(__file__).resolve().parents[1] / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )

    attempt_dir = tmp_path / "attempt1"
    attempt_dir.mkdir(parents=True)
    # Primary pass1 log without model field in event (uses AGY snake_case cumulative usage schema)
    (attempt_dir / "pass1.raw.jsonl").write_text(
        json.dumps(
            {
                "conversation_id": "conv-p1",
                "usage": {"input_tokens": 1000, "cached_input_tokens": 0, "output_tokens": 200},
            }
        )
        + "\n",
        encoding="utf-8",
    )
    # Fallback-tagged pass2 log with explicit model field
    (attempt_dir / "pass2.agy-failed-0.raw.jsonl").write_text(
        json.dumps(
            {
                "conversation_id": "conv-p2",
                "model": "gemini-4-carbon-high",
                "usage": {"input_tokens": 1000, "cached_input_tokens": 0, "output_tokens": 200},
            }
        )
        + "\n",
        encoding="utf-8",
    )

    ledger: dict[str, object] = {
        "state": "ACTIVE_PEER_G1",
        "budget_limit_usd": 5.0,
        "spent_api_equiv_usd": 0.0,
        "active_reservations": {},
        "usage_by_conversation": {},
    }
    malformed: list[str] = []
    changed = task_runner._reconcile_raw_logs_for_reclaim(
        attempt_dir=attempt_dir,
        ledger=ledger,
        repo_root=repo_root,
        malformed_errors_out=malformed,
    )
    assert changed is True
    assert malformed == []
    by_conv = ledger["usage_by_conversation"]
    assert isinstance(by_conv, dict)
    models_used = {entry["model"] for entry in by_conv.values()}
    assert "claude-opus-5-5-high" in models_used
    assert "gemini-4-carbon-high" in models_used
    assert float(ledger["spent_api_equiv_usd"]) > 0.0
