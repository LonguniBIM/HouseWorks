"""Tests for safety_hook.py covering NC-3 PreToolUse boundaries and CLI output formats."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from harness.scripts.safety_hook import evaluate_hook_payload


def _setup_policy_repo(tmp_path: Path) -> Path:
    repo = tmp_path / "hw"
    (repo / "harness").mkdir(parents=True)
    policy_src = Path(__file__).resolve().parents[1] / "model-policy.json"
    (repo / "harness" / "model-policy.json").write_text(
        policy_src.read_text(encoding="utf-8"), encoding="utf-8"
    )
    return repo


def test_safety_hook_nc3_blocks_protected_files_and_client_secrets(tmp_path: Path) -> None:
    """NC-3: Protected files (.env, 5 HouseWorks-MVP-*.md specs, hooks) and SEC-001/002 are blocked."""
    repo = _setup_policy_repo(tmp_path)
    peer_cwd = str(repo / "harness" / "runs" / "t1" / "worktrees" / "peer-1")
    coord_cwd = str(repo)

    # Coordinator gets 'ask' on protected specs/.env/hooks; Peer gets hard 'deny'
    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "write_file",
                    "args": {"file_path": ".env", "content": "SUPABASE_SERVICE_ROLE_KEY=secret\n"},
                },
            }
        )["decision"]
        == "ask"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": peer_cwd,
                "toolCall": {
                    "name": "write_file",
                    "args": {"file_path": ".env", "content": "SUPABASE_SERVICE_ROLE_KEY=secret\n"},
                },
            }
        )["decision"]
        == "deny"
    )

    for spec_name in (
        "HouseWorks-MVP-Specification.md",
        "HouseWorks-MVP-Implementation-Plan.md",
        "HouseWorks-MVP-Acceptance-Scenarios.md",
        "HouseWorks-MVP-Implementation-Agent-Prompt.md",
        "HouseWorks-MVP-To-Spec-Handoff-2026-11-30.md",
    ):
        assert (
            evaluate_hook_payload(
                {
                    "cwd": coord_cwd,
                    "toolCall": {
                        "name": "edit_file",
                        "args": {"file_path": spec_name, "replacement": "# modified"},
                    },
                }
            )["decision"]
            == "ask"
        ), f"Expected ask in coordinator for protected spec {spec_name}"
        assert (
            evaluate_hook_payload(
                {
                    "cwd": peer_cwd,
                    "toolCall": {
                        "name": "edit_file",
                        "args": {"file_path": spec_name, "replacement": "# modified"},
                    },
                }
            )["decision"]
            == "deny"
        ), f"Expected deny in peer for protected spec {spec_name}"

    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "write_file",
                    "args": {
                        "file_path": "frontend/src/api.ts",
                        "content": "export const key = process.env.SUPABASE_SERVICE_ROLE_KEY;\n",
                    },
                },
            }
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "write_file",
                    "args": {
                        "file_path": "worker/src/storage.ts",
                        "content": "await storage.createBucket('evidence', { public: true });\n",
                    },
                },
            }
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "edit_file",
                    "args": {"file_path": ".agents/hooks.json", "replacement": "{}"},
                },
            }
        )["decision"]
        == "ask"
    )


def test_safety_hook_blocks_disallowed_commands_and_subagents(tmp_path: Path) -> None:
    """NC-3: Shell writes to protected files, unpinned swarm, and MOD-001 subagents are denied."""
    repo = _setup_policy_repo(tmp_path)
    coord_cwd = str(repo)
    peer_cwd = str(repo / "harness" / "runs" / "t1" / "worktrees" / "peer-1")

    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "run_command",
                    "args": {"CommandLine": "Set-Content .env 'SECRET=1'"},
                },
            }
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "run_command",
                    "args": {"CommandLine": "Remove-Item HouseWorks-MVP-Specification.md"},
                },
            }
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": peer_cwd,
                "toolCall": {"name": "swarm", "args": {"action": "add", "model": "gemini-4-hydrogen-high"}},
            }
        )["decision"]
        == "deny"
    )
    assert (
        evaluate_hook_payload(
            {
                "cwd": coord_cwd,
                "toolCall": {
                    "name": "invoke_subagent",
                    "args": {"TypeName": "peer-coder", "Model": "flash"},
                },
            }
        )["decision"]
        == "deny"
    )


def test_safety_hook_allows_clean_domain_write_and_formats_cli_json() -> None:
    """Safe domain writes pass across agy, claude, and gemini CLI output adapters."""
    hook_script = Path(__file__).resolve().parents[1] / "scripts" / "safety_hook.py"
    payload = json.dumps(
        {
            "toolCall": {
                "name": "write_file",
                "args": {
                    "file_path": "packages/domain/scoring.ts",
                    "content": "export const DECIMAL_PLACES = 6;\n",
                },
            }
        }
    )

    for fmt in ("agy", "claude", "gemini"):
        proc = subprocess.run(
            [sys.executable, str(hook_script), "--format", fmt],
            input=payload,
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0
        parsed = json.loads(proc.stdout)
        if fmt == "claude":
            assert parsed["hookSpecificOutput"]["permissionDecision"] == "allow"
        else:
            assert parsed["decision"] == "allow"
