"""Tests for arch_check.py covering NC-1, NC-2, and NC-5 negative controls."""

from __future__ import annotations

from pathlib import Path

from harness.scripts.arch_check import run_checks


def test_arch_check_passes_clean_houseworks_tree(tmp_path: Path) -> None:
    """Clean pure domain, Worker gateway, and Vite PWA modules pass with zero active violations."""
    (tmp_path / "packages" / "domain").mkdir(parents=True)
    (tmp_path / "packages" / "domain" / "scoring.ts").write_text(
        "export function roundSix(val: number): string { return val.toFixed(6); }\n",
        encoding="utf-8",
    )
    (tmp_path / "frontend" / "src").mkdir(parents=True)
    (tmp_path / "frontend" / "src" / "client.ts").write_text(
        "export async function fetchStatus(): Promise<Response> { return fetch('/api/health'); }\n",
        encoding="utf-8",
    )
    (tmp_path / "frontend" / "src" / "client.test.ts").write_text(
        "import { expect, test } from 'vitest';\n"
        "test('health path returns expected contract', () => {\n"
        "  const actualPath = '/api/health';\n"
        "  expect(actualPath).toBe('/api/health');\n"
        "});\n",
        encoding="utf-8",
    )
    (tmp_path / "worker" / "src").mkdir(parents=True)
    (tmp_path / "worker" / "src" / "storage.ts").write_text(
        "export const EVIDENCE_BUCKET = { name: 'evidence', public: false };\n",
        encoding="utf-8",
    )

    report = run_checks(tmp_path)
    assert report["status"] == "PASSED"
    assert report["active_count"] == 0
    assert report["violations"] == []


def test_arch_check_nc1_flags_sec_and_arch_violations(tmp_path: Path) -> None:
    """NC-1: Detect SEC-001 browser secrets, SEC-002 public bucket, and ARCH-001/002/003 boundary leaks."""
    (tmp_path / "frontend" / "src").mkdir(parents=True)
    (tmp_path / "frontend" / "src" / "badClient.ts").write_text(
        "import { createClient } from '@supabase/supabase-js';\n"
        "const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;\n"
        "export const sb = createClient('https://x.supabase.co', svc ?? '');\n",
        encoding="utf-8",
    )
    (tmp_path / "worker" / "src").mkdir(parents=True)
    (tmp_path / "worker" / "src" / "storage.ts").write_text(
        "export const BUCKET_CFG = { name: 'evidence', public: true };\n",
        encoding="utf-8",
    )
    (tmp_path / "packages" / "domain").mkdir(parents=True)
    (tmp_path / "packages" / "domain" / "leak.ts").write_text(
        "import React from 'react';\n"
        "// @ts-ignore suppress type error\n"
        "export const comp = React.Fragment;\n",
        encoding="utf-8",
    )
    (tmp_path / "packages" / "domain" / "schedule.ts").write_text(
        "export const localHour = new Date().getHours();\n",
        encoding="utf-8",
    )

    report = run_checks(tmp_path)
    rules = {v["rule_id"] for v in report["violations"]}
    assert report["status"] == "FAILED"
    assert "SEC-001" in rules
    assert "SEC-002" in rules
    assert "ARCH-001" in rules
    assert "ARCH-002" in rules
    assert "ARCH-003" in rules
    assert "SLOP-001" in rules


def test_arch_check_nc2_flags_weak_python_and_vitest_tests(tmp_path: Path) -> None:
    """NC-2: Detect Python and Vitest self-confirming, skipped, and swallowed-error tests."""
    (tmp_path / "packages" / "domain" / "tests").mkdir(parents=True)
    (tmp_path / "packages" / "domain" / "tests" / "test_bad.py").write_text(
        "import pytest\n\n"
        "@pytest.mark.skip(reason='not implemented')\n"
        "def test_tautology() -> None:\n"
        "    x = 42\n"
        "    try:\n"
        "        assert x == x\n"
        "    except Exception:\n"
        "        pass\n",
        encoding="utf-8",
    )
    (tmp_path / "frontend" / "src").mkdir(parents=True)
    (tmp_path / "frontend" / "src" / "bad.test.ts").write_text(
        "import { expect, it } from 'vitest';\n"
        "it.skip('should work', () => {\n"
        "  const val = 10;\n"
        "  expect(val).toBe(val);\n"
        "});\n",
        encoding="utf-8",
    )

    report = run_checks(tmp_path)
    test_rules = [v for v in report["violations"] if v["rule_id"] == "TEST-001"]
    assert report["status"] == "FAILED"
    assert len(test_rules) >= 4
    messages = " ".join(v["message"].lower() for v in test_rules)
    assert "tautolog" in messages
    assert "skip" in messages


def test_arch_check_nc5_flags_excluded_model_reference_without_prohibition(tmp_path: Path) -> None:
    """NC-5: Mentioning excluded models in AGENTS.md without explicit prohibition triggers MOD-001."""
    (tmp_path / "harness").mkdir(parents=True)
    (tmp_path / "harness" / "model-policy.json").write_text(
        (Path(__file__).resolve().parents[1] / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    (tmp_path / "AGENTS.md").write_text(
        "# Agent Guide\n- Independent Reviewer: gemini-3.8-flash-high\n",
        encoding="utf-8",
    )
    report = run_checks(tmp_path)
    assert report["status"] == "FAILED"
    assert any(v["rule_id"] == "MOD-001" for v in report["violations"])

    (tmp_path / "AGENTS.md").write_text(
        "# Agent Guide\n- Excluded / Forbidden Models: gemini-3.8-flash* is forbidden.\n",
        encoding="utf-8",
    )
    clean_report = run_checks(tmp_path)
    assert clean_report["status"] == "PASSED", clean_report["violations"]
