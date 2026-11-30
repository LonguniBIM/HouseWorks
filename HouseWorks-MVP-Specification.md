# HouseWorks MVP Specification

**Owner:** Long Dang  
**Version:** 1.0 — specification package, 2026-11-30  
**Status:** Ready for a later implementation session; runtime feasibility remains unverified.  
**Authority:** The attached *HouseWorks — Handoff to the To-Spec Session*, prepared 2026-11-30, read in full. Its D01–D14 decisions and A01–A20 anchors are the confirmed product contract.  
**Language:** Discuss progress and decisions with Long in Vietnamese. Maintain project documents, plans, evidence, and handoffs in English.

This specification formalizes the approved design. It does not record an implemented application, provisioned account, passing application test, real-device validation, repository, issue, deployment, or launch commitment. No HouseWorks repository or tracker was supplied. The document date is not a child's participation start date.

Companion documents: [Implementation Plan](HouseWorks-MVP-Implementation-Plan.md), [Acceptance Scenarios](HouseWorks-MVP-Acceptance-Scenarios.md), and [Implementation Agent Prompt](HouseWorks-MVP-Implementation-Agent-Prompt.md). The specification owns behavior; the plan owns dependencies; the scenarios own verification expectations. Dxx and Axx refer to the source handoff. ED-xx identifies an engineering default selected in this specification, not an earlier Owner approval.

## Problem Statement

Long needs a private, practical way for two children to understand their chores, start work with fewer reminders, submit appropriate evidence, reflect on the result, and receive a fair parental decision. The initial users are a six-year-old on an iPad and a ten-year-old on an iPhone; either device may also be used by a parent. Parents need to assign age-appropriate work and review it together with each child without losing the distinction between submission, actual full completion, incomplete circumstances, and cooperation.

A generic checklist would lose the agreed timing, evidence, scoring, and long-term progression rules. A captured photo is not an accepted submission, a positive point award is not proof of full completion, delayed review must not penalize the child's execution, and shared-device navigation must not expose parent powers. The application must preserve these distinctions through interruptions, retries, concurrent parents, midnight, redo, photo deletion, and four-month reviews. [Handoff D01–D13]

## Solution

Build **HouseWorks**, a single-family PWA using the selected React, TypeScript, Vite, Cloudflare Workers Static Assets, and Supabase direction. Parents configure profiles and schedules, children execute one focused task at a time, and parents finalize each occurrence with the child. The server establishes accepted start/submission times and immutable final awards. Original and redo photos stay private while review is unresolved, expire three days after the final parental decision, and are removed without deleting the long-term non-photo history. [D01–D08, D14]

Children see today's timeline, potential and awarded points, normalized lifetime level, the four core badges, and a strict COMMON-task streak. Parents see separate counts and timing facts, review-ready work in oldest-first order, overdue review flags, and an advisory check of COMMON recurrence coverage. The app supports a continuous progression toward age eighteen without age-based free levels or period resets. [D09–D13]

### Evidence and decision classes

| Class | Meaning | Treatment |
| --- | --- | --- |
| Confirmed requirement | D01–D14 and A01–A20 in the supplied handoff | Preserve exactly unless Long explicitly changes it |
| Setup data | Names, avatars, PINs, birth dates, real participation dates, household timezone, parent accounts, actual schedules | Collect during setup; do not fabricate or treat as unfinished product discovery |
| Engineering default | ED-01–ED-20 below | Implement consistently; explain material deviations before changing observable behavior |
| Unverified feasibility | Real iPhone/iPad operation, safe session adapter, media sizes, quota and cleanup operation | Prove in the early slices and operational gates; official documentation is supporting evidence only |

## User Stories

1. As a **parent**, I want **to authenticate separately and authorize a household device**, so that **a child's profile PIN never grants administrative access**.
2. As a **child**, I want **to enter through my avatar and four-digit PIN without an email account**, so that **I can use my own assigned work simply**.
3. As a **parent sharing a device**, I want **switching to a child profile to remove parent privileges**, so that **the child cannot recover them through another tab, a saved request, or browser navigation**.
4. As a **parent**, I want **to create PERSONAL and COMMON work with task text, duration, deadlines, evidence rules, and points**, so that **the expected work and reward are clear**.
5. As a **parent**, I want **daily, selected-weekday, and one-off assignments with validity dates**, so that **the schedule matches real family routines**.
6. As a **parent**, I want **bulk assignment to produce independent child occurrences**, so that **one child's timer, review, or evidence cannot affect another's**.
7. As a **parent**, I want **to edit one unstarted occurrence or future occurrences from a selected date**, so that **I can adapt the plan while preserving conditions for work already started**.
8. As a **parent**, I want **to excuse unstarted work with a reason**, so that **it earns no points and does not distort the relevant completion denominator**.
9. As a **parent**, I want **advisory COMMON coverage by child and date**, so that **I can provide daily streak opportunities without being forced to save a complete schedule**.
10. As a **child**, I want **today's tasks in time/deadline order with upcoming and available states**, so that **I know what I can start next**.
11. As a **child**, I want **required Before evidence to be stored before the server starts my timer**, so that **an initial upload failure does not consume execution time**.
12. As a **child**, I want **a focused execution screen with description, duration, deadline, and submission controls**, so that **I can concentrate on the active chore**.
13. As a **child**, I want **foreground reminders around half and three-quarters of the duration**, so that **I can judge the remaining work**.
14. As a **child returning after an interruption**, I want **the same active task and elapsed time restored**, so that **leaving the PWA or parent use of the device cannot reset my countdown**.
15. As a **child**, I want **the earlier of duration expiry and deadline made clear**, so that **remaining duration does not mislead me about timely completion**.
16. As a **child**, I want **a submission to finish only after all required evidence is stored and accepted**, so that **I can distinguish uploading from successful completion**.
17. As a **child**, I want **to submit an unfinished result and explain it**, so that **a parent can assess its circumstances without pretending the chore is fully completed**.
18. As a **child**, I want **reflection after accepted submission to leave my execution timestamp unchanged**, so that **explaining my feelings cannot make the completed execution late**.
19. As a **child**, I want **five emotion choices and simple reasons**, so that **I can describe my experience without my reported feeling changing my points**.
20. As a **parent**, I want **a review screen combining original/redo evidence, timing, emotion, reasons, and a complete score preview**, so that **I can make the final decision together with the child**.
21. As a **parent**, I want **separate negative, neutral, or positive participation assessment**, so that **I can discuss cooperation and effort independently of the child's emotion**.
22. As a **parent**, I want **to approve full work, accept incomplete circumstances, request one redo, or reject**, so that **the response fits the observed result**.
23. As a **parent**, I want **a final confirmation that cannot later be edited or duplicated**, so that **both parents and the child share a stable result**.
24. As a **parent**, I want **work waiting for my action for more than 24 hours flagged oldest first**, so that **unfinished reviews remain visible**.
25. As a **child**, I want **redo to start only when I start it and to keep the original duration**, so that **time does not run while I am waiting for the request**.
26. As a **parent**, I want **redo dates to respect recurring versus one-off rules**, so that **old recurring tasks cannot become a next-day backlog**.
27. As a **family member**, I want **photo-disabled work to remain photo-disabled through redo**, so that **the agreed evidence policy stays consistent**.
28. As a **parent**, I want **abandoned attempts with Before evidence preserved for zero-point final handling**, so that **their photos are neither forgotten nor deleted from an unapproved clock**.
29. As a **parent**, I want **a documented technical-lateness exception within the agreed limits**, so that **a real technical delay can be addressed without changing timestamps or reopening closed work**.
30. As a **family member**, I want **private photos removed three days after final review while metadata persists**, so that **review evidence is temporary and achievement history is durable**.
31. As a **child**, I want **Level 1 at actual participation and progress normalized by my planned workload**, so that **growth does not depend simply on age or raw task volume**.
32. As a **parent**, I want **September–December, January–April, and May–August reviews with frozen baselines**, so that **later workload changes cannot rewrite historical progress**.
33. As a **child**, I want **the four agreed badges to accumulate by qualifying occurrences**, so that **each tier has a clear meaning independent of point multipliers**.
34. As a **child**, I want **a streak based on fully completed approved COMMON work on consecutive local dates**, so that **consistent contribution to the household is visible**.
35. As a **child waiting for review**, I want **provisional streak days distinguished from both success and failure**, so that **parent delay does not falsely erase my opportunity or inflate my confirmed record**.
36. As a **parent**, I want **today, seven-day trends, custom dates, and child filters with explicit metric denominators**, so that **I can review meaningful progress without treating submission or points as completion**.
37. As a **family member with poor connectivity**, I want **honest upload, reconciliation, and cutoff messages**, so that **I do not mistake a local tap for a server-accepted result**.
38. As a **project maintainer**, I want **behavioral verification of time, permissions, retries, immutable awards, and byte deletion**, so that **the family's agreed rules remain reliable across failures and releases**.

## Implementation Decisions

### 1. Engineering-default register

These details resolve the handoff's explicitly open implementation questions. They are not a new product interview and are not represented as earlier Owner decisions.

| ID | Selected default | Reason and limit |
| --- | --- | --- |
| ED-01 | Persist UTC instants at millisecond precision plus the household IANA timezone and local execution/attribution dates. A day is local midnight inclusive to next local midnight exclusive. | Supports timezone-correct days and DST; the household timezone remains setup data. Historical dates and timezone snapshots do not change with device timezone. |
| ED-02 | Timely means acceptance strictly before both duration expiry and deadline. Equality is late. Day-close equality is rejected. | Makes the zero-countdown boundary explicit; no grace period or browser-time acceptance. |
| ED-03 | Base points and configurable multiplier inputs have at most two decimal places. Keep standard points and awards exact through six decimal places, with no intermediate or integer rounding. Calculate normalized progress as exact period ratios; only display U to two decimals. | Preserves the half cap and threshold comparisons; this is the selected precision policy, not an approved integer-rounding rule. |
| ED-04 | Period budget is the sum S of actual planned standard occurrence points divided by D eligible calendar dates, including dates with no chores. Freeze S, D, schedule evidence, and period identity before period activation. | Uses actual recurrence frequencies; first participation clips the start only. Later schedule edits/excuses do not renormalize history. |
| ED-05 | S=0 creates an inactive NO_BUDGET setup state, not a frozen usable baseline. A new original occurrence needs a positive original-period plan before execution. | Never invent a divisor or silently repair a frozen baseline. Earlier-period review/valid one-off redo retains its earlier positive baseline and remains available; inactive dates are not streak freezes. |
| ED-06 | Use a same-origin application gateway with revocable opaque browser sessions; parent identity is verified by Supabase Auth, child scope by authorized device plus PIN. | A proposed adapter inside the selected stack; prove it early. Do not assume an anonymous Auth user implements the child contract. |
| ED-07 | Enforce role/household/device/session checks server-side; PIN verification is rate limited and parent-to-child switching revokes privileged application session capability. | UI hiding alone cannot meet the shared-device rule. Exact security controls are specified below. |
| ED-08 | Generate occurrence identities deterministically per schedule/child/date, use versioned schedule conditions, and serialize start versus edit/excuse. At most one active attempt per child. | Prevents duplicate recurrence, mixed conditions, and competing focused timers. |
| ED-09 | Ordinary parent-pending time begins when required reflection is complete; original reflection must be complete before requesting redo. Redo consumes the allowance when requested; failed redo preserves the original accepted result for capped final review. | Distinguishes parent waiting from child feedback, prevents bypassing original mandatory reasons, and prevents invented automatic rejection of valid original evidence. |
| ED-10 | Mutation commands use durable idempotency keys and version checks; final review, award, and achievement facts commit atomically. | Concurrent parents and ambiguous network responses must not duplicate outcomes. |
| ED-11 | Stage uploads under expiring intents; uncommitted intent/object TTL is 24 elapsed hours. Commitment and orphan cleanup compete under one guarded state transition. | An engineering cleanup value only; committed Before/After/redo evidence never becomes an orphan. |
| ED-12 | Three days means 72 elapsed hours after final parental decision. Deny reads at that instant; poll deletion every five minutes, persist/retry failures, and target byte removal within 15 minutes under normal operation. | The polling/cleanup target is operational scheduling, not an extra retention entitlement. Unattended reliability is a release gate. |
| ED-13 | Show confirmed streak information and a separately labeled provisional bridge through unresolved days; today is open until day end. | Never count pending as confirmed success or announce a break caused only by pending review. Detailed calculation below. |
| ED-14 | Dashboard counts are unique original occurrences. Submitted means an accepted initial submission; full completion means immutable full approval. Completion denominator is assigned minus excused, with unresolved counts visible; empty denominators show N/A. | Redo and positive incomplete awards cannot inflate completion. |
| ED-15 | Coverage combines an exact recurrence-validity interval check with a next-28-date view and the next known future gap/expiry. | A weekday Boolean alone misses expired schedules. The display horizon does not hide a known later gap. |
| ED-16 | Child-facing copy defaults to simple Vietnamese with icons and large touch targets; durable project documents remain English. Keep emotion/reason labels configurable copy, not scoring inputs. | Accommodates the actual users without inventing a psychological model. |
| ED-17 | Audio cues are once per foreground threshold crossing at 50% and 75% of original duration; do not replay a burst of missed background cues. | User interaction unlocks audio. No background/screen-off guarantee; visual time information remains available. |
| ED-18 | A technical exception changes scoring lateness only. Raw timing, measured timeliness, and the on-time first-attempt badge still use actual accepted timing. | No timestamp change or additional achievement exemption was approved. |
| ED-19 | A redo request invokes the redo score cap and consumes the only redo. Persistence requires an accepted redo submission followed by final full approval; either redo purpose qualifies. | A requested but never completed redo is not an achievement. No duplicate occurrence counts. |
| ED-20 | Offline displays are advisory. Start/submit/finalize require server acceptance. Unknown results reconcile by command identity before retry; cache only the public app shell persistently. | No offline award, backdating, hidden upload-success assumption, or persistent cross-profile photo cache. |

### 2. Domain terms and invariants

| Term | Contract |
| --- | --- |
| Household | Explicit ownership and one configured timezone; one family in this MVP |
| Child profile | Stable household child identity, separate from device/browser session and parent identity |
| Task template / schedule | Description and assignment rules; a schedule produces one-off, daily, or selected-weekday occurrences |
| Occurrence | One child's assigned work for one original execution date; owns frozen conditions, original period, at most two attempts, and at most one final review/award |
| Attempt | Original or single redo; owns accepted start, accepted submission, result claim, and evidence |
| Evidence | Private image objects with stage and commitment identity; Before, After, or redo, separate from reflection |
| Reflection | Child emotion, reason, and optional feedback after accepted submission |
| Final review | Immutable parental result, participation assessment, explanation/exception, score components, and confirmation instant |
| Award | Exact final points associated once with the occurrence and original period baseline, including an explicit zero when finalized |
| Period baseline | Frozen actual planned standard workload S/D and its derivation |
| Achievement projection | Rebuildable levels, badge counts, daily qualification, and streaks derived from immutable facts |

Mandatory invariants:

- Server-accepted start and submission are separate from uploads, reflection, parental decisions, and day closure.
- One occurrence has one child, one original period baseline, at most one redo, one immutable final decision, and at most one award; all totals count the original occurrence once.
- Work never pauses after an accepted start. No route, profile change, app interruption, or help action stops an active attempt.
- Full timely credit requires both time limits. An accepted submission survives midnight and later review.
- Final zero/incomplete decisions cannot become full completion through points, projections, retries, or technical exceptions.
- Streak attribution date may differ from the original execution date and original period for a later one-off actual-work redo. The three values remain separate.
- Only final parental decision starts committed-evidence retention. Day closure or an intermediate redo request cannot do so.
- Exact confirmed rules take precedence over an engineering default if a concrete conflict is discovered; record and resolve that conflict rather than silently changing either.

### 3. Modules and trust boundaries

| Bounded area | Responsibility and external contract |
| --- | --- |
| PWA interaction | Parent/child views, capture list, focused work, reflection, review preview, reconnect/reconcile, accessible feedback |
| Identity and authorization gateway | Parent Auth adapter, device enrollment, child PIN, scoped sessions, immediate mode downgrade, command authorization |
| Scheduling and calendar | Actual recurrences, timezone conversion, availability, immutable occurrence conditions, baseline planning, coverage advisory |
| Execution and evidence | Atomic accepted starts/submissions, attempt time facts, required stored object checks, staged/committed lifecycle |
| Review and awards | Review readiness, single redo, immutable finality, exact scoring, technical exception evidence, transactional awards |
| Progress and reporting | Original-period normalization, four badges, streak projection/recomputation, labeled dashboard counts |
| Maintenance | Day closure reconciliation, durable evidence deletion work, orphan cleanup, observable retry/overdue state |

**Selected platform [D14]:** React + TypeScript + Vite PWA; Cloudflare Workers Static Assets; Supabase Auth, PostgreSQL, private Storage. **ED-06:** keep browser requests same-origin through a thin Cloudflare Worker gateway for application sessions/commands and authenticated photo reads; retain transactional domain decisions in PostgreSQL. Scheduled Supabase jobs may invoke a small backend maintenance function. This adapter adds no new vendor and does not move authoritative state into a browser or Worker memory. Dynamic Worker traffic is budgeted separately from static assets. [R01]

The browser receives opaque application sessions in Secure, HttpOnly, SameSite=Strict cookies, never a service-role secret or administrative database credential. State-changing gateway calls verify the expected origin and an anti-CSRF token; a cross-origin form must not perform a parent action with an attached cookie. Parent provider tokens remain in the backend adapter; the browser uses application endpoints rather than the Supabase client as a second privileged path. PostgreSQL access exposed to client roles is denied by default, with household/child restrictions where exposure is needed. A privileged backend credential bypasses ordinary RLS, so backend commands must explicitly validate scope and use restricted callable operations; RLS is not claimed to protect a service-role bypass. Credentials and image URLs are excluded from logs.

This is a proposed application-session design, not a claim of out-of-the-box Supabase support. Auth documentation describes sessions/JWTs that can outlive a local sign-out, and anonymous sign-in does not establish recoverable child PIN profiles. Prove revocation, direct-call denial, refresh/reconnect, and separate browser contexts during S1/S2. [R05, R06]

### 4. Roles, shared devices, and permissions

| Capability | Parent in authenticated parent mode | Child in authorized device/profile mode | Unauthenticated or revoked device |
| --- | --- | --- | --- |
| Manage household, profiles, schedules, PINs, devices | Own household only | Denied | Denied |
| Execute, submit, reflect | Read/supervise; no fabricated child execution | Own assigned occurrences under server guards | Denied |
| Review, redo request, technical exception, final award | Own household only | Denied | Denied |
| Read evidence and history | Household records under retention | Own records under retention | Denied |
| Read another household/child scope | Other household denied | Other child and household denied | Denied |
| Change any final decision/award | Denied | Denied | Denied |

A parent must first connect or authorize a device. A four-digit PIN is checked server-side against a salted slow hash plus server-held secret; do not store plaintext or client-verifiable PIN material. Keep deliberately expensive hash verification in a suitable trusted backend within the selected stack, behind the thin gateway; benchmark its actual CPU/memory budget. Do not assume it fits the Free Worker's per-request CPU allowance. ED-07 starts with a five-failure limit in 15 minutes per device/profile and a 15-minute lock, plus a device-wide throttle to prevent profile cycling. Authenticated parents can reset access. The precise rate-limit storage must survive process restarts; authorization and rate-limit failures fail closed. Device authorization is revocable, and every privileged or child command verifies current enrollment/session version. [R12]

Parent-to-child switching rotates/revokes the privileged application session before child UI becomes usable. Clear parent state and sensitive views across tabs/back navigation; replay of a former parent application token is denied server-side. Entering parent mode from an active child task requires separate parent authentication and never pauses the task. Returning restores its server state. Reopening an authorized device may restore a valid child session or request its PIN; clearing enrollment requires parent reauthorization, not a child email account. Device recovery cannot create a duplicate child history. [D01; ED-06, ED-07, ED-20]

### 5. Scheduling, snapshots, and calendar behavior

The task form supplies name, description, category, assignee, execution date, positive duration, deadline, optional earliest start, recurrence/selected weekdays, validity start/end, base points, category multiplier, and **Required Before-After Images**. Reject non-finite or negative base points and non-positive multipliers; allow a zero-base task within an otherwise positive period plan. Apply ED-03 precision validation instead of silent rounding. PERSONAL defaults to ×1 and COMMON defaults to ×2; parents may change the COMMON multiplier. Bulk assignment creates independent child schedules/occurrences. Morning and evening routines are separate schedules. [D02]

Without an earliest start, work is available at local execution-day start. An earliest start disables execution until that instant. Late work remains startable/submittable within its valid day. Daily recurring deadlines must lie inside their execution day; validate impossible input and make the day-close boundary clear for every task, including weekly and one-off work. The deadline is an on-time limit, not a next-day execution grant. Order today's tasks by earliest availability/time, then deadline, with a stable identity tie-breaker. [D02; ED-01, ED-02]

Use inclusive local dates for recurrence validity and selected weekdays. Generate unique occurrences idempotently, at least for the displayed and actionable horizon, and derive future coverage from rules rather than requiring infinite materialization. No occurrences, missed days, or progression are invented before the child's actual participation date. Recurring instances are independent even when the previous instance remains in review. [D02, D10; ED-08]

An occurrence carries a coherent snapshot/version of task text, category, duration, deadline, evidence policy, points, multiplier, date, timezone, recurrence kind, and original period baseline. “This occurrence only” edits only the selected unstarted occurrence. “From selected date onward” creates a new schedule version and changes eligible unstarted future occurrences, preserving earlier and already started/submitted/reviewed records. Serialize competing start/edit/excuse commands so accepted execution uses one complete version. Do not combine an old duration with new points. [D02; ED-08]

Parents may excuse one or a selected day's group of unstarted occurrences, with a reason. Each occurrence is checked independently; a concurrent start cannot be cancelled by a bulk excuse. Excused occurrences earn zero, are excluded from completion eligibility, and give no streak protection. Warn when the only COMMON opportunity is excused but allow it. Once execution started, excuse is unavailable. [D02, D12]

Local boundaries are resolved using the configured IANA zone; next midnight is calculated as a calendar boundary rather than adding 24 hours. ED-01 rejects nonexistent or ambiguous local wall-time input for explicit correction/offset choice during setup, instead of silently shifting an intended deadline. A later timezone migration is outside this MVP; device travel never rewrites household history.

### 6. State model and authoritative commands

Model independent facts rather than one overloaded “done” flag. Attempt execution is READY, RUNNING, SUBMITTED, or CLOSED_UNSUBMITTED; reflection is NOT_DUE, REQUIRED, or COMPLETE; parental handling is WAITING_EXECUTION, WAITING_REFLECTION, PARENT_PENDING, REDO_PENDING, or FINAL. Availability/upcoming/late are derived from time. EXCUSED is an unstarted occurrence disposition. Photo retention is a separate lifecycle. These are logical states, not prescribed database enum names.

| Command / event | Preconditions | Accepted result | Failure / cutoff behavior |
| --- | --- | --- | --- |
| Start original | Authorized assignee; valid day/earliest time; no active child attempt; unstarted unexcused occurrence; positive period baseline; required 1–5 Before objects stored | Commit Before evidence and immutable conditions; server start timestamp; RUNNING | No accepted start if any required evidence fails; safe retries cannot start twice |
| Complete / submit unfinished | Same active attempt; still within its execution day; required 1–5 After objects all stored; result claim supplied | Commit required evidence and submission timestamp; stop execution; reflection REQUIRED | A tap, image, upload intent, partial upload, or lost connection is not success |
| Complete reflection | Accepted submission; valid five-choice emotion; reason for raw-late or unfinished result; Other has text | Persist reflection; parent-pending begins if awardable review is ready | Reflection may finish after midnight; never changes submission time |
| Day close | Current local instant reaches applicable day end | Close unsubmitted execution; preserve accepted submissions, reflection, and review | All commands enforce cutoff even if the sweeper is late |
| Request redo | Parent mode; PARENT_PENDING; original accepted reflection COMPLETE; no prior redo; permitted redo date | Consume redo allowance; record WORK_CORRECTION or EVIDENCE_ONLY; leave parent queue; await child start | Cannot bypass original mandatory reasons; recurring request after original day denied; no new occurrence or award |
| Start redo | Assignee; redo scheduled day; allowed earliest opportunity; no active attempt | Accepted redo start; original duration; RUNNING | Request time does not start countdown; no second Before stage |
| Submit redo | Active redo; within redo day; required 1–5 new redo objects stored | Accepted redo submission; reflection then new parent-pending interval | No photo requirement if original policy was off; no reopening after cutoff |
| Finalize | Parent mode; PARENT_PENDING with eligible accepted result/reflection, eligible closed zero case, or WAITING_REFLECTION for rejection only; never RUNNING or REDO_PENDING | Immutable final result, assessment, exact score, award, achievement facts and photo due time atomically | Serialize against request/start redo; stale/conflicting requests cannot overwrite the canonical outcome |
| Expire photos | Final decision exists and due instant reached | Deny reads; queue/remove every committed evidence object and variant | Retry failed removal; preserve all non-photo facts |

**Focused execution and timing.** While RUNNING, block navigation to other child HouseWorks features, while retaining the separately authenticated parent entry. Do not promise OS lock. Display duration, elapsed/remaining execution time, absolute deadline, effective on-time boundary, and day close when it truncates opportunity. Countdown uses accepted start and server time reconciliation; browser ticks only refresh the display. Leaving, locking, force-closing, parent mode, and reopening never reset the attempt. Reaching zero means late, but submission remains possible until day close. [D03]

Let start be s, duration d, absolute deadline h, accepted completion c, and applicable day end x. The original attempt is timely only when c < min(s+d, h), and an executable submission requires c < x. Each command resolves its authoritative instant at the serialization/acceptance point after required stored evidence is verified. A transaction that waits across x cannot use an earlier request-arrival time. Persist only a committed result; a lost acknowledgement must be reconciled by command identity. [ED-01, ED-02, ED-10]

Initialize/resume foreground sound in a user gesture. Cues at 50%/75% refer to the original allowed duration, not a new duration stretched to a deadline. Do not replay missed background thresholds on resume or delay submission for audio. Browser throttling and autoplay rules support this design, but actual iOS/iPadOS behavior is unverified. [D03; ED-17; R08, R09]

**Reflection.** Every accepted result has a five-choice child emotion step; emotion never changes points. On-time full work has optional free text. Raw-late or incomplete work requires a predefined reason or text; Other requires a short explanation. Parent assessment is separate negative/neutral/positive with neutral default; require a child-readable explanation for negative assessment as ED-16's concrete implementation of “should include.” An accepted 23:58 submission with reflection at 00:05 remains a 23:58 submission and the same attempt. Pending reflection is visible to child and parent, but ordinary awardable review waits for it. Rejection/zero handling can proceed without inventing missing child feedback. [D03–D05]

**Closure and failures.** No accepted submission by close means not completed and no next-morning actionable backlog. Before evidence from an accepted start remains committed; the occurrence enters the zero-only parent-handling queue with parent-pending time at close. A closed unstarted/no-evidence occurrence remains visible as not completed in the day summary; it does not need a fictitious final decision or photo timer. Parents may explicitly finalize it as zero. A late sweeper uses the original close instant for this queue event. Accepted submissions are never erased by closure. An upload still unfinished at close cannot be rescued, backdated, or reopened. [D02, D03, D05]

### 7. Final review, scoring, and redo

Parents review by child/day but finalize each occurrence independently. Show original/redo photos, both attempts' times, raw timing flags, result claim, child emotion/reasons, parent assessment, any documented technical exception, and the exact calculation before final confirmation. Final result, participation factor, explanation, technical exception, and points become immutable together. There is no administrator “correct award” action. [D04–D06]

Define B = frozen base points × frozen category multiplier and E = 0.5 / 1.0 / 1.5 for negative / neutral / positive participation.

| Final outcome | Exact reward |
| --- | --- |
| Rejected or final not completed | 0 |
| Approved fully completed, on time, no redo | B × E |
| Accepted late, redo, or incomplete result | min(0.5 × B × E, 0.5 × B) |

The restricted branch applies once if any restriction holds. Positive participation cannot exceed half of B on that branch. Both duration/deadline lateness, or late + redo + incomplete, do not stack halvings. [D06]

| B = 20 | Negative | Neutral | Positive |
| --- | ---: | ---: | ---: |
| Full timely original approval | 10 | 20 | 30 |
| Late approval | 5 | 10 | 10 |
| Redo approval | 5 | 10 | 10 |
| Accepted incomplete | 5 | 10 | 10 |
| Rejected / final not completed | 0 | 0 | 0 |

ED-03 example: base 0.01 × COMMON multiplier 1.01 gives B=0.0101; restricted negative reward is 0.002525, not 0, 0.01, or a rounded intermediate value. Preserve exact decimal awards, strip redundant display zeroes, and never use binary floating-point display rounding for eligibility. With at most two fractional digits in each configurable input, six award digits represent every approved factor exactly.

A documented parental technical exception may remove a scoring lateness penalty when actual work was completed and technical trouble caused late acceptance. Preserve the raw start/submission timestamps, reason, and exception justification. It cannot remove redo/incomplete restrictions, create a missing accepted submission, reopen a closed occurrence, backdate work, add a redo, or revise a finalized award. Under ED-18 it does not manufacture an on-time first-attempt badge or change measured raw timeliness. [D06]

**One redo.** The parent request records work correction or evidence-only supplementation under the single Request redo action. A redo starts when the child starts it, retains the original duration, and never pauses. With photos enabled, require 1–5 new redo images, preserving the original images; there is no second full Before-plus-After pair. With photos off, no required images appear. [D07]

Daily and weekly recurring work may be redone only on its original execution date. For one-off work, the parent may specify a new redo date and deadline. Original conditions and period remain unchanged; the new date/deadline apply only to the redo opportunity. Near-midnight redo retains the nominal duration but cannot extend its applicable day close. [D07]

ED-09/ED-19: requesting redo requires completed original reflection, consumes the single allowance, and triggers the cap even if the child never starts it. If the redo expires unsubmitted, preserve the original accepted result/evidence and return to parent handling. A parent may finalize on actually accepted original facts with completed mandatory reflection; original incomplete acceptance stays incomplete. No failed redo can become a successful correction, a new completion day, or a Persistence count. Where no accepted completion submission exists, final handling is zero only. This supplies a failure path without silently deleting a valid original submission or automatically approving it. Successful redo needs its own accepted submission/reflection, after which parent-pending starts anew.

The review basis is the original accepted result when there is no redo; after successful resubmission it is the accepted redo result, with all original evidence still visible. Original-result fallback after a requested redo is available only when that redo has expired without an accepted submission. A result claimed UNFINISHED can receive accepted-incomplete or rejection, never full approval, unless a genuinely full accepted redo replaces it. No finalization is allowed while either attempt is RUNNING or while the occurrence is REDO_PENDING. Serialize request redo, start redo, and finalization under the same occurrence version to prevent a stale parent preview from terminating an active countdown.

Review waiting more than 24 elapsed hours is flagged, strictly oldest first. Ordinary pending time starts when mandatory reflection completes, not while the child owes feedback. Requesting redo stops the interval; resubmission plus required reflection starts a new interval. Failed redo reenters at its day close if ready for parent action. Delayed parent review never changes execution lateness. [D05; ED-09]

### 8. Persistence, concurrency, evidence, and retention

Persistence must retain household/profile identity, versioned schedules, occurrence snapshots and baseline links, attempts, upload intents and committed image identities, reflection, review-ready intervals, immutable final decisions, exact awards, badge contribution facts, daily streak attribution, and maintenance status. Stable IDs and unique constraints enforce one original occurrence per schedule/child/date, at most one redo, one final decision, one award, and one achievement contribution of each kind per occurrence. [D01–D12; ED-08, ED-10]

Each mutation has a server-recorded idempotency key, actor/scope, command kind, payload fingerprint, expected version, and canonical result. Reuse with the same payload returns that result; reuse with different data fails. Finalization locks/serializes the occurrence, revalidates readiness/ownership and preview version, then commits the final decision, exact award, period attribution, qualification facts, and photo-expiry work together. A losing concurrent parent receives the existing immutable result, never a second award. Derived summaries may be rebuilt from those facts; they must never add a duplicate increment on retries or show a newer approval with older unexplained totals. [D05; ED-10]

**Uploads.** Use per-attempt/per-stage manifests of 1–5 selected images, with unique non-overwritable object identities. The server verifies storage success, object ownership, stage, attempt, count, integrity/size/type, and current occurrence version before acceptance. Dropping a selected but failed image requires an explicit revised manifest within the allowed count; never silently accept a partial set. An upload retry reuses its intent/object identity or explicitly supersedes it; it is not another attempt. New redo objects cannot substitute for original evidence. [D03, D07; ED-11]

Media encoding/compression and a bounded accepted image-size profile must be measured during S1 using the real cameras, including orientation and HEIC/HEIF behavior. Do not claim a particular encoder, file picker, or size cap is compatible before that slice. The app must support repeated capture into a 1–5-image list even when one native camera invocation yields one photo. Reject an unsupported file with a useful recovery instruction before accepting the submission; never bypass evidence requirements. No silent offline upload replay can change a cutoff. [D03, D14; R07]

**Privacy.** Store all evidence in a private bucket. Parent reads are household-scoped and child reads are own-profile-scoped. ED-06 uses an authenticated read gateway with no-store responses and no service-worker evidence cache; avoid long-lived signed download links that outlast role change or retention. Validate any replacement design against those same access properties. Do not log image contents, PINs, raw authorization tokens, or reusable private URLs. Evidence bucket versioning is disabled; if later enabled, deletion must remove retained versions too. [D08; R03, R04]

**Committed evidence retention.** Final parental confirmation atomically sets photo_due_at = final_decision_at + 72 hours for every original/redo image and derived variant. Before that event, retain all committed evidence, including abandoned Before-only attempts and unresolved redo. At due time, reads fail even if physical cleanup is awaiting retry. A bounded job polls every five minutes, removes bytes using the Storage API, and records actual deletion only after success or verified already-absent state. SQL metadata deletion is not byte deletion. Persist attempt count, last error, next attempt, and overdue age; repeated runs are idempotent. The target is byte removal on the first eligible run, within 15 minutes under normal operation; any later removal is an observable failure of that target, not a new product retention period. [D08; ED-12; R04]

**Temporary uploads.** An uncommitted upload intent expires 24 hours after issuance. The same guarded state transition must make either commitment or orphan deletion win, never both. Retry credentials are bounded by intent validity and the execution opportunity; uploading still does not grant acceptance after day close. Once attached to an accepted start/submission, evidence leaves orphan eligibility permanently and follows final-decision retention. Incomplete upload sessions, detached technical objects, and abandoned uncommitted replacements are separately cleaned; do not classify committed Before evidence by “no After photo.” [D08; ED-11]

After deletion preserve task conditions, timestamps, non-image evidence metadata/deletion status, emotion, reasons, parent feedback, final decision, points, baselines, levels, badge counts, and streak history. Show “photo removed after retention” rather than a broken image or missing review. No product-managed backup or thumbnail cache may silently retain evidence beyond the same policy; verify provider-side deletion/version behavior in operations. [D08]

Personal routines may have evidence enabled, including front-teeth Before/After brushing photos. Do not prohibit them globally. Model bedtime as **in bed and ready to sleep on time**, with photos off, so the child can submit before sleeping. [D08]

### 9. Periods, planned workload, and progression

Each child begins at Level 1 on the real participation start. Birthdays do not grant levels. Track lifetime finally awarded points and U = sum over periods of P_k / B_k, where P_k contains awards for occurrences belonging to original period k, and B_k is its fixed standard average daily workload before participation/late penalties. Delayed review and later one-off redo do not change the occurrence's baseline. [D09]

| Period | Local calendar range | Inclusive calendar days |
| --- | --- | ---: |
| School-year period 1 | September 1–December 31 | 122 |
| Period 2 | January 1–April 30 | 120, or 121 in a leap year |
| Period 3 | May 1–August 31 | 123 |

Transitions are January, May, and September. The first period starts on actual participation and ends at the containing period end; later periods use the full canonical dates. No tasks, points, missed days, badges, or streak history precede participation. No birthday or period boundary resets lifetime points, levels, badges, or streaks. Age eighteen is the planning horizon, not a forced reset or guaranteed final level. [D10]

**ED-04 derivation:** for the eligible date range, enumerate the actual planned occurrences with recurrence weekdays/validity, one-offs, known unstarted overrides, and known exclusions/excuses at the freeze. Let S_k be their standard points (base × category multiplier, each once) and D_k the count of all eligible local calendar dates, including no-task days. Store S_k and D_k exactly; B_k = S_k / D_k. Freeze the plan derivation before the first accepted execution of the active period. Later edits, new tasks, and excuses affect the actual workload/completion metrics but never that period's baseline. Prepare the next baseline from its actual committed plan.

If S_k=0, show NO_BUDGET and request a positive actual plan as setup; do not activate new original occurrences belonging to that period or fabricate a divisor. A positive baseline may then be created before any original execution for that period, with the canonical eligible date range and no invented past tasks. This is distinct from changing a previously frozen baseline. The guard always checks the occurrence's original period: earlier-period delayed reviews and valid later-date one-off redos continue under their original positive baseline even when the current calendar period is NO_BUDGET. Empty/inactive periods add no own-period awards/progress and do not reset prior achievements; post-participation dates without qualifying COMMON work still break streaks normally. [ED-05]

Calculate U from exact P_k × D_k / S_k ratios and compare to exact thresholds; do not accumulate rounded per-task fractions or round B_k first. Display-only rounding must not grant a level early. [ED-03]

| Level | U threshold |
| --- | ---: |
| 1 | 0 |
| 2 | 7 |
| 3 | 14 |
| 4 | 21 |
| 5 | 28 |
| 6 | 42 |
| 7 | 56 |
| 8 | 70 |
| 9 | 84 |
| 10 | 98 |

For L ≥ 10, T(L)=98+30×(L−10). Therefore L11=128, L20=398, L50=1,298, and L100=2,798; there is no Level 10 cap. Choose the greatest threshold not exceeding U. Within-level progress uses (U−T(L))/(T(L+1)−T(L)). [D09]

At a constant standard budget for an illustrative 120-day period, 80%, 100%, or 150% of that budget yields U=96, 120, or 180, hence Levels 9, 10, or 12 from a new start. This is an arithmetic illustration, not an 80% target or promised age-eighteen result.

| Owner's sample day | Age 6 standard points | Age 10 standard points |
| --- | ---: | ---: |
| Morning brushing | 10 | 10 |
| Evening brushing | 10 | 10 |
| Evening bath | 10 | 10 |
| In bed and ready to sleep on time | 10 | 10 |
| Tidy toys/books | 20 | — |
| Put shoes on rack | 20 | — |
| Sweep and mop, one task | — | 20 |
| Meal preparation and dishes, one task | — | 20 |
| Laundry | — | 20 |
| Hang clothes | — | 20 |
| Fold clothes | — | 20 |
| Task count / standard total | 6 / 80 | 9 / 140 |
| All timely and positive | 120 | 210 |

The 20-point COMMON amounts already include ×2; encode base 10 ×2 when using that default, not 20 ×2. Frequencies, durations, evidence, and actual dates remain setup inputs. Do not turn this heavy sample day into an assumed seven-day schedule or fixed average baseline. [D09]

### 10. Badges, streaks, and schedule coverage

| Core badge | Qualifying immutable full approval | Base count per tier |
| --- | --- | ---: |
| Diligence / Chăm chỉ | Any fully completed parent-approved occurrence, including late/redo | 100 |
| On-time / Đúng hẹn | Fully completed, actually on-time first attempt with no redo | 50 |
| Household helper / Trợ thủ gia đình | Fully completed COMMON occurrence | 50 |
| Persistence in correction / Kiên trì sửa sai | Fully completed occurrence with accepted redo | 5 |

Tier n requires n × base count in total: a base-100 badge reaches ×2 at 200 and ×3 at 300. ×N is a tier label, never a points multiplier. An occurrence contributes at most once to each applicable badge; accepted incomplete work contributes to none. Counts persist across periods. ED-19 requires an accepted redo for Persistence, including either supported redo purpose. [D11]

A qualifying streak day has at least one fully completed, finally parent-approved COMMON occurrence. Approved late work, full redo, and negative parent participation still qualify. Accepted incomplete work, personal chores alone, zero qualifying completions, and all-excused COMMON days do not. Multiple qualifying chores on one local date give one streak day. There are no freezes, extra streak points, or period reset. [D12]

Use the following work-day attribution independently of the original period:

| Final approved full result | Streak day |
| --- | --- |
| Original result without accepted actual-work redo | Local date of accepted original completion |
| Accepted WORK_CORRECTION redo | Local date of accepted redo completion |
| Accepted EVIDENCE_ONLY redo | Original work-completion date confirmed by parent, supported by the accepted original submission |
| Failed redo with original valid result finally approved | Original accepted completion date; never a new redo date |

No occurrence credits two days. Evidence-only redo cannot backdate an unaccepted original upload. Rejection of a provisional candidate removes its candidacy and recomputes affected chains unless another qualifying occurrence supports the day. [D12; ED-09]

**ED-13 projection:** each local day from participation is QUALIFIED (at least one final qualifying occurrence), PROVISIONAL (a plausible accepted COMMON candidate awaits reflection/review or redo resolution), OPEN (today still has opportunity), or NONQUALIFYING_CLOSED (past day with neither a qualifier nor unresolved plausible candidate). Parent review delay alone cannot turn PROVISIONAL into failure. For a later one-off work-correction redo, show original/new date attribution as unresolved until accepted/final facts resolve it; do not provisionally promise both dates. An accepted-incomplete candidate cannot produce confirmed streak credit.

State precedence is QUALIFIED first; otherwise a plausible unresolved candidate is PROVISIONAL; otherwise today is OPEN and an elapsed day is NONQUALIFYING_CLOSED. Both OPEN and PROVISIONAL today retain today's execution opportunity until day end. Confirmed best is the longest run of consecutive QUALIFIED dates only. Current display uses the latest consecutive confirmed suffix ending today if QUALIFIED, otherwise ending yesterday while today is OPEN or PROVISIONAL. An unresolved endpoint or intervening day is labeled “awaiting review,” with confirmed segments and the provisional bridge shown separately, rather than declared successful or finally broken. If yesterday itself is provisional, display no invented confirmed current total; retain the earlier confirmed segment with its dates. Only NONQUALIFYING_CLOSED is a proven break. [D12; ED-13]

Deterministic display fixture: three QUALIFIED dates, one PROVISIONAL date, then two QUALIFIED dates ending yesterday, with today OPEN or PROVISIONAL. Confirmed best is 3; the latest confirmed suffix is 2; the pending bridge is separate. Do not show a confirmed six-day streak or a final reset. Recompute all affected earlier/later chains when a review resolves, not just today's counter.

**Coverage advisory [D12; ED-15]:** per child, consider only COMMON schedules, intersect selected weekdays with recurrence validity, and union multiple schedules. Evaluate calendar-date intervals across known start/end changes; show the next 28 dates, recurring weekday coverage, and the next known gap/expiry even beyond the view. If no later schedule restores coverage, say so; do not imply infinite coverage after an end date. A one-off repairs only its date. Identify the child and dates/weekday gaps. Saving a plan with gaps or excusing work remains allowed; never auto-create chores.

Show this reminder on assignment: “To give your child an opportunity to maintain a daily streak, assign at least one common chore and use recurring schedules that collectively cover every day of the week.” Translate it plainly for the app. Coverage means an opportunity, not an earned streak.

### 11. Dashboards and metric definitions

The child dashboard provides next actionable task, description, duration, deadline, potential points, ordered today timeline (upcoming/available/active/submitted/redo), submitted versus approved-full counts, awarded points, level/progress, four badges, current/best/provisional streak, and parent feedback. Show potential points as a preview conditional on outcome, never as already awarded. Running work restores the focus screen. [D13]

The parent dashboard provides oldest-first review with >24-hour flags, feedback-required items distinct from parent-ready work, redo waiting, per-child task counts, and planned windows/deadlines alongside actual starts/submissions. Provide today, seven-day trends, custom local date range, and child filters; link redo to the original occurrence and retain raw versus adjusted scoring explanations. [D13]

| Metric | Exact basis / denominator [ED-14] |
| --- | --- |
| Assigned | Distinct original occurrences whose original execution dates lie in the chosen range |
| Excused | Those assigned occurrences explicitly excused while unstarted |
| Eligible | Assigned − excused; pending and failed work are not silently removed |
| Submitted | Eligible occurrences with an accepted initial completion submission, including unfinished claims; count once, show redo separately |
| Approved fully completed | Eligible occurrences with final full approval; late and successful redo may qualify |
| Accepted incomplete | Eligible occurrences finally accepted as incomplete; never included in approved-full |
| Closed without accepted completion | Distinct occurrences closed unsubmitted; separate from pending submitted reviews |
| Completion rate | Approved fully completed / eligible; expose pending count and label today's value as in progress; N/A if denominator is zero |
| On-time first-attempt rate | Actually on-time, final full approvals with no redo / all final full approvals in the selected cohort; label the denominator explicitly; N/A if none |
| Awarded points | Exact final awards for the selected original-occurrence cohort, regardless of review date; pending previews excluded |
| Streak | Qualifying work dates under §10, independent of the dashboard's original-occurrence date grouping |

Never call on-time rate “self-motivation percentage”; reminder-count data is not collected. The daily planned/actual view can show a later redo on its real day with a link to the original cohort, without counting a second assigned task. [D13]

## Testing Decisions

No existing repository tests or prior-art seam exists. All verification below and in the companion scenarios is **planned, not run**.

| Seam | External behavior to prove | Why this seam |
| --- | --- | --- |
| CALC — pure domain behavior | Exact score matrix/caps, precision, budgets, levels, calendar intervals, badge tiers, daily streak qualification/coverage | Fast deterministic checks of independent expected outcomes; test formulas and boundary properties, not component internals |
| API — authenticated commands with real PostgreSQL/storage integration | Permission denial, immutable snapshots, server acceptance, idempotency, parent concurrency, baseline attribution, closure, retention/orphan races and physical removal | Highest practical seam covering actual persistence and trust boundaries; mocks alone cannot establish finality or byte deletion |
| DEVICE — actual iPhone and iPad using the real interaction/service path | Safari and installed PWA camera lists, 1/5 images, accepted start/completion, interruption/reopen, foreground audio, shared-device role change, poor network | Desktop emulation cannot prove the target platform behavior |

Use a controlled test clock at the domain/service boundary for repeatable midnight, leap-year, threshold, 24-hour and 72-hour cases. Production commands never accept a child-supplied clock. For device tests, record real timestamps and supplement with a controlled non-production cutoff fixture; a simulated cutoff cannot substitute for a real resume/network experiment. Reconcile API outcomes with persisted facts independently of UI text.

The Acceptance Scenarios document maps every D01–D14 decision and A01–A20 anchor. Required regression emphasis: A04 accepted submission versus after-midnight reflection; A05 unfinished uploads; A07 combined caps; A11 retained Before-only evidence; A12 concurrent finalization; A16 redo attribution; A17 original period; A20 physical expiry with durable history. Tests must distinguish expected zero decisions from missing awards and pending from failed streak days.

The implementation plan puts a narrow secure real-device vertical slice before full scheduling, dashboards, or gamification. Pass means observed evidence on both actual devices in both relevant launch modes, not a build or browser screenshot. A partially supported requirement is recorded as blocked/failed and corrected within the contract or raised as one concrete conflict.

## Out of Scope

- Child self-claiming of unassigned tasks; sibling device-sharing workflows.
- Native apps, OS kiosk/lockdown, blocking other apps, or guaranteed background/screen-off audio.
- AI judgment of images, children, emotion, or performance; a psychological scoring model.
- Editable final reviews, post-final award corrections, repeated redo rounds, closed-day rescue uploads, or backdating.
- Reward shops, spendable/redeemable currency, public competitions, broad badge catalogs, extra streak rewards, freezes, or age-based free levels.
- Multi-family onboarding/business administration; household ownership remains explicit for isolation.
- An offline-authoritative workflow; device time cannot accept work or grant rewards.
- A household timezone migration after participation; historical timezone/date semantics remain fixed.
- Calendar/ChatGPT automations for the four-month in-product reviews.
- This session: application code, infrastructure provisioning, implementation tickets, tracker publication, production deployment, paid services, or an invented launch date. Later implementation does not automatically authorize production release.

## Further Notes

### Setup register — required later, not missing product decisions

| Input | Used by | Current status |
| --- | --- | --- |
| Child display names, avatars, PINs, exact birth dates | Profiles and age-appropriate planning | Not supplied; never put real PINs in project documents |
| Actual participation start per child | First eligible period and no prehistory | Not supplied; do not substitute 2026-11-30 |
| Household IANA timezone | All execution/calendar/streak boundaries | Must be confirmed during setup; device/client timezone is not implicit consent |
| Actual weekdays, validity dates, durations, deadlines, earliest starts, task text and evidence flags | Scheduling, coverage, period S/D | Not supplied; sample tasks are illustrative |
| Parent Auth accounts and authorized devices | Access and real-device session slice | Not provisioned/configured |
| Initial fixed period baseline | Progression | Derived from the actual plan; do not enter a guessed 80/140 daily average |
| Repository and tracker | Implementation work location/publication | No target supplied; no issue IDs or paths invented |

### Feasibility and operational gates

| ID | Unverified item | Required evidence before claiming readiness |
| --- | --- | --- |
| F-01 | Real iPhone/iPad capture, audio, PWA/Safari behavior, restoration | S1 device matrix with device/OS/browser mode, timestamps, interruptions, 1/5 images, observed cue behavior and failures |
| F-02 | Safe parent/device/PIN/session adapter | Server-side stale-role, revoked-device, direct-route, cross-child/household and refresh tests; chosen PIN-hash location/CPU budget measured; no retained administrative browser path |
| F-03 | Network acceptance and media compatibility | Real image sizes/types/orientation, bounded upload profile, interrupted/unknown-result recovery with unchanged acceptance rule |
| F-04 | Unattended 72-hour retention | Scheduled byte deletion without app activity, due-access denial, retry/missed-run recovery, private variants/version purge, and measured deletion delay |
| F-05 | Free-tier operating envelope | Actual quotas/configuration, media/egress including pending reviews, dynamic gateway requests/CPU, PIN verification and maintenance invocation budget, and project inactivity behavior |

Current official documentation supports the selected direction but not an operating HouseWorks installation. Cloudflare separates unlimited free static requests from dynamic Worker requests. Supabase Free currently lists a 500 MB database, 1 GB file storage, 5 GB egress plus 5 GB cached egress, and pausing after one week of inactivity. These are a 2026-11-30 documentation snapshot, not reserved capacity or perpetual zero cost. [R01, R02]

Estimate evidence bytes using actual photo-bearing occurrences × images per stage × measured bytes per image × (pending-review days + 3), plus redo, uncommitted uploads, and variants. Pending review has no product expiry, so no finite storage maximum follows solely from three-day post-review retention. The plan must surface storage pressure without deleting unresolved committed evidence, auto-finalizing reviews, or buying capacity. Scheduled functions are documented, but inactivity/pausing and bounded runtime remain real cleanup risks. [D08, D14; R02, R10, R11]

No Owner product decision is currently blocking this package. Setup values are deferred to their proper stage; ED defaults are explicit; F-01–F-05 remain unverified. If the actual providers cannot meet a confirmed requirement within authorized limits, report the specific failed evidence and a concrete choice rather than weakening that requirement.

### Reference register

The supplied handoff is the primary product source; references to its D/A IDs are precise requirement citations. Technical references below were opened against official documentation on **2026-11-30**. Recheck mutable quotas and APIs when implementing/provisioning. Technical implications in this specification are engineering choices, not assertions that those sources endorse HouseWorks' design.

| Ref | Official source | Fact used |
| --- | --- | --- |
| R01 | [Cloudflare Static Assets billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | Static versus dynamic request billing/limits |
| R02 | [Supabase pricing](https://supabase.com/pricing) | Free capacity and inactivity pause snapshot |
| R03 | [Supabase bucket fundamentals](https://supabase.com/docs/guides/storage/buckets/fundamentals) | Private RLS/JWT access and signed-URL lifetime |
| R04 | [Supabase delete objects](https://supabase.com/docs/guides/storage/management/delete-objects) | Storage API byte deletion and versioned-object distinction |
| R05 | [Supabase user sessions](https://supabase.com/docs/guides/auth/sessions) | JWT/session lifetime and sign-out revocation considerations |
| R06 | [Supabase anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous) | Anonymous authenticated role and identity-recovery limitations |
| R07 | [MDN capture](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture) and [file input](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file) | Capture variability; multiple file selection is not proof of repeated camera behavior |
| R08 | [MDN timeout behavior](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout) | Browser background timer throttling |
| R09 | [MDN Web Audio practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) | AudioContext user-interaction requirements |
| R10 | [Supabase scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions) | Scheduled backend invocation mechanisms |
| R11 | [Supabase function limits](https://supabase.com/docs/guides/functions/limits) | Bounded runtime; cleanup must use bounded retryable batches |
| R12 | [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | Dynamic request and CPU budgets constrain the thin gateway and hash placement |

### Continuation and change control

Later implementation must read the handoff and all four package documents, inspect only a real supplied/created HouseWorks repository, establish actual setup values, and follow the dependency gates. Engineering defaults may be refined with evidence while preserving observable requirements; document any change and its acceptance impact. A confirmed product change requires a specific Owner decision, not a broad repeat interview. Record actual results as PASS, FAIL, BLOCKED, or NOT RUN with evidence. This package grants no claim that feasibility or production readiness is already achieved.
