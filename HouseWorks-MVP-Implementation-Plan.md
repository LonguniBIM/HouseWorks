# HouseWorks MVP Implementation Plan

**Owner:** Long Dang  
**Version/date:** 1.0 / 2026-11-30  
**Status:** Planned work only. No slice has been implemented, tested, provisioned, or deployed in the specification session.  
**Authority:** [MVP Specification](HouseWorks-MVP-Specification.md) and the supplied 2026-11-30 handoff, D01–D14 / A01–A20.  
**Verification contract:** [Acceptance Scenarios](HouseWorks-MVP-Acceptance-Scenarios.md).  
**Future entry point:** [Implementation Agent Prompt](HouseWorks-MVP-Implementation-Agent-Prompt.md).

## 1. Delivery objective and boundaries

Deliver a single-family HouseWorks PWA through small observable slices, starting with actual target-device behavior and the authoritative acceptance boundary. Preserve the exact confirmed timer, review, scoring, redo, retention, progression, badge, and streak rules. Do not spend the first phase constructing all dashboards while camera/session/restore feasibility remains unknown.

This plan contains no dates of completion or estimates that imply device/account access already exists. A later implementation request authorizes the work it actually specifies. This document alone does not authorize production deployment, paid provisioning, a tracker publication, or changes to an unspecified repository. Real names, PINs, birthdays, participation dates, timezone, and workload are setup data, not invented test facts.

All slices operate at module/interface/behavior level. Choose concrete files and dependencies after inspecting the real HouseWorks repository and its guidance. No unrelated repository or project's AGENTS.md applies merely because it is accessible.

## 2. Dependency map

| Slice | Deliverable | Hard predecessors | Safe parallel work | Exit gate |
| --- | --- | --- | --- | --- |
| S0 | Actual work baseline, contract inventory, deterministic fixtures, development environment plan | Later implementation authorization and an actual work location | Pure arithmetic fixture preparation | G0: real repository/environment facts recorded; no invented setup or permissions |
| S1 | Narrow real iPhone/iPad vertical validation | S0; authorized secure non-production origin, device access, minimal backend fixture | CALC checks; interface design only for later slices | G1: both real devices prove core capture/acceptance/restore/audio path, or exact blockers documented |
| S2 | Persistent identity, occurrence, command and calculation foundation | S0; S1's session/media findings for final adapters | CALC score/budget/level suite and database contract design | G2: authenticated command seam, coherent snapshots, idempotency and role downgrade demonstrated |
| S3 | Assignment, recurrence, period activation and coverage | S2 | Review UI skeleton using fixtures; maintenance queue design | G3: actual plans generate independent correct occurrences/baselines and advisory gaps |
| S4 | Full initial execution, reflection and day closure | S1, S2, S3 | S6 maintenance implementation against S2 evidence contracts | G4: photo/no-photo end-to-end paths preserve all acceptance boundaries |
| S5 | Parent review, exact awards and one redo | S4 | S6 maintenance, S7 pure projections | G5: immutable finality/concurrency, scoring, failed/successful redo and attribution pass |
| S6 | Private evidence expiry, orphan cleanup and operations | S2 and evidence contracts from S4; S5 required for full retention exit | Runs alongside S4–S5 where interfaces are stable | G6: 72-hour expiry, byte deletion, retries and unattended operation proved |
| S7 | Lifetime progress, four badges, streak and dashboards | S3 and S5; S6 for post-deletion history checks | CALC projection checks can start after S0 | G7: exact historical attribution and dashboard metrics match immutable facts |
| S8 | Integrated family readiness and implementation handoff | G1–G7 | Documentation and setup rehearsal | G8: scoped acceptance evidence complete; deployment remains a separate decision |

The product integration critical path is S0 → S1 → S2 → S3 → S4 → S5 → S7 → S8. S6 is a separate mandatory branch merging before S8; it cannot be postponed as optional housekeeping. Design and CALC work may continue while device access is unavailable, but missing G1 must remain visible and cannot be relabeled as passed by desktop emulation.

## 3. Slice details

### S0 — Establish a real implementation baseline

**Purpose:** Make the next session concrete without repeating discovery.

1. Read the complete handoff and four specification-package documents. List D/A requirements, ED defaults, setup inputs, and F-01–F-05 feasibility gates separately.
2. Inspect the actual supplied/created HouseWorks repository, branch, commit, working tree, AGENTS/CONTEXT/ADRs, dependency manifests, and real build/test commands. Preserve existing user work. If no repository target exists, prepare the implementation work locally only as authorized and ask a focused work-location question when it becomes necessary; do not select an unrelated remote.
3. Establish the smallest CALC and authenticated API seams. Use stable synthetic children and household fixtures, a controllable non-production server clock, and non-sensitive media. Record that fixture dates, timezone, and points are not family setup.
4. Define the logical commands, actor scope, idempotency/result envelope, occurrence snapshot, and evidence manifest from the specification before choosing files.
5. Recheck current official platform documentation and account limits. Confirm actual access to a free/private development environment and a secure origin for real-device tests. No paid plan, production publication, invitation, or domain purchase is assumed.

**Outputs:** Actual repository/environment facts; minimal test fixture inventory; chosen runtime/library versions; safe non-production validation route; small unresolved access list. Documents and evidence are in English; updates to Long are in Vietnamese.

**G0:** The agent can identify its exact source state and what it may operate. Missing account/device data is labeled missing; no application functionality is claimed yet.

### S1 — Early real iPhone/iPad validation slice

**Purpose:** Resolve the highest-risk platform behavior before broad feature implementation. This is a thin end-to-end experiment inside the selected stack, not an alternate native app or a polished prototype.

**Minimal scope:** one synthetic household, parent authorization, a child profile/session, one fixed task snapshot, a real private evidence bucket, accepted Start/Submit operations, a timestamp-based focus screen, foreground audio, and read-after-reconnect. Include photo-enabled and photo-disabled fixture variants. The fixed task avoids needing the full recurrence engine, full parent dashboard, or gamification. Use actual server persistence/storage rather than localStorage-only success.

**Device matrix:** the actual ten-year-old's iPhone and six-year-old's iPad, each in Safari and installed Home Screen PWA mode where available. Record device model, OS/browser version, mode, secure origin, app/source version, permission state, and whether the parent-shared context was used. Do not invent minimum supported OS versions; support claims are limited to observed configurations.

| Experiment | Required observation | Evidence to retain |
| --- | --- | --- |
| Repeated native capture | Add one then five images to a stage; cancel a capture; remove/replace a selected image before committing; reject zero/six | Image count, actual type/size/orientation, accepted manifest, useful failure message |
| Stored Before gate | Failed/partial Before uploads do not start time; all selected valid Before evidence permits one accepted start | Storage state plus accepted command/result timestamps |
| Stored After gate | All required After evidence and server acceptance stop the timer; a tap or partial upload does not | Accepted submission versus upload progress and persisted attempt |
| No-photo path | Start/Complete work without hidden photo requirements | Server command and UI behavior |
| Timer continuity | Background, lock/unlock, force-close/relaunch, parent use and child return restore the same start/attempt | Persisted start and independently calculated elapsed time |
| Device clock error | Change device clock or test clock skew without altering server acceptance/late result | Actual server timestamps and displayed reconciliation |
| Foreground sound | With audible device settings and user gesture, observe 50% and 75% cues; resume without duplicate/missed-cue burst | Audible observation, threshold timestamps, foreground state, any permission limitation |
| Network interruption | Airplane mode or interrupted network before/during upload and after server acceptance but before response | Clear uploading/unknown/result states, idempotent reconciliation, no false acceptance |
| Boundary fixture | A controlled non-production cutoff expires while upload is pending; an accepted result survives delayed reflection | Server facts showing no backdate, no reopened execution, preserved reflection state |
| Shared-device privilege | Parent → child revokes parent application capability; stale request/tab is denied; child cannot invoke parent commands | Server denial evidence, session version, no raw secrets |

Determine an initial bounded image encoding/size profile from actual captures and network timings; prove the six-year-old can add the required image list without assuming native multi-capture support. Any compression must preserve enough visible evidence for parental review. Record HEIC/HEIF conversion/handling rather than assuming it works. Do not lower the required image count or accept incomplete transfers to make the experiment pass.

Use harmless test media and remove it after the experiment. Do not require real child photos for feasibility proof. If a controlled server cutoff is used, say so; a real device tested against a fixture is not evidence of a midnight production run.

**G1:** Each device/mode has observed results for capture, server acceptance, restoration, foreground audio, interruption, and role downgrade. Failure is either fixed within the contract and rerun narrowly, or documented as a concrete feasibility blocker. Desktop tests and vendor documentation cannot replace this gate. Full scheduling and dashboards should not be completed on an unproven device adapter.

### S2 — Persistent identity and domain foundation

**Purpose:** Turn the validated thin path into stable service boundaries.

Implement household/profile/device ownership, Supabase parent Auth adapter, revocable scoped application sessions, PIN hashing/throttling, private read authorization, and immutable occurrence/attempt identities. Benchmark the selected slow-hash location in a suitable trusted backend and the thin gateway's actual CPU/request limits; do not assume expensive hashing fits a Free Worker request. Verify parent-to-child downgrade across tabs, direct API calls, and retained credentials. Default-deny exposed database access; explicitly scope privileged backend operations. Use current documented APIs, not a guessed anonymous-child feature.

Implement command idempotency/payload/version checks, single-active-attempt enforcement, start-versus-edit serialization, finalization transaction primitives, and the fact/event contracts used by reporting. Keep file transfer separate from its final domain commitment. Establish deterministic exact calculations for score, budgets, levels, and calendar boundaries. Do not choose rounding differently in UI, preview, and finalization.

**G2 evidence:** authenticated API tests with real persistence; cross-household and cross-child denial; immediate stale-parent denial; duplicate command replay; different payload under same key rejected; concurrency chooses one coherent snapshot; exact decimal examples; no service secret in client artifacts. Relevant scenarios are in the access, scheduling, scoring precision, concurrency, and platform sections of the acceptance document.

### S3 — Scheduling, baseline activation, and coverage

**Purpose:** Let parents create a real plan while freezing a defensible progression denominator.

Build task template/schedule editing and independent child assignment, daily/selected-weekday/one-off recurrence, local calendar handling, duration/deadline/earliest-start validation, recurrence validity, and deterministic occurrence generation. Support “this occurrence” versus “from selected date onward” without mutating started work. Provide excusing with a reason and per-occurrence concurrency feedback.

Calculate each period's S and D from actual schedule frequencies and eligible dates, including no-task dates. Present the derivation before activation. A zero-budget period remains NO_BUDGET until there is a valid positive plan; never divide by one or silently repair a frozen baseline. Apply this guard to new original occurrences belonging to that period, while preserving valid prior-period reviews/one-off redos under their original positive baselines. First participation uses the actual date through period end; later periods follow the September-based cycle. The sample 80/140 standard points are not default baselines and COMMON 20 already includes ×2.

Coverage combines COMMON schedules per child, observes validity boundaries, identifies the next 28 dates and known later gaps/expiry, and separates a one-off from recurring future coverage. Keep warnings advisory when saving or excusing.

**G3 evidence:** recurrence dates/validity and DST fixtures; independent bulk-assigned identities; coherent edit/start race; correct sample arithmetic; exact S/D baseline derivation; zero-budget behavior; future-expiry gap; per-child missing-day report without automatic assignment.

### S4 — Initial execution, reflection, and day closure

**Purpose:** Complete the child's primary workflow against the actual schedule and evidence policies.

Deliver ordered dashboard/task timeline, forthcoming and actionable states, the focus screen, 1–5 Before/After images or no-photo actions, upload progress and unknown-result reconciliation, stored-evidence acceptance, continuous restored countdown, effective deadline/day-close display, and foreground cues.

Deliver unfinished-result submission and the separate five-emotion/reflection step. Require reasons for raw lateness or incomplete claims; Other needs text. Reflection begins after timer stop and can continue after midnight. Do not use child emotion as an award factor. Keep the child's active task on return from parent mode.

Implement command-enforced day close plus idempotent reconciliation/sweeping. Accepted submissions survive; unfinished uploads cannot be backdated. Closed Before-only attempts retain committed evidence and enter parental zero handling. Closed no-evidence work remains visible in the day summary without a false final-review event.

**G4 evidence:** A01–A06, A11, photo/no-photo variants, invalid counts/ownership, clock mismatch, accepted-response loss, required-reason boundaries, duration/deadline/day-close equality, and a delayed sweeper that does not extend eligibility. Repeat S1 device paths only where the integrated implementation changed their behavior.

### S5 — Final parental review, exact awards, and one redo

**Purpose:** Make review and points trustworthy before exposing achievement totals.

Deliver per-child/day review with original/redo evidence and times, neutral-default parent participation, understandable negative explanation, score preview, and immutable final confirmation. Support approve full, accept incomplete, reject, and one Request redo action with work-correction/evidence-only purpose. Keep ordinary parent-pending time distinct from child feedback; flag only >24 hours waiting for parent action, oldest first.

Implement the exact unrestricted/restricted scoring branches and documented technical-lateness exception. Preserve raw lateness and original timestamps; keep redo/incomplete caps. Commit final review, award, baseline attribution, badge/streak contribution facts, and photo due time atomically. A lost response, retry, or two parents cannot create another decision or award.

Implement redo start on the child's action, original duration, 1–5 new redo photos without a second Before stage, and no photos when the policy is off. Require completed original reflection before a redo request and prohibit finalization while RUNNING or REDO_PENDING. Use the accepted redo result after successful resubmission; an unfinished result cannot become full approval without a genuinely full accepted redo. Both daily and weekly redo stay on the original execution day; one-off redo may have a new day/deadline. Failed redo retains valid original facts for capped final review but never manufactures a redo completion, new work day, or Persistence achievement.

**G5 evidence:** A07–A10, A12, A16, A19; complete B=20 matrix and combined restrictions; fractional exactness; technical exception boundaries; one-redo concurrency; original snapshot/baseline preserved; zero-only Before evidence; immutable decision/assessment/award under every role.

### S6 — Retention, cleanup, and operational reliability

**Purpose:** Prove the photo policy without relying on users opening the PWA.

Build private evidence reads with exact due-time denial; final-decision +72-hour work items; bounded Storage API removal including variants; retained success/failure/next-retry state; and separately guarded +24-hour uncommitted-intent cleanup. Protect commit-versus-orphan races and never treat committed Before-only evidence as temporary. Keep durable metadata and achievement facts after removal. No original/redo evidence is deleted while final review is unresolved.

Use a documented supported scheduler and authorized server secret handling. Validate missed-run recovery and unavailability behavior under the actual Free account. Free projects can pause, and pending reviews can grow without a fixed limit; the implementation must surface those risks and storage pressure, not solve them by deleting pending photos or buying capacity. A paused/failed scheduler is not a passing retention gate. Specification references R02/R04/R10/R11 give the official basis; recheck them during implementation.

| Operations check | Acceptance evidence |
| --- | --- |
| Read at final+72h | Server denies evidence even if removal job has not finished |
| Physical removal | Storage API removal verified, no remaining object/version/thumbnail; metadata still available |
| Idempotent retry | Already-absent succeeds; temporary provider failure remains pending and recovers without duplicate domain effects |
| No user activity | Scheduled cleanup runs without app opening; record actual environment inactivity behavior |
| Orphan race | Either evidence commits and remains protected, or expired uncommitted intent is removed; no committed-data loss |
| Review delay | Unresolved original/redo photos survive beyond three days from upload; overdue review remains visible |
| Restart/recovery | Maintenance resumes overdue work after restart/outage; actual deletion lag recorded |

**G6:** all above observed with persisted evidence. Use controlled time for deterministic logic checks and a real scheduled interval for job operation; report which is which. Poll every five minutes; target byte deletion on the first eligible run and within 15 minutes under normal operation. Exceeding that target must remain a recorded failure, not an undocumented retention extension. If Free-tier operations cannot meet the contract, surface one concrete operational choice; do not claim success or silently enable a paid plan.

### S7 — Lifetime progress, badges, strict streak, and dashboards

**Purpose:** Project reliable achievements from finalized facts without new business rules.

Implement lifetime awarded points and exact U from original-period ratios; approved thresholds and continuation above L10; within-level progress; partial first period; September/January/May review views; and no reset at birthdays or period boundaries. A later review or actual-work redo may affect an earlier period's P, without changing its B.

Implement exactly four cumulative badge counters (100/50/50/5) with tier n=base×n. Requested-but-failed redo is not Persistence, and accepted incomplete work never counts as full. Use one contribution per original occurrence.

Implement qualifying/provisional/open/closed daily streak states, current/confirmed-best presentation, recomputation across rejected or late-approved days, and separate actual-work versus evidence-only redo attribution. A negative assessment can still qualify, multiple same-day COMMON approvals add one streak day, and missing/all-excused COMMON days break strict continuity. Never reset at a period boundary or grant streak points.

Complete both dashboards and exact count/rate definitions, today/seven-day/custom filters, planned/actual timing, pending feedback/review/redo states, and post-photo-expiry history. Do not label on-time rate as self-motivation. Count submitted separately from fully approved and link redo without adding assigned occurrences.

**G7 evidence:** A08, A13–A18, A20; all progression thresholds and example levels; leap year and no prehistory; badge tier boundaries; pending-day chains before/after late review and rejection; later one-off work/evidence-only redo across periods; zero denominators; filters and counts reconciled independently against immutable occurrence facts.

### S8 — Integrated family readiness and handoff

**Purpose:** Assemble a reviewable implementation result and an honest readiness statement.

1. Run the scenario suite through CALC/API/DEVICE seams. Use the actual final source state. Complete both target devices' changed flows, not only a standalone harness.
2. Rehearse a coherent family day: assign PERSONAL/COMMON tasks, photo/no-photo start, interruption, unfinished submission, reflection, parent review, one redo, final points, provisional then resolved streak, day close, photo expiry, and period attribution. Use synthetic setup until real setup is supplied.
3. Reconcile dashboards against independent counts and ledger facts. Verify that build output contains no privileged secrets or private test evidence.
4. Record exact test versions, actual commands, device evidence, failures/blocked cases, provider quotas/configuration, media sizing assumptions, and operational maintenance status. Passing document arithmetic is not a runtime pass.
5. Prepare English setup instructions, maintenance/recovery notes, and implementation handoff. Keep real secrets out of persistent documents. Explain the result and any necessary decision to Long in Vietnamese.

**G8:** no confirmed behavior is knowingly replaced by an engineering shortcut; all mandatory gates have evidence or a clearly identified blocker. Report **implementation-ready for review**, **blocked**, or **ready for a separately authorized deployment step**, as supported. Do not create a production URL or claim production readiness solely because a build succeeds.

## 4. Test and evidence strategy

Use the three specification seams consistently:

- **CALC:** score matrix/combinations, exact decimals/rational progress, period ranges/budgets, threshold edges, tiers, streak/coverage and metric denominators. Expected answers are independent fixtures, not values copied from the implementation.
- **API:** authenticated application commands plus real database/storage state. Include authorization attacks, concurrent finalization and start/edit, duplicate/unknown responses, retention/orphan races, and raw-object removal. Use isolated synthetic households to verify ownership boundaries while retaining the single-family product scope.
- **DEVICE:** actual iPhone/iPad and their real app context for capture, audio, interrupts, role changes and uploads. Never substitute browser emulation for device claims.

Each evidence item records scenario IDs, source state, environment/device, preconditions, actual action, expected/observed outcome, accepted server timestamps when relevant, and PASS/FAIL/BLOCKED/NOT RUN. Redact secrets and use test media. Do not fabricate screenshots, logs, commits, quotas, or results. Repeat only tests affected by a change or needed to resolve a remaining gate.

## 5. Data and migration constraints

There is no existing HouseWorks database or codebase to migrate in the source contract. If a later session discovers one, inspect it before assuming greenfield creation. Persist schema versions and stable identities from the first implementation; avoid fixtures that later masquerade as family history.

Never mutate finalized awards/reviews to repair a test or projection. Rebuild derived projections from immutable facts, and fix implementation defects against isolated fixtures first. Any genuine production-data correction or timezone migration would be separate scope. Normal schedule edits cannot alter historical snapshots or period baselines.

## 6. Setup, capacity, and decision handling

| Needed input/evidence | When it becomes necessary | Treatment |
| --- | --- | --- |
| Repository/work location and actual guidance | S0 | Focused setup question only if absent; do not guess a remote |
| Secure private test origin/account authorization | S1 | Use only explicitly available/authorized setup; no paid provisioning |
| Actual iPhone/iPad access and versions | S1 | Record availability and real results; unavailable devices keep G1 blocked |
| Parent accounts and household device authorization | S1 fixtures, actual S8 setup | No child email; no secret values in documents |
| Household timezone and actual participation dates | S3 actual setup | Confirm data; never infer from document/host time |
| Real task frequencies/settings and period plan | S3 actual setup | Compute frozen S/D from actual plan; sample day is not the schedule |
| Measured image size/type and upload profile | S1, confirmed S4 | Feed storage/egress estimate and acceptance behavior |
| Actual quotas, scheduled cleanup behavior and review delay | S6 | Resolve operations with evidence; do not weaken retention or promise forever-free use |

For capacity, calculate measured bytes per image × actual enabled-photo stages × actual occurrence frequencies, including redo, pending review days, three post-final days, uncommitted intents and any variants. Track downloads/egress independently of storage. Since unresolved review retention is unbounded, a finite quota is an operational envelope, not a proof that the product can store every possible backlog. Show overdue reviews and maintenance pressure to the parent/operator; do not auto-finalize or discard evidence.

Routine implementation details may be resolved by the specification's ED defaults and current repository evidence. Ask Long only when a concrete conflict changes confirmed behavior, a required access/setup choice is unavailable, paid provisioning is needed, or an external action lacks authorization. Present the completed useful work and the narrow unresolved decision, with its impact; do not reopen the full requirements interview.

## 7. Completion definition for the later implementation session

The result is reviewable source and evidence implementing this package, with all mandatory gates accounted for, actual setup separated from fixtures, and limitations stated. It includes a durable English implementation handoff and Vietnamese summary. External tracker publication, production deployment, paid upgrades, extra product features, and inferred school-year automations remain outside authorization unless Long separately requests them.
