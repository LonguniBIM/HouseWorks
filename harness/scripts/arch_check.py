"""Static architecture, security, privacy, and anti-slop checker for HouseWorks.

Implements Lauren Tan's Inverted Pyramid enforcement for HouseWorks:
every violated invariant emits a concrete ``fix`` instruction explaining
the root-cause correction rather than hiding behind prose rules.
"""

from __future__ import annotations

import argparse
import ast
import io
import json
import re
import sys
import tokenize
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

SKIP_DIRS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "dist",
    ".vite",
    ".wrangler",
    "coverage",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".references",
    ".agents",
    ".codex-runtime",
}

SKIP_REL_PREFIXES = (
    "harness/evidence/",
    "harness/runs/",
    "docs/",
    "supabase/.temp/",
    "supabase/.branches/",
)

EXEMPT_RE = re.compile(
    r"EXEMPT\(\s*(?P<reason>[^,]+?)\s*,\s*expires=(?P<expires>\d{4}-\d{2}-\d{2})\s*,\s*approved=(?P<approved>[^)]+?)\s*\)"
)

SEC_001_CLIENT_SECRET_RE = re.compile(
    r"\b(SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|CHILD_PIN_PEPPER|PIN_PEPPER|DATABASE_URL|POSTGRES_URL)\b"
)
SEC_001_STORAGE_RE = re.compile(
    r"(?:localStorage|sessionStorage)\b[^\n]*(?:service_role|pin_pepper|pinHash|pin_hash|"
    r"parent_token|parentToken|session_token|sessionToken|evidenceUrl|evidence_url|signedUrl|signed_url)",
    re.IGNORECASE,
)

SEC_002_PUBLIC_BUCKET_RE = re.compile(
    r"(?:\bgetPublicUrl\s*\(|\bpublic\s*:\s*true\b)",
    re.IGNORECASE,
)
SEC_002_SW_EVIDENCE_CACHE_RE = re.compile(
    r"(/api/evidence|/storage/v1/object)",
    re.IGNORECASE,
)

PY_SLOP_RE = re.compile(r"#\s*(type:\s*ignore|noqa\b)")
JS_SLOP_RE = re.compile(r"(?://|/\*)\s*(@ts-ignore|@ts-expect-error|eslint-disable)\b")

JS_IMPORT_RE = re.compile(
    r"""(?:import\s+(?:type\s+)?(?:.*?\s+from\s+)?|require\s*\(\s*|import\s*\(\s*)['"]([^'"]+)['"]"""
)
ARCH_001_FORBIDDEN_IMPORTS = ("react", "react-dom", "@supabase/supabase-js", "cloudflare:workers")
ARCH_001_FORBIDDEN_CALLS_RE = re.compile(r"\b(fetch\s*\(|localStorage\b|sessionStorage\b)")

ARCH_002_NAIVE_WALLCLOCK_RE = re.compile(
    r"(?:\.getHours\s*\(|\.getMinutes\s*\(|\.getSeconds\s*\(|\.getDate\s*\(|\.getDay\s*\(|"
    r"\.getMonth\s*\(|\.getFullYear\s*\(|\.toLocaleDateString\s*\()"
)

TS_EXPECT_TRUE_RE = re.compile(r"\bexpect\(\s*(true|false)\s*\)\.toBe\(\s*\1\s*\)")
TS_TAUTOLOGY_RE = re.compile(
    r"\bexpect\(\s*([^()]+?)\s*\)\.(?:toBe|toEqual|toStrictEqual)\(\s*([^()]+?)\s*\)"
)
TS_SKIP_RE = re.compile(r"\b(?:it|test|describe)\.(?:skip|todo)\s*\(")

MANDATORY_EXCLUDED_MODEL_PREFIXES = (
    "gemini-3.8-flash",
    "gemini-4-argon",
    "gemini-pro-orchestrator-argon",
    "gemini-3.7-flash",
    "gemini-2.5-pro",
)
MOD001_PROHIBITION_RE = re.compile(
    r"\b(exclude|excluded|forbid|forbidden|prohibit|prohibited|never|"
    r"discontinued|retired|banned|denylist|deny|withdrawal|withdrawn|"
    r"mod-001|deprecated|rejected|reject|must\s+not|do\s+not\s+use)\b",
    re.IGNORECASE,
)
MOD001_SUBAGENT_PEER_RE = re.compile(
    r"(?:invoke_subagent\([^\n]*\bModel\s*[:=]\s*['\"]?(?:flash|flash_lite)\b|"
    r"\bpeer-coder\b)",
    re.IGNORECASE,
)
MOD001_PY_DENYLIST_BLOCK_RE = re.compile(
    r"^\s*(?:MANDATORY_EXCLUDED_MODEL_PREFIXES|DEFAULT_EXCLUDED_MODEL_PREFIXES|"
    r"EXCLUDED_MODEL_PREFIXES|DISCONTINUED_SUBAGENT_TIERS|MOD001_)"
)


@dataclass(frozen=True)
class Violation:
    rule_id: str
    file: str
    line: int
    message: str
    fix: str

    def baseline_key(self) -> tuple[str, str, int]:
        return (self.rule_id, self.file, self.line)


def parse_exempt(text: str, today: date | None = None) -> tuple[bool, str | None]:
    """Validate an inline ``EXEMPT(reason, expires=YYYY-MM-DD, approved=owner)`` tag."""
    match = EXEMPT_RE.search(text)
    if not match:
        return False, None
    current_day = today or date.today()
    reason = match.group("reason").strip()
    approved = match.group("approved").strip()
    expires_raw = match.group("expires")
    if not reason or not approved:
        return False, "EXEMPT tag requires non-empty reason and approved owner"
    try:
        expires_date = date.fromisoformat(expires_raw)
    except ValueError:
        return False, f"Invalid EXEMPT expires date: {expires_raw}"
    if expires_date < current_day:
        return False, f"EXEMPT expired on {expires_raw} (today={current_day.isoformat()})"
    return True, None


def _rel_posix(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def _should_skip(path: Path, root: Path) -> bool:
    rel = _rel_posix(path, root)
    if any(part in SKIP_DIRS for part in path.relative_to(root).parts):
        return True
    return any(rel.startswith(prefix) for prefix in SKIP_REL_PREFIXES)


def _is_browser_source(rel: str, suffix: str) -> bool:
    if rel.startswith(("frontend/", "public/")):
        return True
    if rel.startswith("src/") and not rel.startswith("src/worker"):
        return True
    return suffix == ".html"


def _is_domain_source(rel: str) -> bool:
    if rel.endswith((".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx", ".test.js", ".spec.js")):
        return False
    return rel.startswith("packages/domain/") or "/domain/" in rel


def _is_timezone_sensitive_source(rel: str) -> bool:
    if rel.endswith((".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx", ".test.js", ".spec.js")):
        return False
    return (
        _is_domain_source(rel)
        or rel.startswith(("worker/", "backend/", "supabase/functions/"))
    )


def _is_service_worker_file(rel: str) -> bool:
    name = Path(rel).name.lower()
    return (
        "service-worker" in name
        or "service_worker" in name
        or name in {"sw.ts", "sw.js", "sw.mjs"}
        or name.endswith((".sw.ts", ".sw.js"))
    )


def _is_js_ts_test_file(rel: str) -> bool:
    return rel.endswith(
        (".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx", ".test.js", ".test.jsx", ".spec.js", ".spec.jsx")
    )


def _is_swallowed_except(handler: ast.ExceptHandler) -> bool:
    if not handler.body:
        return False
    meaningful = [
        stmt
        for stmt in handler.body
        if not (isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant))
    ]
    if len(meaningful) != 1 or not isinstance(meaningful[0], ast.Pass):
        return False
    if handler.type is None:
        return True
    if isinstance(handler.type, ast.Name) and handler.type.id in {"Exception", "BaseException"}:
        return True
    if isinstance(handler.type, ast.Tuple):
        return any(
            isinstance(elt, ast.Name) and elt.id in {"Exception", "BaseException"}
            for elt in handler.type.elts
        )
    return False


def _is_skip_or_xfail(expr: ast.expr) -> str | None:
    target = expr.func if isinstance(expr, ast.Call) else expr
    if isinstance(target, ast.Attribute) and target.attr in {"skip", "xfail", "skipif"}:
        return target.attr
    return None


def _check_python_utcnow(tree: ast.AST, rel: str) -> list[Violation]:
    if not rel.startswith(("backend/", "worker/")):
        return []
    violations: list[Violation] = []
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "utcnow"
        ):
            violations.append(
                Violation(
                    rule_id="ARCH-002",
                    file=rel,
                    line=node.lineno,
                    message="Naive datetime.utcnow() is forbidden in app code (ED-01 household IANA contract).",
                    fix="Use timezone-aware datetime.now(timezone.utc) and convert boundaries in the configured IANA household timezone.",
                )
            )
    return violations


def _check_python_tests(tree: ast.AST, lines: list[str], rel: str, today: date) -> list[Violation]:
    if not (rel.startswith(("backend/tests/", "harness/tests/", "tests/")) or "/tests/" in rel):
        return []
    violations: list[Violation] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assert):
            if isinstance(node.test, ast.Constant) and bool(node.test.value) is True:
                violations.append(
                    Violation(
                        rule_id="TEST-001",
                        file=rel,
                        line=node.lineno,
                        message="Self-confirming literal truthy assert detected (e.g. assert True).",
                        fix="Assert a concrete contract outcome on real product output instead of a constant.",
                    )
                )
            elif isinstance(node.test, ast.Compare) and len(node.test.ops) == 1 and len(node.test.comparators) == 1:
                op = node.test.ops[0]
                if isinstance(op, (ast.Eq, ast.Is)) and ast.dump(node.test.left) == ast.dump(node.test.comparators[0]):
                    violations.append(
                        Violation(
                            rule_id="TEST-001",
                            file=rel,
                            line=node.lineno,
                            message="Tautological comparison comparing identical expressions (assert x == x).",
                            fix="Compare the actual system output against an independently derived expected value.",
                        )
                    )
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_"):
            for inner in ast.walk(node):
                if isinstance(inner, ast.ExceptHandler) and _is_swallowed_except(inner):
                    violations.append(
                        Violation(
                            rule_id="TEST-001",
                            file=rel,
                            line=inner.lineno,
                            message=f"Swallowed exception ('except ...: pass') inside {node.name}.",
                            fix="Let failures surface visibly or assert the specific expected exception with pytest.raises.",
                        )
                    )
            for dec in node.decorator_list:
                mark_name = _is_skip_or_xfail(dec)
                if mark_name:
                    line_text = lines[dec.lineno - 1] if 0 < dec.lineno <= len(lines) else ""
                    ok, reason = parse_exempt(line_text, today=today)
                    if not ok:
                        extra = f" ({reason})" if reason else ""
                        violations.append(
                            Violation(
                                rule_id="TEST-001",
                                file=rel,
                                line=dec.lineno,
                                message=f"Unapproved @pytest.mark.{mark_name} weakens the test gate{extra}.",
                                fix="Remove skip/xfail and fix the test, or add EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>).",
                            )
                        )
        elif isinstance(node, ast.Assign):
            is_pytestmark = any(isinstance(t, ast.Name) and t.id == "pytestmark" for t in node.targets)
            if is_pytestmark:
                mark_name = _is_skip_or_xfail(node.value)
                if mark_name:
                    line_text = lines[node.lineno - 1] if 0 < node.lineno <= len(lines) else ""
                    ok, reason = parse_exempt(line_text, today=today)
                    if not ok:
                        extra = f" ({reason})" if reason else ""
                        violations.append(
                            Violation(
                                rule_id="TEST-001",
                                file=rel,
                                line=node.lineno,
                                message=f"Unapproved module pytestmark.{mark_name} weakens the test gate{extra}.",
                                fix="Remove skip/xfail or add EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>).",
                            )
                        )
    return violations


def _scan_python_file(path: Path, rel: str, today: date) -> list[Violation]:
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    violations: list[Violation] = []

    if rel.startswith(("backend/", "harness/scripts/", "scripts/")):
        try:
            tokens = tokenize.generate_tokens(io.StringIO(text).readline)
            for tok_type, tok_str, start, _, _ in tokens:
                if tok_type == tokenize.COMMENT and PY_SLOP_RE.search(tok_str):
                    ok, reason = parse_exempt(tok_str, today=today)
                    if not ok:
                        extra = f" ({reason})" if reason else ""
                        violations.append(
                            Violation(
                                rule_id="SLOP-001",
                                file=rel,
                                line=start[0],
                                message=f"Unapproved lint/type suppression comment '{tok_str.strip()}'{extra}.",
                                fix="Fix the underlying type or lint error at its root cause, or document EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>).",
                            )
                        )
        except tokenize.TokenError:
            pass

    try:
        tree = ast.parse(text, filename=rel)
    except SyntaxError as exc:
        violations.append(
            Violation(
                rule_id="SYNTAX-001",
                file=rel,
                line=exc.lineno or 1,
                message=f"Python syntax error prevents static analysis: {exc.msg}",
                fix="Fix the Python syntax error before running verification gates.",
            )
        )
        return violations

    violations.extend(_check_python_utcnow(tree, rel))
    violations.extend(_check_python_tests(tree, lines, rel, today))
    return violations


def _scan_js_ts_html_file(path: Path, rel: str, today: date) -> list[Violation]:
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    violations: list[Violation] = []

    is_browser = _is_browser_source(rel, path.suffix.lower())
    is_domain = _is_domain_source(rel)
    is_tz_sensitive = _is_timezone_sensitive_source(rel)
    is_sw = _is_service_worker_file(rel)
    is_test = _is_js_ts_test_file(rel)
    is_frontend_src = rel.startswith("frontend/src/") and not is_test
    is_app_or_infra = rel.startswith(("frontend/", "src/", "worker/", "packages/", "supabase/"))

    for idx, line in enumerate(lines, start=1):
        if is_browser and (SEC_001_CLIENT_SECRET_RE.search(line) or SEC_001_STORAGE_RE.search(line)):
            violations.append(
                Violation(
                    rule_id="SEC-001",
                    file=rel,
                    line=idx,
                    message="Zero-Secret-in-Browser violation: privileged Supabase/PIN/session secret or client token storage detected.",
                    fix="Keep SUPABASE_SERVICE_ROLE_KEY, CHILD_PIN_PEPPER, DATABASE_URL, and private evidence URLs strictly server-side; use HttpOnly cookies via the same-origin Worker gateway.",
                )
            )

        if is_app_or_infra and not is_test and SEC_002_PUBLIC_BUCKET_RE.search(line):
            ok, _ = parse_exempt(line, today=today)
            if not ok:
                violations.append(
                    Violation(
                        rule_id="SEC-002",
                        file=rel,
                        line=idx,
                        message="Evidence privacy violation: public bucket / getPublicUrl is forbidden for HouseWorks private evidence (D08).",
                        fix="Use a private bucket (public: false) and serve authorized reads with no-store headers through the Worker gateway.",
                    )
                )

        if is_sw and SEC_002_SW_EVIDENCE_CACHE_RE.search(line):
            violations.append(
                Violation(
                    rule_id="SEC-002",
                    file=rel,
                    line=idx,
                    message="Evidence privacy violation: service worker must never cache private evidence routes (ED-20).",
                    fix="Restrict service-worker caching strictly to the public app shell; exclude /api/evidence and /storage/v1/object.",
                )
            )

        if is_domain:
            for match in JS_IMPORT_RE.finditer(line):
                target = match.group(1)
                if any(target == pkg or target.startswith(pkg + "/") for pkg in ARCH_001_FORBIDDEN_IMPORTS):
                    violations.append(
                        Violation(
                            rule_id="ARCH-001",
                            file=rel,
                            line=idx,
                            message=f"Pure CALC domain module '{rel}' imports forbidden runtime/UI dependency '{target}'.",
                            fix="Keep domain calculation modules pure (no React, Supabase client, Worker runtime, fetch, or storage).",
                        )
                    )
            if ARCH_001_FORBIDDEN_CALLS_RE.search(line):
                violations.append(
                    Violation(
                        rule_id="ARCH-001",
                        file=rel,
                        line=idx,
                        message=f"Pure CALC domain module '{rel}' invokes forbidden network/browser storage API.",
                        fix="Pass explicit inputs and clock instants into pure domain functions instead of calling fetch or storage.",
                    )
                )

        if is_tz_sensitive and ARCH_002_NAIVE_WALLCLOCK_RE.search(line):
            ok, _ = parse_exempt(line, today=today)
            if not ok and "timeZone" not in line:
                violations.append(
                    Violation(
                        rule_id="ARCH-002",
                        file=rel,
                        line=idx,
                        message="Naive local wall-clock Date getter risks host-timezone drift (ED-01).",
                        fix="Convert UTC millisecond instants using Intl.DateTimeFormat(..., { timeZone: householdIanaZone }) or explicit household calendar helpers.",
                    )
                )

        if is_frontend_src:
            for match in JS_IMPORT_RE.finditer(line):
                target = match.group(1)
                if target == "@supabase/supabase-js" or target.startswith("@supabase/supabase-js/"):
                    ok, _ = parse_exempt(line, today=today)
                    if not ok:
                        violations.append(
                            Violation(
                                rule_id="ARCH-003",
                                file=rel,
                                line=idx,
                                message="Direct @supabase/supabase-js import in frontend/src/ bypasses the same-origin Worker gateway (ED-06).",
                                fix="Route browser operations through the same-origin Worker gateway endpoints, or record an approved EXEMPT(...) tag if justified.",
                            )
                        )

        if not rel.startswith("harness/") and JS_SLOP_RE.search(line):
            ok, reason = parse_exempt(line, today=today)
            if not ok:
                extra = f" ({reason})" if reason else ""
                violations.append(
                    Violation(
                        rule_id="SLOP-001",
                        file=rel,
                        line=idx,
                        message=f"Unapproved TypeScript/ESLint suppression comment{extra}.",
                        fix="Fix the underlying type/lint issue or add EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>).",
                    )
                )

        if is_test:
            if TS_EXPECT_TRUE_RE.search(line):
                violations.append(
                    Violation(
                        rule_id="TEST-001",
                        file=rel,
                        line=idx,
                        message="Self-confirming literal boolean assertion detected (expect(true).toBe(true)).",
                        fix="Assert concrete domain/API behavior against an independently computed expectation.",
                    )
                )
            else:
                taut_match = TS_TAUTOLOGY_RE.search(line)
                if taut_match:
                    lhs = re.sub(r"\s+", "", taut_match.group(1))
                    rhs = re.sub(r"\s+", "", taut_match.group(2))
                    if lhs and lhs == rhs:
                        violations.append(
                            Violation(
                                rule_id="TEST-001",
                                file=rel,
                                line=idx,
                                message=f"Tautological assertion comparing identical expressions ({taut_match.group(1).strip()}).",
                                fix="Compare actual system output against an independently derived expected constant or fixture.",
                            )
                        )
            if TS_SKIP_RE.search(line):
                ok, reason = parse_exempt(line, today=today)
                if not ok:
                    extra = f" ({reason})" if reason else ""
                    violations.append(
                        Violation(
                            rule_id="TEST-001",
                            file=rel,
                            line=idx,
                            message=f"Unapproved skipped Vitest/JS test weakens the gate{extra}.",
                            fix="Remove .skip/.todo and fix the test, or add EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>).",
                        )
                    )

    return violations


def _normalize_model_slug(val: str) -> str:
    return re.sub(r"[\s_()]+", "-", val.strip().lower()).strip("-")


def _is_excluded_model(model: str, prefixes: tuple[str, ...]) -> bool:
    low = model.strip().lower()
    if not low:
        return False
    slug = _normalize_model_slug(model)
    if "orchestrator-argon" in slug:
        return True
    for prefix in prefixes:
        p_low = prefix.strip().lower()
        p_slug = _normalize_model_slug(prefix)
        if low.startswith(p_low) or slug.startswith(p_slug):
            return True
    return False


def _validate_model_policy_file(
    root: Path,
) -> tuple[tuple[str, ...], list[Violation]]:
    policy_path = root / "harness" / "model-policy.json"
    rel = "harness/model-policy.json"
    fix = (
        "Maintain valid harness/model-policy.json with all mandatory "
        "excluded_model_prefixes and zero excluded models in active roles."
    )
    has_governance_surface = (
        (root / "AGENTS.md").is_file()
        or (root / ".agents").is_dir()
        or (root / "harness" / "codex-room").is_dir()
    )
    if not policy_path.is_file():
        if not has_governance_surface:
            return MANDATORY_EXCLUDED_MODEL_PREFIXES, []
        return MANDATORY_EXCLUDED_MODEL_PREFIXES, [
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message="Missing required harness/model-policy.json governance file.",
                fix=fix,
            )
        ]
    try:
        data = json.loads(policy_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return MANDATORY_EXCLUDED_MODEL_PREFIXES, [
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message=f"Invalid JSON in harness/model-policy.json: {exc}",
                fix=fix,
            )
        ]
    if not isinstance(data, dict):
        return MANDATORY_EXCLUDED_MODEL_PREFIXES, [
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message="harness/model-policy.json root must be a JSON object.",
                fix=fix,
            )
        ]

    prefixes = data.get("excluded_model_prefixes")
    if not isinstance(prefixes, list) or not all(
        isinstance(p, str) and p.strip() for p in prefixes
    ):
        return MANDATORY_EXCLUDED_MODEL_PREFIXES, [
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message="harness/model-policy.json 'excluded_model_prefixes' must be non-empty strings.",
                fix=fix,
            )
        ]

    present_low = {p.strip().lower() for p in prefixes}
    missing = [p for p in MANDATORY_EXCLUDED_MODEL_PREFIXES if p.lower() not in present_low]
    merged = tuple(
        dict.fromkeys([*MANDATORY_EXCLUDED_MODEL_PREFIXES, *(p.strip() for p in prefixes)])
    )
    violations: list[Violation] = []
    if missing:
        violations.append(
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message=f"harness/model-policy.json missing mandatory prefixes: {missing}",
                fix=fix,
            )
        )

    roles = data.get("roles", {})
    if not isinstance(roles, dict):
        violations.append(
            Violation(
                rule_id="MOD-001",
                file=rel,
                line=1,
                message="harness/model-policy.json 'roles' must be a JSON object.",
                fix=fix,
            )
        )
    else:
        for role_key, role_val in roles.items():
            if not isinstance(role_val, dict):
                continue
            for field in (
                "selected_model",
                "selected_mode",
                "fallback_model",
                "planner_label",
                "internal_executor_label",
            ):
                val = role_val.get(field)
                if isinstance(val, str) and _is_excluded_model(val, merged):
                    violations.append(
                        Violation(
                            rule_id="MOD-001",
                            file=rel,
                            line=1,
                            message=f"Excluded model {val!r} configured in roles.{role_key}.{field}.",
                            fix=fix,
                        )
                    )
            if role_key == "independent_reviewer_fallbacks":
                routes = role_val.get("qualified_routes", [])
                if not isinstance(routes, list):
                    violations.append(
                        Violation(
                            rule_id="MOD-001",
                            file=rel,
                            line=1,
                            message="independent_reviewer_fallbacks.qualified_routes must be a list.",
                            fix=fix,
                        )
                    )
                else:
                    for item in routes:
                        m_val = item.get("model") if isinstance(item, dict) else item
                        if isinstance(m_val, str) and _is_excluded_model(m_val, merged):
                            violations.append(
                                Violation(
                                    rule_id="MOD-001",
                                    file=rel,
                                    line=1,
                                    message=f"Excluded model {m_val!r} in qualified_routes.",
                                    fix=fix,
                                )
                            )
    return merged, violations


def _collect_mod001_targets(root: Path) -> list[Path]:
    targets: list[Path] = []
    for rel_file in ("AGENTS.md", "README.md", "docs/WORKSPACE_PROTOCOL.md", "harness/README.md"):
        candidate = root / rel_file
        if candidate.is_file():
            targets.append(candidate)
    for rel_dir in (".agents/skills", "harness/codex-room", "harness/scripts"):
        base_dir = root / rel_dir
        if not base_dir.is_dir():
            continue
        for item in sorted(base_dir.rglob("*")):
            if not item.is_file():
                continue
            if any(part in {"__pycache__", ".pytest_cache"} for part in item.parts):
                continue
            if item.suffix.lower() in {".md", ".py", ".toml", ".json", ".yaml", ".yml", ".txt"}:
                targets.append(item)
    return targets


def _py_denylist_line_ranges(text: str) -> set[int]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return set()
    skip_lines: set[int] = set()
    for node in ast.walk(tree):
        target_names: list[str] = []
        if isinstance(node, ast.Assign):
            target_names = [t.id for t in node.targets if isinstance(t, ast.Name)]
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            target_names = [node.target.id]
        if any(MOD001_PY_DENYLIST_BLOCK_RE.match(name) for name in target_names):
            end_line = node.end_lineno or node.lineno
            skip_lines.update(range(node.lineno, end_line + 1))
    return skip_lines


def _scan_model_policy_compliance(root: Path, today: date) -> list[Violation]:
    prefixes, violations = _validate_model_policy_file(root)
    flex_parts = [re.escape(p).replace(r"\-", r"[-\s_]+") for p in prefixes]
    flex_parts.append(r"orchestrator\s*\(\s*argon\s*\)")
    escaped = "|".join(flex_parts)
    excl_re = re.compile(
        rf"\b(?:{escaped})(?:[-\s_()]+[a-z0-9._-]+\b|(?![a-z0-9_]))",
        re.IGNORECASE,
    )
    fix_msg = (
        "Replace excluded models and discontinued peer-coder/flash dispatch with "
        "qualified models from harness/model-policy.json (e.g. swarm with gemini-4-hydrogen-high)."
    )

    for path in _collect_mod001_targets(root):
        rel = _rel_posix(path, root)
        is_py = path.suffix.lower() == ".py"
        text = path.read_text(encoding="utf-8", errors="replace")
        lines = text.splitlines()
        skip_lines = _py_denylist_line_ranges(text) if is_py else set()
        for idx, line in enumerate(lines, start=1):
            if idx in skip_lines:
                continue

            has_excl = bool(excl_re.search(line))
            has_legacy_peer = bool(MOD001_SUBAGENT_PEER_RE.search(line))
            if not (has_excl or has_legacy_peer):
                continue

            if MOD001_PROHIBITION_RE.search(line):
                continue
            ok, _ = parse_exempt(line, today=today)
            if ok:
                continue

            matched = excl_re.search(line) or MOD001_SUBAGENT_PEER_RE.search(line)
            tok = matched.group(0) if matched else "excluded-model"
            violations.append(
                Violation(
                    rule_id="MOD-001",
                    file=rel,
                    line=idx,
                    message=f"Active/unprohibited excluded model or legacy peer dispatch '{tok}'.",
                    fix=fix_msg,
                )
            )
    return violations


def run_checks(
    root: Path,
    baseline_path: Path | None = None,
    use_baseline: bool = True,
    today: date | None = None,
) -> dict[str, object]:
    """Scan ``root`` for architecture, security, privacy, and test-quality violations."""
    current_day = today or date.today()
    root = root.resolve()
    all_violations: list[Violation] = []
    scanned_files = 0

    for path in sorted(root.rglob("*")):
        if not path.is_file() or _should_skip(path, root):
            continue
        rel = _rel_posix(path, root)
        suffix = path.suffix.lower()
        if suffix == ".py":
            scanned_files += 1
            all_violations.extend(_scan_python_file(path, rel, current_day))
        elif suffix in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".html"}:
            scanned_files += 1
            all_violations.extend(_scan_js_ts_html_file(path, rel, current_day))

    all_violations.extend(_scan_model_policy_compliance(root, current_day))

    baseline_keys: set[tuple[str, str, int]] = set()
    if use_baseline and baseline_path and baseline_path.exists():
        raw_base = json.loads(baseline_path.read_text(encoding="utf-8"))
        for item in raw_base.get("legacy_violations", []):
            baseline_keys.add((str(item["rule_id"]), str(item["file"]), int(item["line"])))

    active: list[Violation] = []
    baselined: list[Violation] = []
    for v in all_violations:
        if v.baseline_key() in baseline_keys:
            baselined.append(v)
        else:
            active.append(v)

    return {
        "root": str(root),
        "scanned_files": scanned_files,
        "status": "PASSED" if not active else "FAILED",
        "active_count": len(active),
        "baselined_count": len(baselined),
        "violations": [asdict(v) for v in active],
        "baselined": [asdict(v) for v in baselined],
    }


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run HouseWorks static architecture and security gates.")
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parents[2],
        help="Target HouseWorks directory (defaults to repository root).",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        default=None,
        help="Optional path to arch-baseline.json (defaults to <root>/harness/arch-baseline.json).",
    )
    parser.add_argument("--no-baseline", action="store_true", help="Ignore legacy baseline suppressions.")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON output.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    root = args.root.resolve()
    baseline_path = args.baseline or (root / "harness" / "arch-baseline.json")
    result = run_checks(root, baseline_path=baseline_path, use_baseline=not args.no_baseline)

    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(
            f"[arch_check] status={result['status']} scanned={result['scanned_files']} "
            f"active={result['active_count']} baselined={result['baselined_count']}"
        )
        for v in result["violations"]:
            print(f"  FAIL [{v['rule_id']}] {v['file']}:{v['line']} - {v['message']}")
            print(f"       FIX: {v['fix']}")

    return 0 if result["status"] == "PASSED" else 1


if __name__ == "__main__":
    sys.exit(main())
