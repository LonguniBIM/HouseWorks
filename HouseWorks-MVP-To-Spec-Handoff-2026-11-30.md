# HouseWorks — Handoff to the To-Spec Session

**Owner:** Long Dang  
**Prepared:** 2026-11-30  
**Status:** MVP design confirmed; formal specification and implementation have not started.  
**Next workflow:** `to-spec`  
**Language contract:** Discuss progress, decisions, and questions with Long in Vietnamese. Write persistent project instructions, specifications, plans, training materials, task packets, evidence, and handoffs in English.

## 1. Objective

Turn the confirmed HouseWorks design into an implementation-ready specification in a new session, without repeating the requirements interview. This document preserves the continuation state and the agreed product contract; it is not the formal specification, an implementation, or proof that the proposed platform works on the target devices.

The user explicitly confirmed **“Xác nhận thiết kế MVP HouseWorks”**, then requested this handoff to proceed with `to-spec` in a new session.

### Read this first

- The name is **HouseWorks**, including the final **s**.
- The MVP serves one family: a six-year-old using an iPad and a ten-year-old using an iPhone. Each child may share their device with a parent.
- Parents assign work, children execute and submit it, and parents finalize the outcome together with the child.
- Evidence submission, reflection, parental review, points, and end-of-day closure are distinct events.
- Final parental decisions are immutable. A task occurrence receives at most one final award.
- Preserve the rules in Sections 3–6. Do not replace them with generic chore-app conventions.
- Start by reading the `to-spec` skill and this entire handoff. The next deliverable is a specification package, not more discovery or an app deployment.

## 2. Current state

| Area | State |
| --- | --- |
| Product discovery | Completed through the HouseWorks interview; final design explicitly confirmed |
| Existing authoritative artifact | This handoff consolidates the confirmed conversation; there is no earlier project specification to reference |
| Repository, branch, commit | No HouseWorks repository or Git baseline has been established |
| Source files / implementation | None established for this project |
| Prototype / device validation | Not performed |
| Backend, hosting, accounts | Proposed providers selected; no provisioning or configuration performed |
| Build, automated tests, deployment | None run or produced |
| Issue tracker / publishing target | None selected |
| Authorization | Prepare the handoff now; the next session is intended to formalize the confirmed design with `to-spec` |

Do not invent repository paths, issue IDs, account configuration, test results, deployments, or a launch date. The document date is not the children's participation start date.

## 3. Settled decisions

### D01. Purpose, roles, and access

HouseWorks is a private family PWA that helps children see their chores, work with fewer reminders, submit evidence where required, and receive parent-reviewed rewards. Daily parental review should remain practical.

- Parents are administrators. They create child profiles, assign and schedule tasks, review evidence and feedback, and finalize rewards.
- Child entry uses an avatar/profile and a **four-digit PIN** on a device that a parent has connected or authorized for the household. Children do not need their own email accounts.
- Parent-area access requires separate parent authentication. Switching to a child profile must not leave parent permissions available.
- Account for a child sharing a device with a parent. Siblings sharing one device is outside the MVP requirement.
- Each occurrence belongs to one assigned child. Bulk assignment to multiple children creates independent schedules/occurrences, timers, evidence, reviews, and awards.
- Keep household ownership explicit in the data model, while delivering a single-family MVP.
- Unassigned tasks that children claim themselves are a future feature.

### D02. Task definition and scheduling

Task configuration includes:

| Field | Agreed behavior |
| --- | --- |
| Name and description | Explain the work and expected result |
| Category | PERSONAL or COMMON; COMMON means household/shared-benefit chores |
| Assignee | One child per occurrence |
| Execution date | The local day on which the occurrence can be performed |
| Duration | Allowed execution time |
| Deadline | Date/time governing timely completion |
| Earliest start | Optional; show upcoming and disable starting before this time |
| Recurrence | Daily or selected weekdays in a weekly schedule |
| Recurrence validity | Start date and end date |
| Reward | Base points and category multiplier |
| Evidence | **Required Before-After Images** toggle |

- Default category multipliers are PERSONAL ×1 and COMMON ×2; parents can change the COMMON multiplier.
- Without an earliest-start restriction, work is available from the start of its execution day.
- Morning and evening routines use separate schedules.
- Show today's tasks in time/deadline order.
- Passing the deadline does not immediately prevent starting or submitting during the valid execution day; late scoring applies.
- Daily recurring tasks have deadlines within their execution day, preventing overlap with the next daily occurrence.
- Offer edits for “this occurrence only” or “from the selected date onward.”
- Already started, submitted, or reviewed occurrences retain their original duration, deadline, points, evidence policy, and other conditions.
- Parents can excuse unstarted occurrences, individually or in a selected day's group, with a reason. Excused tasks earn zero points and are excluded from the relevant completion-rate denominator.
- Excusing is not a way to pause or cancel an active countdown.
- At the end of the applicable execution day, an occurrence with no accepted completion submission closes as not completed. It does not become an actionable backlog item the next morning.
- Submitted occurrences remain available for reflection and review as applicable; day closure must not erase an already accepted submission.

Use one explicit household timezone consistently for execution days, recurrence, deadlines, period boundaries, and streaks. The household's configured timezone remains setup data; do not use the execution host's UTC midnight as the family's day boundary.

### D03. Execution, evidence, and countdown

**Initial attempt with required photos:**

1. Child captures and submits **one to five Before photos**.
2. The server accepts the start only after the required Before evidence is successfully stored. The countdown begins at that accepted start.
3. The focused execution screen displays the task description, time information, and execution/submission controls.
4. Child submits **one to five After photos**.
5. Completion is recorded and the countdown stops **only when all required After photos are successfully stored and the server accepts the completion submission**.
6. The child then completes the emotion/feedback step.

**Without required photos:** Server-accepted Start and Complete actions replace the photo steps. Photos are not silently required by another part of the workflow.

The focus screen prevents access to other **HouseWorks features** during execution. It is not an operating-system lock and does not promise to prevent switching apps, locking the device, or leaving the PWA.

- Audible reminders occur around 50% and 75% of elapsed duration while the app is in the foreground.
- Background or screen-off audio is not required.
- Leaving, closing, reopening, switching to the parent area, or interrupting the app does not pause or reset the timer.
- Returning to the child profile restores the active task.
- Persist authoritative start/completion timestamps; do not calculate elapsed time by counting browser timer ticks.
- Reaching countdown zero marks lateness; the child can still submit until execution-day closure.
- Full timely credit requires satisfying **both duration and deadline**. Show the effective on-time boundary when the deadline arrives before the duration would end.
- A submission tap, a captured image, an upload-init request, or an upload in progress is not accepted completion.
- No early “stop/help” action that terminates the timer was accepted.

**Incomplete work:** The child identifies the result as unfinished and submits the current evidence if required. The server-accepted submission ends execution. The mandatory reason is completed during reflection before an awardable parental review. Parents may accept the circumstances under the capped points rule or reject it. An accepted incomplete result is not a fully completed chore.

**Reflection boundary:** The countdown has already stopped before the emotion/reason form. Time spent on reflection must not make execution late. An accepted submission at 23:58 followed by reflection at 00:05 remains a 23:58 execution submission. Retain a state such as “feedback required”; mandatory feedback must be complete before ordinary awardable review. This is not a new attempt and does not create another streak day.

**Midnight upload failure:** If the required submission is genuinely not accepted before day closure, close the occurrence under the ordinary rule. No accepted decision grants reopening, next-day rescue uploads, or backdating based on upload initiation.

### D04. Child reflection and parent assessment

These are separate information channels:

- The child selects from five emotion choices. Their self-reported feeling does **not** modify points.
- For an on-time completed task, free-text feedback is optional.
- Late or incomplete results require a reason. Predefined reasons may satisfy this requirement, with optional extra text.
- Choosing “Other” requires a short explanation. Keep this usable by a six-year-old.
- Parents separately assess participation/cooperation/initiative/effort as **negative, neutral, or positive**.
- Neutral is the default. Negative assessment should include an explanation the child can understand.
- The parent assessment is not a score for whether the child reported happiness or sadness.

Exact emotion labels, icons, predefined reasons, and copy can be specified during design; do not invent a psychological scoring model.

### D05. Parental review and finality

Parents review with the child, examining original and redo evidence, task timing, emotion, reasons, and feedback before confirming.

Supported outcomes/actions:

- Approve a fully completed result.
- Accept incomplete work because of its circumstances, subject to the half-points cap.
- Request one redo, as an intermediate action.
- Reject/finalize as not completed, with zero points.

Review is organized by child/day but decisions are per occurrence. Do not require one atomic decision for the entire day.

- Show the outcome and complete score calculation before final confirmation.
- After confirmation, parents **cannot edit the final decision, participation assessment, or award**.
- Award only after final review, exactly once. Concurrent parents and repeated requests must not overwrite a finalized result or double-award.
- In-app reminders flag work waiting for parent action for more than **24 hours**, with the oldest first.
- A redo request moves work out of the parent-pending queue; resubmission starts a new parent-pending interval.
- Delayed parental review does not make a child's submission late.

**Abandoned attempts with evidence:** If an attempt has Before photos but no accepted completion at day closure, it must still appear for parental handling. The parent finalizes not completed/zero points. That final decision starts the photo-deletion clock. System day closure alone is not final parental review, and Before photos alone do not justify half points.

### D06. Points: exact approved calculation

Define:

- **B** = base task points × category multiplier, the occurrence's standard points.
- **E** = parental participation factor: negative 0.5, neutral 1.0, positive 1.5.

| Outcome | Final reward |
| --- | --- |
| Rejected / final not completed | 0 |
| Approved fully completed, on time, without redo | B × E |
| Late, or redo, or incomplete but accepted | min(0.5 × B × E, 0.5 × B) |

Apply the restricted factor **once**, even if several restricted conditions apply.

For **B = 20**:

| Result | Negative | Neutral | Positive |
| --- | ---: | ---: | ---: |
| Full, on-time, first-attempt approval | 10 | 20 | 30 |
| Late approval | 5 | 10 | 10 |
| Redo approval | 5 | 10 | 10 |
| Accepted incomplete circumstances | 5 | 10 | 10 |
| Rejected / not completed | 0 | 0 | 0 |

Consequences:

- Positive participation cannot raise a restricted award above 50% of B.
- Late plus redo does not halve twice.
- Exceeding both the duration and deadline does not halve twice.
- A documented parental technical exception may remove a lateness penalty caused by technical problems where work was actually completed.
- That exception does not remove redo/incomplete caps, alter recorded timestamps, reopen a closed occurrence, or grant an additional redo.
- Exact fractional-point precision/rounding was not explicitly selected. Expose and resolve that implementation detail consistently; do not claim integer rounding was approved.

### D07. Redo contract

- At most **one redo** per original occurrence.
- The redo countdown starts when the child chooses **Start redo**, not when the parent requests it.
- Duration equals the original duration; it never pauses.
- With photos enabled, require **one to five new redo photos**, retaining original evidence. Do not require a second full Before-plus-After pair.
- With photos disabled, redo does not suddenly require photos.
- “Request redo” covers actual work correction and evidence-only supplementation. Distinguish the purpose for correct streak attribution; do not reinstate a separate “Request additional evidence” action.
- **All recurring occurrences, daily and weekly, can be redone only within their original execution day.**
- After that day, a parent can finalize the review but cannot request redo for that recurring occurrence.
- For a one-off task, the parent can set a new redo execution date and deadline.
- Preserve original attempt timestamps and conditions.
- A redo remains part of the original occurrence, with one final reward and at most one completed-occurrence count.

Near-midnight redo keeps its original duration setting but does not extend the execution-day closing boundary. The UI must show the effective remaining opportunity.

### D08. Evidence privacy and retention

- Restrict evidence to the owning household and appropriate roles; photos must not be public.
- Preserve original and redo evidence while review is unresolved.
- Delete photos **three days after the final parental decision**.
- Do not start this clock at capture, upload, an intermediate redo request, submission, or system day closure.
- Keep task metadata, timestamps, feedback, final decisions, awarded points, progression, badges, and streak history for long-term tracking after photo deletion.
- Temporary uncommitted uploads and unattached technical blobs need a separate cleanup design. No exact orphan-file TTL was approved, and such cleanup must never remove committed Before evidence as if it were an orphan.
- Parents may enable evidence for brushing teeth, including front-teeth Before/After photos; do not silently prohibit all personal-routine photos.
- Model the bedtime routine as “in bed and ready to sleep on time,” with photos off, allowing submission before sleep.

### D09. Progression from initial use toward age eighteen

Each child starts at **Level 1 when they actually begin using the app**. Age informs the workload parents assign; birthdays do not grant free levels.

Keep lifetime awarded points and normalize level progress by the period's planned standard workload:

- Let **P_k** be points finally awarded for tasks belonging to period k.
- Let **B_k** be that period's fixed standard average daily point budget, based on the child's actual planned schedule before participation bonuses/penalties.
- Lifetime normalized progress is **U = sum(P_k / B_k)**, measured internally as standard days.

Use each occurrence's original period baseline even when the parent reviews it in a later period. Freeze that baseline for the period; do not retrospectively renormalize history after schedule edits. A workload change within a period may change progression speed until the next planned baseline. Determine the next period's baseline from its actual plan.

The UI can show awarded points, level, and progress without introducing a separate spendable currency. Eighteen is the planning horizon, not a guaranteed shared final level or forced reset.

**Approved level thresholds in U:**

| Level | Threshold |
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

For **L ≥ 10**, **T(L) = 98 + 30 × (L − 10)**. Examples: L11 = 128; L20 = 398; L50 = 1,298; L100 = 2,798. Continue the formula rather than hard-capping progression at L10.

Illustrative 120-day period: receiving 80%, 100%, or 150% of the standard daily budget yields U = 96, 120, or 180, reaching Levels 9, 10, or 12 respectively from a new start. These are calculation examples, not an 80% passing requirement.

**Sample daily workload supplied by the owner:**

| Task | Age 6 | Age 10 |
| --- | ---: | ---: |
| Brush teeth in the morning | 10 | 10 |
| Brush teeth in the evening | 10 | 10 |
| Evening bath | 10 | 10 |
| In bed and ready for sleep on time | 10 | 10 |
| Tidy toys/books | 20 | — |
| Put shoes on the rack | 20 | — |
| Sweep and mop, one combined task | — | 20 |
| Meal preparation and dishes, one combined task | — | 20 |
| Laundry | — | 20 |
| Hang clothes | — | 20 |
| Fold clothes | — | 20 |
| **Tasks / standard points on this sample day** | **6 / 80** | **9 / 140** |
| **All on-time and positive: maximum points** | **120** | **210** |

The listed 20-point COMMON chores **already include** the default ×2 multiplier. Do not multiply them by two again.

Actual weekday frequencies are setup data. Do not assume that every sample task happens seven days a week or use a heavy sample day as the period's average without checking its schedule.

### D10. Four-month review periods

The cycle begins with the school year in **September**:

| Period | Calendar range | Days |
| --- | --- | ---: |
| 1 | September 1–December 31 | 122 |
| 2 | January 1–April 30 | 120, or 121 in a leap year |
| 3 | May 1–August 31 | 123 |

Review transitions occur in January, May, and September. The first participation period is shortened from the actual start date to the current period end, then full cycles follow.

- No invented tasks, points, missed days, or streak history before actual participation.
- No reset of lifetime points, levels, badges, or streaks at period boundaries or birthdays.
- September is the cycle start, not an assumed birth month.
- Exact dates of birth, participation start dates, and future workload plans have not been supplied.
- Do not promise an exact level at age eighteen without those inputs and explicit performance assumptions.
- These in-product review cycles are not a request to create ChatGPT/calendar automations.

### D11. Achievement badges

Badge **×N means achievement tier**, never a reward multiplier.

| Badge | Qualifying event | Base count per tier |
| --- | --- | ---: |
| Diligence / Chăm chỉ | Fully completed, parent-approved occurrence | 100 |
| On-time / Đúng hẹn | Fully completed, approved on-time first attempt | 50 |
| Household helper / Trợ thủ gia đình | Fully completed, approved COMMON occurrence | 50 |
| Persistence in correction / Kiên trì sửa sai | Fully completed, approved occurrence after redo | 5 |

Tier n requires **n × the base count in total**, not a triangular sum of incremental goals. For a base of 100, ×2 requires 200 total and ×3 requires 300 total.

- Count the original occurrence once even if it has a redo.
- Approved late completion can count toward general completion badges, but not the on-time first-attempt badge.
- An incomplete result accepted for points does not count as fully completed.
- Tiers accumulate across four-month periods.
- The four badges above are the agreed core; do not expand the MVP into an extensive unapproved badge catalog.

### D12. Streak and schedule-coverage reminder

A streak is a strict sequence of **consecutive local calendar days**, with at least one **fully completed, parent-approved COMMON occurrence** on each day.

- Approved late work and approved full completion after redo qualify.
- Negative parental participation assessment does not invalidate otherwise qualifying completed work.
- Accepted incomplete work, personal tasks alone, and zero qualifying common completions do not qualify.
- Multiple qualifying common tasks on one day contribute one streak day.
- A pending parent decision is provisional, visually distinct, and must not be treated immediately as failure.
- Confirmed longest streak uses confirmed qualifying days.
- Today retains its opportunity until day end; do not break a streak merely because today has not yet been completed.
- A day with no common task assigned, or with all common tasks excused, breaks the streak if no common task is actually completed. There are no freezes.
- Late parent review attributes credit to the accepted work-completion day, not the review day.
- For actual work redone on a later one-off date, use that new completion day.
- For evidence-only redo on a later date, use the original work-completion day when the parent confirms it.
- An occurrence contributes to only one day, never both original and redo days.
- Resolve rejected pending work by recomputing affected chains when that day has no other qualifying completion.
- No period reset or additional streak-point bonus was approved.

**Task-assignment reminder:**

> To give your child an opportunity to maintain a daily streak, assign at least one common chore and use recurring schedules that collectively cover every day of the week.

The implementation must:

- Check coverage separately for each child, counting only COMMON tasks.
- Allow several schedules collectively to cover seven days.
- Respect recurrence start/end dates, including future gaps after a schedule expires.
- Identify missing children/days in the coverage display.
- Warn when excusing the only common task could leave a day without a qualifying opportunity.
- Distinguish a one-off task covering a particular date from recurring coverage of future weeks.

This is an **advisory reminder**, not a blocker, automatic assignment, or guarantee of a streak. Parents can still save incomplete coverage or excuse a task.

### D13. Dashboard and interaction surfaces

**Child dashboard:**

- Next actionable task, description, duration, deadline, and potential points.
- Today's ordered task timeline with upcoming, available, active, submitted, and redo states.
- Submitted count distinct from parent-approved fully completed count.
- Awarded points, level progress, badges, current/best streak, and parent feedback.
- Focused execution screen while a task is active.

**Parent dashboard and review:**

- Oldest-first review queue, over-24-hour flags, and work awaiting redo.
- Per-child assigned, approved fully completed, incomplete, and excused task counts, plus awarded points.
- Daily planned windows/deadlines alongside actual start/submission times; link redo to its original occurrence.
- Today, seven-day trends, custom date range, and child filters.
- Child-reported emotion separate from parental participation assessment.
- Original Before/After evidence, redo evidence, timestamps, feedback/reasons, and score preview together in review.

Do not label on-time rate as a measured “self-motivation percentage”; reminder-count data is not captured. Positive points are not evidence that work was fully completed.

### D14. Proposed platform and scope boundary

The confirmed direction prioritizes a rapid, initially free MVP within provider quotas:

- **React + TypeScript + Vite PWA**
- **Cloudflare Workers Static Assets** for the frontend
- **Supabase Auth, PostgreSQL, and private Storage** for the backend

No infrastructure has been created and no real-device compatibility has been demonstrated. Platform quotas, billing, authentication implementation, and operational limits must be checked against current official documentation when specified or provisioned. Do not promise perpetual zero cost.

The implementation plan should begin with a narrow real-device validation of camera capture, multiple-image submission, authoritative countdown restoration, foreground audio, and interrupted uploads on the target iPhone/iPad.

Explicitly deferred or not authorized by this design:

- Child self-claiming of unassigned tasks.
- Sibling device-sharing workflows.
- Native apps, OS kiosk/device lockdown, or guaranteed background audio.
- Automatic AI judgment of photos or children.
- Editable final reviews.
- Additional redo rounds or automatic rescue of closed occurrences.
- A reward shop, redeemable currency, public competition, or extra streak rewards.
- Paid provisioning, publishing to an unspecified tracker, or production deployment.

## 4. Superseded proposals — do not restore

| Earlier idea | Final decision to preserve |
| --- | --- |
| App named HouseWork | HouseWorks |
| Fixed ten-day photo retention / deletion from upload | Three days after final parental decision; pending evidence remains |
| Parent can correct a finalized review | Final review and award cannot be edited |
| Separate “Request additional evidence” action | One “Request redo” action with work-correction/evidence-only purpose |
| Timer starts when parent requests redo | Starts when child starts redo |
| Repeated halvings for each restriction | Apply half once and enforce the final 50% cap |
| Child emotion directly changes points | Only the separate parent participation assessment changes points |
| Age-based free levels or a short raw-point ladder | Start at Level 1; normalize by fixed period workload and use the approved thresholds |
| Small introductory badge counts as the tier system | Core tiers use 100 / 50 / 50 / 5 qualifying occurrences |
| No-common-task or excused day protects streak | Strict calendar-day streak; no qualifying common completion means a break |
| Upload initialization establishes completion | All required evidence stored plus server-accepted completion establishes it |
| Technical exception reopens closed work | It can address technical lateness for scoring, not reopen/backdate |
| New year or review period resets gamification | Lifetime accumulation continues |

## 5. Acceptance anchors for the next specification

These are **required scenarios to formalize**, not tests already executed.

| ID | Scenario | Required outcome |
| --- | --- | --- |
| A01 | Required Before upload fails | No accepted start or countdown until start requirements succeed |
| A02 | Child leaves the app or parent uses the shared device | Countdown continues; child return restores the same active work |
| A03 | Deadline occurs before allotted duration ends | Timely eligibility follows both limits; remaining duration does not override deadline |
| A04 | All required After evidence accepted at 23:58; reflection finished at 00:05 | Completion remains 23:58; retain pending feedback, not “never submitted” |
| A05 | Required After upload is unfinished at execution-day close | No completed submission; close the occurrence without implicit reopening |
| A06 | Parent reviews yesterday's accepted submission today | No lateness caused by the review delay; preserve original period and work date |
| A07 | B=20; late plus redo; positive assessment | Final award is 10, not 15 or 5 |
| A08 | Incomplete work accepted with positive participation | At most half points; no full-completion badge or streak credit |
| A09 | Parent requests redo for yesterday's recurring occurrence | Disallow redo, including weekly recurrence; final review remains possible |
| A10 | Redo starts shortly before midnight | Original duration retained; execution-day close is not extended |
| A11 | Started task has only Before evidence and auto-closes | Parent handles final zero-point decision; photos retained until three days after it |
| A12 | Two parents finalize simultaneously / finalization is retried | One immutable decision and one award; no double-counted progression/badges |
| A13 | Three qualifying COMMON completions on one day | One streak day, three qualifying completion counts for applicable badges |
| A14 | Parent decision remains pending | Day is provisional, not prematurely failed or included as a confirmed longest streak |
| A15 | All COMMON tasks excused or none scheduled | No qualifying completion means streak breaks after day end |
| A16 | Actual redo versus evidence-only redo on a later one-off date | Use new actual completion date versus confirmed original date; never credit both |
| A17 | Schedule changes or final review crosses a period boundary | Historical progress uses the occurrence's fixed original period baseline |
| A18 | Weekend COMMON recurrence expires | Coverage warning reflects the resulting future gap; no automatic chore creation |
| A19 | Task has photos disabled and then needs redo | No mandatory photos introduced |
| A20 | Final decision is followed by photo expiry | Remove evidence bytes under the retention rule; retain non-photo history and awards |

## 6. Open items / blockers

There is **no known remaining product decision that requires restarting the interview**. Keep three categories separate:

### Setup data, not missing product design

- Children's display names, avatars, PINs, and exact dates of birth.
- Real participation start date and household timezone confirmation.
- Actual first-period schedules, weekday frequencies, durations, deadlines, earliest starts, evidence toggles, and task text.
- Initial fixed daily baseline derived from those schedules.
- Parent account configuration.

Do not fabricate these inputs. They do not block writing the specification.

### Engineering details to make explicit in the specification

- Precise domain states and transitions separating execution, submission, reflection, review, closure, and photo expiry.
- Safe child-profile sessions, separate parent authentication, authorization enforcement, and private evidence access.
- Server-authoritative timestamps; duplicate/retry handling; concurrent finalization; atomic award/progression recording.
- Occurrence generation, timezone behavior, effective deadline/day-close boundaries, and snapshot/version semantics.
- Fractional-point precision and consistent rounding.
- Exact period-budget averaging convention, first shortened period, and zero-budget handling, while preserving fixed baselines and actual schedule frequencies.
- Idempotent photo cleanup, retry behavior, and a separately identified temporary-upload cleanup policy.
- Pending-streak display/recomputation and clear dashboard metric denominators.
- Foreground camera/audio behavior, restoration after interruptions, and upload-failure messages.

These are implementation questions, not permission to alter settled product behavior. Label chosen defaults and genuine assumptions. Ask one focused question only if a concrete conflict or material owner choice cannot be resolved consistently.

### Unverified feasibility / operational risk

- Real iOS/iPadOS camera, multi-image upload, foreground sound, and resume behavior.
- Storage/egress usage and retention-job operation within actual provider limits.
- Parent review delays can keep evidence longer because the retention clock does not begin until final review.
- Poor connectivity can cause late or failed submissions because server acceptance is authoritative; do not hide that by weakening the timing rule.

## 7. Work completed and verification evidence

- The requirements interview reached an explicit final MVP confirmation.
- This handoff consolidates the approved contract, replaces superseded proposals, and identifies the next workflow.
- Product formulas and the listed arithmetic examples have been checked for internal consistency during handoff preparation.
- Independent continuation review checked the high-risk execution, review, retention, redo, and streak boundaries.
- There are **no application builds, automated test results, camera experiments, deployed endpoints, commits, or PRs to report**.
- Acceptance anchors above are future verification work. They must not be reported as passing tests.

## 8. Next actions

1. Read this handoff completely and load the **to-spec** skill, including its specification template.
2. Inspect actual project/repository guidance only if a repository or project files are supplied in the new session. Do not invent them or import guidance from unrelated projects.
3. Produce the English specification using the standard sections: **Problem Statement, Solution, numbered User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes**.
4. Use consistent domain terms such as household, child profile, task template/schedule, occurrence, attempt, evidence, reflection, final review, award, period baseline, badge, and streak. State contracts and invariants before choosing file-level implementation.
5. Include acceptance scenarios covering D01–D14 and A01–A20, with explicit roles, transitions, failure behavior, immutability, and retention.
6. Select practical behavior-testing seams. There is no existing test suite or prior-art seam. Plan pure calculation checks for scoring/progression and backend integration coverage for time, permissions, finalization, and retention; validate target-device interaction early. Identify these as planned choices.
7. Produce a dependency-aware implementation plan with the real-device feasibility slice early, followed by coherent end-to-end slices. Keep it at module/interface/behavior level rather than fragile file paths.
8. Return the specification package and summarize decisions, assumptions, and any real unresolved item to Long in Vietnamese. Do not ask him to reconfirm already accepted rules.
9. Do not create implementation tickets, write production code, provision paid services, publish externally, or deploy merely because this handoff mentions later workflows. A tracker target and the applicable authorization must exist before external publication.

Recommended next-session outputs, all in English:

- **HouseWorks MVP Specification**
- **Implementation Plan**
- **Acceptance Scenarios**
- **Implementation Agent Prompt**

The first three can be clearly separated documents or sections with references, avoiding contradictory duplicate requirements. The fourth is a future implementation handoff, not authorization to start implementation in the specification session.

## 9. Key references

### Authority

The source of product intent is Long's HouseWorks interview and explicit final MVP confirmation. This is a self-contained continuation record because no formal specification, ADR, issue, or repository existed at handoff time.

If a future message from Long changes a rule, document the change explicitly rather than silently preserving an obsolete rule. If repository evidence conflicts with this handoff, surface the conflict.

### Official technical references

These URLs support subsequent feasibility and platform checks; they are not evidence that this application has been validated:

- Cloudflare Workers Static Assets billing and limitations: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Supabase pricing and plan limits: https://supabase.com/pricing
- Supabase private/public storage bucket fundamentals: https://supabase.com/docs/guides/storage/buckets/fundamentals
- Browser timeout behavior and background throttling: https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout
- Web Audio interaction and playback practices: https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices

Recheck time-sensitive limits when needed; do not reopen settled platform choices simply to compare alternatives.

## 10. Suggested skills

- **to-spec** — required next step: formalize this approved design without repeating discovery.
- **research** — only for concrete technical facts or feasibility questions that require current primary sources.
- **to-tickets** — subsequent optional workflow after the specification is ready and the owner requests decomposition; not part of this handoff request.

## 11. Copy-paste prompt for the new session

Attach this Markdown file and send:

> @to-spec
>
> Use the attached **HouseWorks-MVP-To-Spec-Handoff-2026-11-30.md** as the continuation contract for the confirmed HouseWorks MVP. Read it fully before producing the specification.
>
> Discuss progress, decisions, and questions with me, Long Dang, in Vietnamese. Write all persistent project documents in English.
>
> The MVP design is confirmed. Do not restart the requirements interview or ask me to approve decisions already settled in the handoff. Preserve the exact scoring caps, immutable parental review, server-accepted completion timestamps, continuous timer, one-redo rules, photo retention, period normalization, badge thresholds, and strict COMMON-task streak.
>
> Follow the to-spec template and deliver:
>
> 1. HouseWorks MVP Specification.
> 2. A dependency-aware Implementation Plan.
> 3. Acceptance Scenarios covering the handoff's decision IDs and edge cases.
> 4. An Implementation Agent Prompt for a later implementation session.
>
> Distinguish confirmed requirements from setup data, engineering defaults, and unverified feasibility. Inspect repository guidance only if a real repository is provided; none was established at handoff time. Ask only focused questions about genuine contradictions or material missing decisions.
>
> Include an early real iPhone/iPad validation slice for camera, evidence uploads, timer restoration, foreground audio, and interrupted uploads. Do not present planned checks as completed tests.
>
> This session is for the specification package. Do not implement, provision paid services, publish to an unspecified tracker, or deploy.

