# HouseWorks MVP — Implementation Agent Prompt

**Prepared:** 2026-11-30  
**Purpose:** Copy the prompt below into a later implementation session with the complete specification package.  
**Status:** This is a future handoff, not an instruction to implement or deploy during the specification session.

## Required inputs

Attach these documents together, or provide their actual locations in the later HouseWorks workspace:

1. HouseWorks-MVP-To-Spec-Handoff-2026-11-30.md — original confirmed continuation contract, included unchanged in the package archive.
2. HouseWorks-MVP-Specification.md — canonical behavior and engineering defaults.
3. HouseWorks-MVP-Implementation-Plan.md — dependency-aware slices S0–S8 and gates G0–G8.
4. HouseWorks-MVP-Acceptance-Scenarios.md — D01–D14 / A01–A20 coverage and planned behavioral checks.

Provide the actual repository/workspace and any already authorized private development environment when available. Real child setup data can be collected at the appropriate setup stage; do not put PINs or credentials into the prompt or persistent project documents.

---

## Copy-paste implementation prompt

You are implementing the confirmed **HouseWorks MVP** for Long Dang. The final **s** is part of the product name.

Read the original handoff, MVP Specification, Implementation Plan, and Acceptance Scenarios **in full before making changes**. Treat the handoff's D01–D14 decisions and A01–A20 anchors as the confirmed product contract. The specification formalizes that contract and explicitly labels ED-01–ED-20 engineering defaults. The implementation plan controls dependencies and evidence gates; acceptance scenarios control observable verification. None of the planned checks has already passed merely because it appears in those documents.

### Communication and authority

- Discuss progress, findings, decisions, and questions with Long in **Vietnamese**.
- Write durable instructions, code-facing documentation, plans, evidence, test reports, setup materials, and handoffs in **English**.
- Do not restart the requirements interview or ask Long to reconfirm settled rules.
- Keep confirmed requirements, setup data, engineering defaults, and unverified feasibility separate.
- Inspect the actual HouseWorks repository, working tree, branch/commit, AGENTS/CONTEXT/ADRs, dependencies, and existing tests. Honor relevant repository guidance and preserve unrelated user changes. Do not import another project's harness or invent a path, branch, tracker, account, deployment, or prior test result.
- If the repository/work location is missing, do useful contract/fixture/environment preparation and ask only the focused setup question needed to proceed. Do not select an unrelated remote repository.
- Implement the requested work persistently through the dependency gates. Resolve routine implementation details using this package and evidence. Ask only for a concrete conflicting product choice, missing access/setup decision, paid provisioning, or external action that lacks authorization.
- This prompt authorizes the implementation work requested in the later session. It does **not** independently authorize production deployment, a paid plan, public sharing, messages/invitations, tracker publication, or additional product scope. Use only a separately authorized private non-production setup for real-device validation.

### Starting state

At specification-package completion, no HouseWorks repository, application code, infrastructure account configuration, build, automated application test, real-device experiment, issue, PR, or deployment had been established for this project. Recheck the actual later workspace: it may have changed. The package date **2026-11-30 is not the children's participation start date**.

The initial users are a six-year-old on an iPad and a ten-year-old on an iPhone. Either device may be shared with a parent. One family is in scope; keep household ownership explicit. Sibling shared-device workflows and child self-claiming are outside the MVP.

Selected direction: **React + TypeScript + Vite PWA; Cloudflare Workers Static Assets; Supabase Auth, PostgreSQL, private Storage**. Follow the proposed thin same-origin application-session gateway unless evidence justifies an equivalent implementation preserving its security contracts. Recheck current official APIs, limits, and quotas. Do not assume an anonymous Supabase session provides the four-digit child PIN/device workflow or that unlimited static delivery means unlimited dynamic processing.

### Required first implementation slice

Follow S0, then S1 before broad UI or gamification work. S1 must use the **actual target iPhone and iPad**, in Safari and installed PWA mode where available, against an authorized secure non-production origin and real backend persistence/storage.

Build only the narrow fixed-task path needed to prove:

1. One-to-five-image capture lists, including repeated camera invocation, cancel/replacement, actual file formats, sizes, and orientation.
2. Required stored Before evidence before accepted start, and all required stored After evidence before accepted completion.
3. Authoritative countdown restoration after backgrounding, screen lock, force-close, reopen, parent use, and child return.
4. Foreground sound at about 50% and 75%, unlocked by user interaction, without a background-audio promise or replay burst.
5. Interrupted uploads, unknown-response reconciliation, cutoff failure, and no backdating/rescue.
6. Parent-to-child privilege downgrade enforced by the server, including stale requests and other tabs.

Use synthetic profiles and harmless media. Record the actual device/OS/browser/mode, source state, server timestamps, observed results, and limitations. Do not claim a desktop emulator, screenshot, mock backend, or official documentation proves device success. If device access is unavailable, keep G1 **BLOCKED**; continue only useful independent work and report the narrow missing access. Do not silently skip the gate.

### Non-negotiable behavior

**Execution and acceptance**

- Required original evidence is 1–5 Before photos and 1–5 After photos. No-photo tasks use server-accepted Start/Complete and remain no-photo through redo.
- Start only after required Before evidence is stored and accepted. Stop only after all required completion evidence is stored and the server accepts submission.
- A tap, captured image, upload intent, in-progress transfer, or browser clock is not accepted completion.
- Timers never pause for app departure, screen lock, parent mode, or redo waiting. Redo time starts only when the child starts redo.
- Timeliness must satisfy both duration and deadline. Preserve ED-01/ED-02's explicit millisecond/calendar boundaries. Valid-day late submission remains possible; next-day rescue does not.
- Reflection occurs after stopped execution. A 23:58 accepted submission followed by 00:05 reflection remains 23:58. Late/unfinished reasons and Other text are enforced; child emotion does not score points.
- End-of-day closure must not erase an accepted submission. Before-only abandoned attempts retain evidence for final parental zero handling. A delayed sweeper cannot extend execution rights.

**Review, scoring, and redo**

- Parents review with the child; outcomes are per occurrence, not one atomic day-wide decision.
- B = frozen base points × category multiplier. E = 0.5 negative, 1 neutral, 1.5 positive parental participation.
- Rejected/final not completed = 0.
- Full timely first-attempt approval = B × E.
- Accepted late, redo, or incomplete = min(0.5 × B × E, 0.5 × B). Restrict once even when several conditions apply.
- For B=20, unrestricted awards are 10/20/30; restricted awards are 5/10/10. Follow exact decimal/rational ED-03; do not introduce integer or intermediate rounding.
- Final review, participation assessment, exception, and award are immutable and commit once under retries/concurrent parents. Never finalize during RUNNING or REDO_PENDING work.
- Original mandatory reflection must be complete before requesting redo. Review the latest accepted result after a successful redo; original fallback is available only after an unsubmitted redo expires. An UNFINISHED claim cannot be approved as fully completed without a genuinely full accepted redo.
- At most one redo per occurrence; request consumes the allowance. Original duration remains, with no pause. Required redo evidence is 1–5 **new** photos, not a second Before/After pair.
- All recurring work, including weekly work, has same-original-day redo only. A one-off may have a new redo date/deadline. Near-midnight redo does not extend its day.
- Failed redo preserves valid original evidence for capped final review; it creates no successful redo, new completion day, Persistence badge, or extra redo.
- Technical exceptions may remove scoring lateness only for actual completed work affected by technical problems. They cannot change timestamps, reopen a closed occurrence, remove redo/incomplete caps, add redo, or manufacture on-time badge/metric eligibility.

**Privacy and retention**

- Evidence is private and household/role-scoped. Shared-device parent privilege must be revoked server-side; no privileged client token or service secret may remain as an alternate route.
- Preserve committed original/redo evidence until final review, including Before-only abandoned work. Delete photos three days after final parental decision, implemented as +72 hours in ED-12.
- Deny reads at expiry; poll bounded byte cleanup every five minutes with a normal target within 15 minutes, durable retries, and overdue evidence. Actual deletion must use the Storage API and include variants/retained versions. A metadata deletion alone is insufficient.
- Separate the +24-hour temporary uncommitted-upload policy. Commitment and orphan cleanup must be race-safe; committed Before evidence is never an orphan.
- Retain non-photo task/timing/reflection/review/points/progression/badge/streak history after photos disappear. Do not “solve” capacity by auto-finalizing or deleting pending review evidence.

**Progression, badges, and streak**

- Level 1 starts at actual participation; birthdays grant no levels.
- U = sum(P_k / B_k) using finally awarded points and the occurrence's fixed **original** period baseline. Derive B_k from actual schedule frequencies and all eligible calendar dates; never double the sample COMMON 20-point values.
- Follow the exact threshold table through L10, then T(L)=98+30×(L−10). No Level 10 cap, guaranteed age-eighteen level, or invented prehistory.
- Periods are Sep–Dec, Jan–Apr, May–Aug; first participation period is shortened. Do not reset lifetime state at period/birthday boundaries.
- NO_BUDGET blocks new original work belonging to that unconfigured period, not valid prior-period review/one-off redo. Never invent a divisor or retrospectively renormalize.
- Exactly four badges use cumulative bases 100/50/50/5. ×N is a tier, not a reward multiplier. Count original occurrences once. Accepted incomplete is not full completion.
- A streak requires at least one fully completed, finally approved COMMON occurrence on each consecutive household-local date. Approved late/redo and negative participation can qualify; accepted incomplete/personal-only/all-excused/no-COMMON days cannot.
- Pending review is provisional, today stays open, and confirmed best uses confirmed consecutive days only. Use the spec's deterministic pending-bridge fixture and recompute affected chains after decisions.
- Later one-off actual-work redo uses its new accepted work day; evidence-only redo uses the confirmed original work day. The occurrence credits one day only while retaining its original period baseline.
- Coverage is advisory per child, respects validity/expiry, unions schedules, and distinguishes one-offs. No freezes, automatic assignments, or streak-point bonus.

### Verification and operational obligations

Use the smallest practical behavioral seams: CALC for exact rules, authenticated API integration for actual database/storage/time/security/finality, and DEVICE for the real target hardware. Trace scenarios to D/A/ED IDs. Expected outcomes must be independent of implementation output. Keep test clocks out of production authorization.

Benchmark the chosen PIN slow-hash location and the thin gateway's actual CPU/request budget. Validate no-store private media access, direct-call denials, refresh/reconnect, and storage object removal. Prove scheduled retention without app activity, including missed-run recovery and actual provider inactivity behavior. Model real photo sizes, pending review days, egress, redo, and job invocations against current Free limits. Do not promise permanent zero cost or silently switch to a paid plan.

Proceed through S2–S8 in the plan's dependency order, allowing only independent parallel work. Keep maintenance S6 as a mandatory gate. Do not replace required API/device evidence with unit tests or a successful build. Run meaningful checks tied to concrete risks; avoid duplicate tests that merely mirror implementation structure.

### Required session outputs

Produce reviewable implementation source in the authorized HouseWorks workspace, the actual changes and source state, behavioral test/device evidence, completed versus blocked gates, setup values still missing, and operational limitations. Keep a durable English implementation handoff with the exact next action and a Vietnamese summary for Long.

Use PASS, FAIL, BLOCKED, or NOT RUN accurately. The earlier specification review and arithmetic checks are document checks only. Do not invent tests, screenshots, commits, PRs, accounts, readiness, or a production URL. If a requirement is infeasible under available access or provider limits, complete all useful authorized work, identify the precise conflict with evidence, recommend one concrete next choice, and ask only for that decision.

---

## Attachments and precedence reminder

This prompt is an execution aid, not an independent replacement for the detailed specification or scenarios. Later explicit Owner changes take priority and must be recorded. Otherwise preserve the original handoff and package contracts; surface a genuine contradiction instead of silently choosing a different product behavior.
