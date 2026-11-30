---
name: verify-houseworks-app
description: Verifies HouseWorks toolchain, hooks, model policy, frozen build verification, and local Worker/PWA runtime endpoints.
---

# Verify HouseWorks App Skill

Use `harness/scripts/verify_app.py` and `harness/scripts/build_verifier.py` as the authoritative runtime and build checks for `HouseWorks`.

## 1. Environment & Harness Health (`doctor`)

```powershell
python harness/scripts/verify_app.py doctor --json
```

Verifies required CLI tools (`python`, `ruff`, `pytest`, `node`, `pnpm`, `git`, `agy`), presence of all 5 protected `HouseWorks-MVP-*.md` specs, `.agents/hooks.json` live deny/allow probes (`houseworks-safety-guard`), `harness/model-policy.json` (`agy` + `claude-opus-5-5-high` primary & `gemini-4-carbon-high` fallback), and `codex-room` schemas/prompts.

## 2. Frozen Commit Verification (`build_verifier.py`)

```powershell
# Phase 0 (S0 harness verification)
python harness/scripts/build_verifier.py --root . --phase 0 --strict-clean --commit HEAD --json

# Product slices (S1-S8, phase 1..8)
python harness/scripts/build_verifier.py --root . --phase <1..8> --strict-clean --commit HEAD --json
```

## 3. Runtime Launch, Smoke & Cleanup (`S1+` once Worker/PWA exists)

```powershell
python harness/scripts/verify_app.py launch --port 18456
python harness/scripts/verify_app.py smoke --url http://127.0.0.1:18456
python harness/scripts/verify_app.py cleanup
```

Always inspect `harness/evidence/smoke-*/smoke.json` to confirm `secret_leaks_detected == []` and `auth_boundary_ok == true`.
