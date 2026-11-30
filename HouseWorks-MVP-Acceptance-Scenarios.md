# HouseWorks MVP Acceptance Scenarios

**Owner:** Long Dang  
**Package date:** 2026-11-30  
**Status:** Specification artifact; **all scenarios are PLANNED / NOT RUN**.  
**Companion specification:** [HouseWorks MVP Specification](HouseWorks-MVP-Specification.md)  
**Authority:** The complete HouseWorks MVP continuation handoff dated 2026-11-30, decisions D01–D14 and acceptance anchors A01–A20.

## 1. Purpose and execution contract

These scenarios define externally observable acceptance of the confirmed MVP. They do not report implementation, prototype, automated-test, device-test, deployment, or operational results. No HouseWorks repository or prior test suite existed when the handoff was written.

The specification is the canonical source for domain terms and explicitly labeled engineering defaults. The handoff remains authoritative for confirmed product behavior. A fixture, example date, fabricated test identity, or test timezone is test data only; none establishes the family's real participation date, household timezone, child identity, workload, or parent account.

Use each occurrence's frozen conditions, original period baseline, authoritative server timestamps, and immutable final decision when calculating expected results. Inspect persisted results through a permitted service/read boundary, not only through optimistic UI labels. A UI success message cannot substitute for an accepted server transition.

### Planned acceptance seams

| Seam | Purpose | Evidence required when eventually run |
| --- | --- | --- |
| **CALC** | Exact scoring, progression, period arithmetic, badge counts, streak projection, and coverage calculation from explicit fixtures | Inputs, independent expected values, actual values, and result; no dependency on private UI/component structure |
| **API** | Authenticated service behavior with real transactional persistence and private evidence storage | Actors, household/child scope, requests and accepted timestamps, visible results, rejected actions, and persisted invariants |
| **DEVICE** | Child and parent workflows using the actual target iPhone and iPad against the same service boundary | Device/OS/browser or installed-PWA mode, reproducible steps, observed result, and relevant accepted server timestamps |

CALC and API are the preferred repeatable behavior seams. DEVICE is required where platform interaction or child usability cannot be established from server tests. The early device slice is a feasibility gate, not a substitute for complete behavioral acceptance.

### Shared fixture conventions

- Two parents belong to one test household; two independently assigned child profiles represent the six-year-old and ten-year-old use cases. Use a second synthetic household only for authorization checks.
- Use a declared fixture timezone. Run local-midnight and calendar-boundary checks in a timezone different from the execution host's timezone to detect accidental host-midnight behavior.
- Unless a row says otherwise, a completed result is fully completed, its required evidence is stored, reflection is complete, the acting principal is authorized, and the final decision has not yet been made.
- **B** means base task points multiplied by the occurrence's category multiplier. **E** is 0.5, 1.0, or 1.5 for negative, neutral, or positive parent participation assessment.
- A listed time such as 23:58 is household local time on a synthetic execution day. The server timestamp controls acceptance.
- Every outcome below must be observed. Do not mark a scenario passed merely because the implementation appears to contain corresponding code.

## 2. Access, roles, and independent assignment

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-001** | D01 | Parent, child / API + DEVICE | A parent has authorized a household device and created a child profile with an avatar and four-digit PIN | The child selects the profile and enters the correct PIN | The child enters their permitted HouseWorks area without an email account; the profile identifies the child and household correctly |
| **AC-002** | D01 | Child / API | A device is not authorized for the household, or the supplied child PIN is wrong | Child entry is attempted, including a direct service call | Access is denied without exposing parent data, another household, or evidence; possessing a profile ID alone does not grant access |
| **AC-003** | D01 | Parent, child / API + DEVICE | A parent has used a shared device | The parent switches to the child profile, then the child navigates back or directly requests a parent operation | Parent permissions are unavailable in child mode; parent-area access requires separate parent authentication |
| **AC-004** | D01, D08 | Child / API | A valid child session belongs to child A | It requests child B's occurrence, review controls, or evidence | The request cannot bypass the child/role boundary; the result follows the specification's explicit permission matrix |
| **AC-005** | D01, D08 | Outsider / API | A valid session belongs to a different synthetic household, or there is no session | It requests task metadata, reviews, stored photos, or an evidence object by guessed/copied identifiers | Household-private resources remain inaccessible; knowing an identifier or storage path does not grant access |
| **AC-006** | D01 | Parent / API + DEVICE | The parent assigns the same task to two children in a bulk operation | Child A starts, submits, receives a redo, or is reviewed | Child B's schedule/occurrence, timer, evidence, review, and award remain independent; each occurrence has exactly one assignee |
| **AC-007** | D01, D14 | Child / DEVICE | An unassigned task exists in a fixture | The child looks for work to claim | The MVP does not offer a self-claim workflow or let the child assign the occurrence to themselves |
| **AC-008** | D01, D13 | Parent / API + DEVICE | A child has an accepted active attempt | The parent authenticates to the parent area on that shared device and later returns it to the child | Parent access remains separately authenticated; returning to the child restores the same attempt rather than starting a new countdown |

## 3. Task configuration, recurrence, and snapshots

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-009** | D02 | Parent / API + DEVICE | The parent creates a task schedule | They configure its name, description, category, assignee, execution date, duration, deadline, optional earliest start, recurrence validity, reward, and evidence toggle | Each field is retained and governs the generated occurrence; the child sees the work and expected result |
| **AC-010** | D02, D06, D09 | Parent / CALC + API | A PERSONAL task and a COMMON task each have base points 10 | Default multipliers are applied; later the COMMON multiplier is changed for eligible future work | Default standard rewards are 10 and 20, respectively; the changed multiplier affects only the eligible snapshot scope; the sample 20-point COMMON chore is not doubled again |
| **AC-011** | D02 | Child / API + DEVICE | An occurrence is on its execution day with an earliest start later than now | The child views it and attempts to start early; time later reaches availability | The occurrence is shown as upcoming and early start is rejected; it becomes startable at the specified boundary without changing its duration or deadline |
| **AC-012** | D02 | Child / API | An occurrence has no earliest-start restriction | Start is attempted before and during its household-local execution day | It is unavailable before the execution day and available from that day's start; host UTC midnight does not determine availability |
| **AC-013** | D02 | Parent / API + CALC | One daily schedule and one weekly schedule with selected weekdays have explicit start/end dates | Occurrences are generated repeatedly, including dates at each validity edge | Only eligible local dates are generated, one occurrence per schedule/child/date; retries do not duplicate work and dates outside validity do not create work |
| **AC-014** | D02 | Parent / API + DEVICE | A daily recurring task is being configured; separate morning/evening routines are needed | The parent sets deadlines and saves the routines | Daily deadlines stay within their execution days; morning and evening remain separate schedules and occurrences |
| **AC-015** | D02 | Child / API + DEVICE | An occurrence's deadline has passed but its execution day remains open | The child starts and submits work successfully | Work remains actionable; the late condition is preserved for review and scoring rather than treating the missed deadline as immediate closure |
| **AC-016** | D02 | Parent / API | A recurrence has unstarted occurrences before and after a selected date | The parent selects “this occurrence only” and later tests “from the selected date onward” in a fresh fixture | The first edit changes only that eligible occurrence; the second affects eligible future scope from the selected date; neither silently rewrites earlier occurrences |
| **AC-017** | D02, D06, D07; ED-08 | Parent, child / API | Occurrences are started/submitted/reviewed; a separate unstarted fixture can race Start against an edit or excuse | The parent changes duration, deadline, points, multiplier, evidence policy, text, or recurrence while Start may compete | Protected occurrences retain original conditions; the race accepts one coherent version or rejects the stale command, never old duration with new points; a concurrent group excuse cannot cancel an accepted start; redo keeps original duration/policy |
| **AC-018** | D02, D12, D13 | Parent / API + DEVICE | A child has unstarted assigned occurrences | The parent excuses one or a selected day's group with a reason | Only eligible unstarted occurrences are excused; each earns zero points and is excluded from the specified completion-rate denominator; excusing does not fabricate completion or streak credit |
| **AC-019** | D02, D03 | Parent / API + DEVICE | An occurrence has an accepted active countdown | The parent attempts to excuse it through UI or service | Excusing cannot pause, cancel, reset, or erase the active attempt; original start and elapsed time remain authoritative |

## 4. Execution, evidence acceptance, and day closure

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-020** | D03, A01 | Child / API + DEVICE | Required Before-After Images is on | A required Before upload fails, is interrupted, or remains uncommitted | No start is accepted and no authoritative countdown begins; the child sees actionable failure/retry status |
| **AC-021** | D03 | Child / API + DEVICE | Required photos are on | The child supplies zero, one, five, or six Before/After images in separate fixtures | Each required phase accepts one to five successfully stored images; zero or more than five cannot satisfy the phase; a partially successful selected submission is not represented as fully accepted |
| **AC-022** | D03; ED-08, ED-10 | Child / API | Required Before photos are stored for eligible work; separate fixtures retry one Start and race Starts for two occurrences assigned to the same child | The server accepts commands under the active-attempt guard | One authoritative start timestamp is created per accepted attempt; identical retry returns it; at most one attempt is active for that child, and the rejected competing occurrence has no fabricated start |
| **AC-023** | D03, A02 | Child, parent / API + DEVICE | A task is active | The child switches apps, locks the screen, closes/reopens the PWA, loses foreground execution, or hands the device to a parent | Elapsed time continues from the original server-accepted start; return restores the same task, deadline, and remaining/overdue status rather than browser tick counts |
| **AC-024** | D03, D13 | Child / DEVICE | A child has an active task | They use the focused execution screen and try other HouseWorks features | The screen provides task description, timing, and execution/submission controls; unrelated HouseWorks features are unavailable during child execution; the product makes no OS-level lock promise |
| **AC-025** | D03, A03 | Child / API + CALC + DEVICE | Start is 17:45, duration is 30 minutes, and deadline is 18:00 | Completion is accepted at 18:05 while nominal duration remains | The result is late because both duration and deadline are required for timely credit; the UI had shown 18:00 as the effective on-time boundary |
| **AC-026** | D03 | Child / API + CALC | The allotted duration expires before day closure | The child continues and submits after zero | The occurrence remains submittable until execution-day closure; duration lateness is recorded, and the timer is neither reset nor treated as completed at zero |
| **AC-027** | D03 | Child / API + DEVICE | Required After photos are not all stored | The child taps Submit, captures an image, initiates an upload, or receives partial upload progress | The attempt remains active; none of these events alone stops execution or establishes accepted completion |
| **AC-028** | D03 | Child / API | All required After evidence is stored while the execution day is open | The server accepts completion and the response is subsequently lost/retried | Exactly one completion timestamp and submission are retained; the countdown stops at acceptance, not at retry, reflection, or parent review |
| **AC-029** | D03, A04 | Child / API + DEVICE | Completion is accepted at 23:58 but reflection is unfinished | Day closure occurs and the child completes reflection at 00:05 | The submission remains accepted at 23:58; feedback-required state remains available; it is not classified as never submitted, made late by reflection, or credited to a second streak day |
| **AC-030** | D02, D03, A05 | Child / API + DEVICE | Required After upload is incomplete at the applicable day-close boundary | The upload or completion request finishes after closure | No accepted completion is invented; the occurrence closes not completed, does not remain actionable next morning, and cannot be rescued by initiation time, backdating, or automatic reopening |
| **AC-031** | D02, D05 | Child, parent / API | An occurrence has no accepted completion by execution-day close | Closure is evaluated more than once or a delayed job runs | The occurrence is closed consistently and idempotently; previously accepted submissions remain intact; system closure is distinct from an immutable final parental review |
| **AC-032** | D03, D07, A19 | Child / API + DEVICE | Required Before-After Images is off | The child starts/completes the original attempt, then performs a permitted redo | Server-accepted Start and Complete actions govern execution; neither original execution nor redo silently introduces mandatory photos |
| **AC-033** | D03, D04, D06, A08 | Child, parent / API + DEVICE | Work is unfinished and its execution day remains open | The child submits an UNFINISHED claim with required current evidence and mandatory reflection | Accepted submission stops the countdown; its reason remains mandatory and incomplete acceptance is capped. An UNFINISHED claim cannot receive APPROVED_FULL unless a genuinely full redo is subsequently accepted and becomes the review basis |

## 5. Reflection, parental review, and finality

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-034** | D04, D06 | Child, parent / API + CALC + DEVICE | Identical eligible results differ only in the child's selected emotion | The child selects each of five emotion choices and the parent applies the same participation assessment | The child emotion is retained as separate feedback and never changes the score |
| **AC-035** | D04 | Child / API + DEVICE | A fully completed result was accepted on time | The child selects an emotion and leaves free text empty | Reflection can be completed without optional free text; no fabricated explanation is required |
| **AC-036** | D04 | Child / API + DEVICE | A result is late or incomplete | The child selects a predefined reason, then tests “Other” with/without a short explanation | An allowed predefined reason can satisfy the mandatory reason; Other requires explanation; an incomplete required reason blocks ordinary awardable review |
| **AC-037** | D04, D05; ED-16 | Parent / API + DEVICE | A result is ready for review | The parent sees the default and selects negative, neutral, or positive participation | Neutral is the default; the assessment is separate from child emotion and addresses participation/cooperation/initiative/effort; negative assessment requires a child-understandable explanation before final confirmation |
| **AC-038** | D03, D04, D05; ED-09 | Parent / API | Original submission is accepted but mandatory reflection is absent, with no running attempt or redo pending | A parent tries an awardable final review, requests redo, or explicitly rejects for zero | Awardable review and redo are denied until original reflection is complete and handling reaches PARENT_PENDING; original late/incomplete reasons cannot be bypassed. Rejection for zero may finalize from WAITING_REFLECTION without fabricating feedback |
| **AC-039** | D05, D13 | Parent with child / API + DEVICE | Several submitted occurrences belong to one child/day | The parent opens review and confirms one occurrence | Original/redo evidence, timing, emotion, reasons, feedback, proposed outcome, and complete score calculation are available; without an accepted or outstanding redo the original accepted result is the review basis. Only that occurrence is finalized, not the whole day atomically |
| **AC-040** | D05, D06; ED-09, ED-10 | Parent / API + DEVICE | An unresolved occurrence is PARENT_PENDING, WAITING_REFLECTION, REDO_PENDING, RUNNING, or a closed zero-only case in separate fixtures | The parent previews or attempts a final outcome | Preview awards nothing. Regular awards require PARENT_PENDING; zero rejection may use WAITING_REFLECTION when no attempt runs and no redo is pending; closed zero handling is allowed. Every finalization is denied while an attempt is RUNNING or handling is REDO_PENDING |
| **AC-041** | D05, A12 | Parent / API + DEVICE | A final parental decision and award exist | The parent attempts to edit outcome, participation assessment, or awarded amount | Every edit path is rejected; the original decision, explanation, calculation, and award remain immutable |
| **AC-042** | D05, D06, D09, D11, A12; ED-09, ED-10 | Two parents, child / API | Two parents hold one unresolved occurrence; a separate fixture retains a stale finalization preview while redo is requested/started | Conflicting finalizations and retries run; stale finalization races the accepted redo path | One final decision/award wins without duplicate facts. If redo request/start wins, stale finalization is denied while pending/running; if finalization wins first, redo cannot start. No accepted active attempt is terminated by a stale finalization |
| **AC-043** | D05, A06 | Parent / API + CALC | A timely submission was accepted yesterday and review is delayed | The parent finalizes it today or in a later period | Review delay alone never creates lateness; original accepted work date, original occurrence period baseline, and applicable completion/badge attribution are preserved |
| **AC-044** | D05, D13; ED-09 | Parent / API + DEVICE | Awardable review becomes actionable when required reflection is complete; expired never-submitted evidence enters its zero-point review queue at closure | The queue is viewed just before, at, and more than 24 hours after that parent-pending timestamp | The oldest work comes first; the over-24-hour flag appears only when the interval is greater than 24 hours; feedback-required work remains distinct from parent-actionable work |
| **AC-045** | D05, D07; ED-09 | Parent, child / API + DEVICE | A submitted occurrence is in the parent-pending queue | The parent requests redo; later the child resubmits and completes required reflection | The redo request removes it from parent-pending work and shows awaiting redo; valid resubmission and reflection create a fresh parent-actionable interval, without carrying the old pending age forward |
| **AC-046** | D05, D08, A11 | Parent / API + DEVICE | Only committed Before evidence exists when execution closes | The parent sees and finalizes the abandoned attempt | The occurrence remains visible for parental handling; final outcome is not completed with zero points; Before photos alone never earn half points; the final decision starts photo retention |

## 6. Exact scoring

The following matrix is normative. Run each cell as an independent expected-value fixture, then exercise representative fixtures through final review at API and DEVICE seams. **All matrix cells are PLANNED / NOT RUN.**

| ID | Source | Outcome at B = 20 | E = 0.5, negative | E = 1.0, neutral | E = 1.5, positive | Seam |
| --- | --- | --- | ---: | ---: | ---: | --- |
| **AC-047a** | D06 | Full, on time, first-attempt approval | 10 | 20 | 30 | CALC + API |
| **AC-047b** | D06 | Approved late completion | 5 | 10 | 10 | CALC + API |
| **AC-047c** | D06, D07 | Approved full completion after redo | 5 | 10 | 10 | CALC + API |
| **AC-047d** | D06, A08 | Incomplete work accepted for its circumstances | 5 | 10 | 10 | CALC + API |
| **AC-047e** | D06 | Rejected / final not completed | 0 | 0 | 0 | CALC + API |

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-048** | D06, A07 | Parent / CALC + API | B = 20; work is late and redone; participation is positive | Final full completion is approved | Award is **10**, not 15 or 5; multiple restrictions apply the half factor once and retain the 50%-of-B cap |
| **AC-049** | D06 | Parent / CALC + API | B = 20; both allotted duration and deadline were exceeded | The result is approved with neutral or positive participation | Award is 10 for either assessment; two reasons for lateness do not cause repeated halving |
| **AC-050** | D06; ED-18 | Parent / CALC + API | A first attempt was actually completed, with accepted evidence, but technical problems caused recorded lateness | The parent documents the permitted technical exception before final review | The lateness penalty may be removed for score calculation; recorded start/submission timestamps and raw on-time metric stay unchanged, no on-time first-attempt badge credit is invented, and the exception reason is retained |
| **AC-051** | D06, D07 | Parent / CALC + API | A late result also has redo or accepted-incomplete restrictions | A valid technical exception removes lateness | The other restriction still enforces min(0.5 × B × E, 0.5 × B); the exception grants neither a second redo nor reopening/backdating of closed work |
| **AC-052** | D06; ED-03 | Parent, child / CALC + API + DEVICE | Base 1.01 × multiplier 1.01 gives B = 1.0201; base 0.01 × 1.01 gives B = 0.0101; a zero-base task belongs to a positive original-period budget | Restricted negative awards, zero-base execution, and invalid inputs are evaluated | Exact awards are **0.255025**, **0.002525**, and **0**, respectively. Base must be finite and ≥0; multiplier finite and >0; reject negative/nonfinite values and more than two fractional digits. Zero base is allowed with a positive original-period budget; no intermediate rounding or display-U rounding changes eligibility |

## 7. One-redo behavior

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-053** | D05, D07; ED-09 | Parent, child / API + DEVICE | The original accepted submission has completed all mandatory reflection and is PARENT_PENDING with its first redo available | The parent requests redo, waits, and the child later selects Start redo | The accepted request enters REDO_PENDING, consumes the allowance, and does not start the countdown; accepted Start redo does. Duration equals the original duration and never pauses; original required feedback remains retained |
| **AC-054** | D07; ED-09, ED-19 | Parent, child / API | One redo has already been requested, whether subsequently started or successful | A second redo is requested, including concurrent/retried requests | The allowance was consumed at the first accepted request; at most one redo exists for the original occurrence; retries cannot create a second attempt and finalization cannot reopen it |
| **AC-055** | D03, D07 | Child / API + DEVICE | Original photos are enabled and a redo has started | The child supplies redo evidence | One to five new redo photos are required; original Before/After photos remain; the child is not required to submit a second full Before-plus-After pair |
| **AC-056** | D07, D12 | Parent / API + DEVICE | A result needs either actual correction or evidence-only supplementation | The parent uses Request redo | One action records the purpose needed for later date attribution; no separate “Request additional evidence” action or extra redo allowance is introduced |
| **AC-057** | D07, A09 | Parent / API + DEVICE | A daily or selected-weekday recurring occurrence belongs to yesterday | The parent requests redo today | Both daily and weekly recurring redo requests are rejected after the original execution day; permitted final review remains available |
| **AC-058** | D07, D12, A16 | Parent, child / API + DEVICE | An eligible one-off occurrence needs redo | The parent sets a later redo execution date and deadline, then the child executes it | The new window governs redo availability/closure; original timestamps, original period, original duration, evidence policy, and one final award relationship remain |
| **AC-059** | D07, A10 | Child / API + DEVICE | A recurring occurrence has original duration 30 minutes and Start redo is accepted at 23:55 | The child views the timer and attempts completion across midnight | The duration setting remains 30 minutes; the UI shows only the opportunity until day close; midnight is not extended by unused duration and late acceptance is rejected |
| **AC-060** | D07, D09, D11; ED-09, ED-19 | Parent / API + CALC | A redo submission is accepted and its required reflection completes; compare a FULL and an UNFINISHED redo claim | The parent reviews and achievement facts are projected | The latest accepted redo is the review basis; the parent cannot fall back to an older full result to override an UNFINISHED redo. A genuine full redo may earn capped full approval and applicable badges, once per original occurrence; an unfinished basis cannot be APPROVED_FULL |
| **AC-061** | D03, D07, D08; ED-09, ED-19 | Child, parent / API | A requested redo is never started or stays unsubmitted until its applicable day close | The redo expires and handling returns to parent action | Original accepted facts become the review basis only after the unsubmitted redo expires, with mandatory original reflection preserved and the redo cap applied. No fallback is available while redo is pending/running; no redo success/date/Persistence credit is fabricated and the allowance remains consumed |

## 8. Evidence privacy, retention, and cleanup

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-062** | D08 | Parent, child, outsider / API | Committed Before, After, and redo objects exist | Authorized and unauthorized actors request evidence through every offered read path | Only the owning household's appropriate roles can view it; storage is not public and direct object access cannot bypass authorization |
| **AC-063** | D05, D08 | Parent / API | Original/redo evidence exists but review remains unresolved for more than three days | Cleanup runs after upload, submission, redo request, or system closure | Committed evidence remains available; none of those events begins the final-decision retention clock |
| **AC-064** | D08, A20; ED-12 | Parent, operator / API | Final parental decision is accepted at time t | Time reaches t + 72 hours and the five-minute cleanup polling job processes due work | Access is denied from the due instant; normal-operation physical byte removal is targeted within 15 minutes, with retries and measured delays. Metadata, timestamps, feedback, decisions, awards, progression, badges, and streak history remain; scheduling does not add retention entitlement |
| **AC-065** | D08 | Operator / API | A due deletion partly succeeds or is retried after worker interruption | Cleanup resumes or processes the same occurrence again | Deletion is idempotent, missing objects do not corrupt history, remaining committed objects are retried, and success is not reported while retained bytes are still known to remain |
| **AC-066** | D08; ED-11 | Operator / API | Unattached upload intents and committed Before evidence exist with similar ages | An uncommitted intent reaches its 24-hour expiry while commit and cleanup may race | Commit/delete ordering is serialized; only genuinely uncommitted objects follow orphan cleanup; committed Before evidence is never deleted as an orphan regardless of age |
| **AC-067** | D08 | Parent, child / DEVICE + API | A parent chooses evidence for brushing teeth | The child captures front-teeth Before/After evidence | Personal-routine evidence is allowed under the ordinary privacy and one-to-five-photo rules; the application does not silently prohibit every personal-task photo |
| **AC-068** | D08 | Parent, child / DEVICE | The bedtime task is configured as “in bed and ready to sleep on time,” with photos off | The child becomes ready for bed and submits | Completion can be submitted before sleep, with no mandatory photograph or requirement to submit after falling asleep |

## 9. Progression, baselines, and periods

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-069** | D09, D10 | Child, parent / CALC + API | A child begins actual participation with no earned history | The profile is activated on its real supplied participation date | The child begins at Level 1, U = 0, lifetime awarded points 0; neither age nor document date fabricates earlier work, missed days, badges, or streak history |
| **AC-070** | D09 | Parent / CALC + API | Period k has fixed B_k = 80 and finally awarded P_k = 160; another period has B_j = 100 and P_j = 300 | Lifetime progress is calculated | U = 160/80 + 300/100 = **5** standard days; lifetime points = **460**; points are not a spendable currency |
| **AC-071** | D09, A17 | Parent / CALC + API | An occurrence belongs to a period with B_k = 80; the next period uses 100 | Its 40-point final award is confirmed in the later period | The occurrence contributes **40/80 = 0.5** to U, not 0.4; the original period baseline determines normalization |
| **AC-072** | D02, D09, A17 | Parent / CALC + API | A period baseline has been frozen from its actual planned schedule | The workload, recurrence, reward, or COMMON multiplier changes mid-period | Historical awards are not renormalized; the frozen period baseline remains; eligible future workload may alter progress speed until the next period baseline |
| **AC-073** | D09; ED-04 | Parent / CALC | A synthetic seven-date eligible window has five planned dates at 80 standard points and two at 0; total S = 400 and D = 7 | Its fixed baseline is calculated | B_k is exactly **400/7**, not 80; all eligible calendar dates count in D, actual valid recurrence/one-off plans determine S, and already-excused work is omitted at freeze without later renormalization |
| **AC-074** | D09, D10; ED-04 | Parent / CALC + API | A synthetic child starts participation on December 15, with ten standard planned points on every eligible date through December 31 | Initial baseline and history are created | The inclusive window has D = **17**, S = **170**, and B_k = **10**; no September 1–December 14 workload, points, or failed streak days are invented; the fixture does not establish a real child start date |
| **AC-075** | D09; ED-04, ED-05 | Parent, child / CALC + API | The new calendar period has S = 0/NO_BUDGET; an older one-off occurrence retains a valid positive original-period baseline and a permitted later redo date | New original execution and older-occurrence redo/review are attempted | New-period original work stays inactive until its positive plan is set. The guard checks each occurrence's ORIGINAL period, so the older redo/review remains allowed and uses its original baseline. No divide-by-zero, fabricated divisor, retroactive repair, or streak freeze is created |
| **AC-076** | D09 | Child / CALC + API | U takes values at the approved thresholds | Level is projected | Exact threshold results follow the table below; the highest reached threshold determines the level and progression continues beyond Level 10 |
| **AC-077** | D09 | Parent / CALC | A synthetic 120-day first period awards 80%, 100%, or 150% of its standard budget | Total U and achieved level are calculated | Results are **U = 96 / Level 9**, **U = 120 / Level 10**, and **U = 180 / Level 12**; 80% is not treated as a passing requirement |
| **AC-078** | D09 | Parent / CALC + DEVICE | The handoff's sample day is displayed or used as a test fixture | Totals and maximum positive participation awards are calculated | Age-6 sample: 6 tasks, B total **80**, maximum **120**; age-10 sample: 9 tasks, B total **140**, maximum **210**; 20-point COMMON items are already multiplied; no seven-day frequencies are inferred |
| **AC-079** | D09, D10 | Parent, child / CALC + API | History spans January, May, September, a leap year, and a birthday | Periods and lifetime totals are projected | September–December = 122 days; January–April = 120 or 121 in a leap year; May–August = 123; transitions are January/May/September; lifetime points, levels, badges, and streaks do not reset and birthdays give no free levels |

### AC-076 threshold fixtures — PLANNED / NOT RUN

| U at threshold | Expected level | U at threshold | Expected level |
| ---: | ---: | ---: | ---: |
| 0 | 1 | 42 | 6 |
| 7 | 2 | 56 | 7 |
| 14 | 3 | 70 | 8 |
| 21 | 4 | 84 | 9 |
| 28 | 5 | 98 | 10 |
| 128 | 11 | 398 | 20 |
| 1,298 | 50 | 2,798 | 100 |

For each nonzero threshold, include an exact value immediately below it in the chosen numerical representation and confirm the preceding level. For L ≥ 10, the required function is T(L) = 98 + 30 × (L − 10). Numerical display rounding must not cause an early or missed level.

## 10. Core badge tiers

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-080** | D11 | Child / CALC + API | Fully completed parent-approved occurrences accumulate | Counts cross 99, 100, 199, 200, 299, and 300 | Diligence tiers are none, ×1, ×1, ×2, ×2, ×3; tiers use cumulative multiples of 100 rather than a triangular series |
| **AC-081** | D11 | Child / CALC + API | Fully completed, approved, on-time first attempts accumulate | Counts cross 49, 50, 99, and 100; contrast late, redo, and accepted-incomplete fixtures | On-time tiers are none, ×1, ×1, ×2; late, redo, or incomplete acceptance does not satisfy the on-time first-attempt definition |
| **AC-082** | D11 | Child / CALC + API | Fully completed, approved COMMON occurrences accumulate | Counts cross 49, 50, 99, and 100 | Household helper tiers are none, ×1, ×1, ×2; PERSONAL occurrences do not increment this badge |
| **AC-083** | D11; ED-19 | Child / CALC + API | Fully completed, parent-approved occurrences with an accepted redo accumulate | Counts cross 4, 5, 9, and 10; contrast an evidence-only accepted redo and a requested-but-failed redo | Persistence in correction tiers are none, ×1, ×1, ×2; each occurrence counts once, accepted evidence-only redo can qualify, and merely requesting a failed/expired redo does not qualify |
| **AC-084** | D06, D11 | Child / CALC + API | Late completed work, rejected work, and incomplete work accepted for points are compared | Badge projections are generated | Approved late full completion can count toward Diligence and applicable COMMON completion; rejected and accepted-incomplete results do not count as fully completed even if the incomplete result earned positive points |
| **AC-085** | D10, D11 | Parent, child / CALC + DEVICE | A badge tier is earned across a period boundary | The child views the badge and the next award is calculated | Tiers continue cumulatively, ×N labels achievement tier rather than a reward multiplier, and only the four agreed core badges are presented |

## 11. Strict COMMON-task streaks

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-086** | D12 | Child / CALC + API | Consecutive household-local days each contain at least one fully completed parent-approved COMMON occurrence | The streak is calculated | Each day contributes exactly one qualifying streak day; the chain follows actual local calendar adjacency |
| **AC-087** | D11, D12, A13 | Child / CALC + API | Three COMMON occurrences on one date receive full-completion approval | History is projected | The date contributes **one streak day** while each distinct qualifying occurrence contributes to applicable completion badge counts |
| **AC-088** | D06, D12 | Child / CALC + API | Qualifying COMMON full completion is late, redone, or receives negative participation | A parent approves it | Each case can still qualify for a streak day; reward restriction or negative assessment does not erase otherwise qualifying completion |
| **AC-089** | D12, A08 | Child / CALC + API | A date has only PERSONAL completions, accepted-incomplete COMMON work, or rejected work | Day end and final reviews are resolved | No qualifying COMMON full completion exists, so that date cannot count toward the streak |
| **AC-090** | D12, A14; ED-13 | Child, parent / CALC + API + DEVICE | A past day has a plausible accepted COMMON candidate awaiting reflection/review or permitted redo resolution | The dashboard is viewed before and after final resolution | The unresolved day is visibly provisional, not failed or confirmed; confirmed best uses confirmed adjacency and pending bridges are labeled separately. A child-claimed incomplete candidate is not confirmed completion, and final accepted-incomplete work never qualifies regardless of points |
| **AC-091** | D12 | Child / CALC + DEVICE | Yesterday concludes a qualifying chain and today has no completed COMMON task yet | The dashboard is viewed while today is still open | Today's remaining opportunity is shown and the prior chain is not prematurely declared broken merely because today is unfinished |
| **AC-092** | D12, A15; ED-05, ED-13 | Child / CALC + API + DEVICE | A date has no COMMON task assigned, every COMMON task excused, or an inactive NO_BUDGET period | The local day ends without an actual qualifying completion or unresolved plausible candidate | The day breaks the strict streak; inactivity, missing schedules, and excuses create no freeze or free completion. A valid older-period redo can still supply a qualifying day under its actual attribution rules |
| **AC-093** | D05, D12, A06 | Parent, child / CALC + API | A COMMON submission was accepted yesterday and approved today | The qualifying day is assigned | Credit belongs to the accepted work-completion day, not the review day; no duplicate day is created |
| **AC-094** | D07, D09, D12, A16, A17; ED-04 | Parent, child / CALC + API | A one-off COMMON occurrence has task standard B = 80 and belongs to December 31 with original B_k = 80; its WORK_CORRECTION redo is accepted January 1 when the new period baseline is 100 | Full approval with neutral participation on January 2 yields an exact final award of 40 | Streak day is **January 1 only**; dashboard occurrence cohort and progression period remain **December 31/original period**, giving U contribution **40/80 = 0.5**, not 0.4; January 2 review creates no day credit |
| **AC-095** | D07, D09, D12, A16, A17; ED-04 | Parent, child / CALC + API | The same December 31 occurrence has task standard B = 80, accepted original completion, EVIDENCE_ONLY redo on January 1, original baseline 80, and later-period baseline 100 | On January 2 the parent confirms original work completion and final full approval with neutral participation and award 40 | Streak day is **December 31 only**; original period contribution stays **0.5**; neither January 1 evidence nor January 2 review earns another day. An unaccepted original upload cannot supply the original work date |
| **AC-096** | D12, A14 | Parent, child / CALC + API | A provisional date connects two confirmed chains | The pending occurrence is rejected; a second fixture has another qualifying occurrence that day | Without another qualifier, affected current/best chains are recomputed around the failed date; with another qualifier, the day remains qualifying; no stale confirmed longest chain survives incorrect attribution |

## 12. Advisory schedule-coverage reminder

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-097** | D12 | Parent / CALC + DEVICE | A child has several COMMON schedules whose selected weekdays together cover all seven weekdays | The parent views coverage | Combined coverage is recognized for that child; no individual schedule must cover every day and PERSONAL tasks cannot fill COMMON gaps |
| **AC-098** | D01, D12 | Parent / CALC + DEVICE | Child A has full COMMON coverage and child B lacks weekend opportunities | The household assignment screen is viewed | Coverage identifies the missing child and dates/weekdays separately rather than treating family-wide coverage as sufficient |
| **AC-099** | D12, A18; ED-15 | Parent / CALC + DEVICE | Weekend COMMON coverage expires, including a fixture where expiry falls beyond the next 28 actual dates | Coverage is evaluated by validity intervals and future gaps | The next 28 actual dates are displayed and the later expiry/gap is still identified beyond that window; recurrence validity is respected, no task is created automatically, and expired schedules do not count indefinitely |
| **AC-100** | D12 | Parent / CALC + DEVICE | A one-off COMMON task covers one Saturday while no recurring Saturday schedule exists | Coverage is displayed for that date and following weeks | The one date is recognized as an opportunity; the one-off is not misrepresented as future recurring Saturday coverage |
| **AC-101** | D02, D12 | Parent / API + DEVICE | An unstarted occurrence is the only COMMON opportunity on a date | The parent excuses it with a reason | A warning explains that the date may lack a qualifying opportunity, but the parent can proceed; no replacement assignment or streak protection is created |
| **AC-102** | D12 | Parent / DEVICE + API | Weekly COMMON coverage is incomplete | The parent saves the assignment | The advisory reminder encourages at least one COMMON chore and collective seven-day recurrence coverage; saving remains possible and the interface does not guarantee a streak |

## 13. Dashboard meaning and long-term history

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-103** | D02, D13 | Child / DEVICE | Today's tasks span upcoming, available, active, submitted, and redo states | The child opens the dashboard | The next actionable task and ordered timeline show description, duration, deadline, and potential points; active execution restores the focus screen rather than hiding the current task |
| **AC-104** | D05, D06, D13; ED-14 | Child, parent / API + DEVICE | Three original occurrences have accepted initial submissions: one pending review, one finally accepted incomplete, and one finally approved full completion; one also has a redo | Counts and awarded points are displayed | Submitted count is **3**, fully completed count is **1**; redo does not add another original occurrence; accepted-incomplete positive points do not imply full completion, and unfinalized preview points are not awarded |
| **AC-105** | D02, D13; ED-14 | Parent / CALC + API + DEVICE | Six assigned original occurrences include two excused, one fully approved, one accepted incomplete, and two unresolved; a separate cohort has four final full approvals, one actually on-time first attempt | Today, seven-day, custom-range, and child filters are applied by original execution-date cohort | Completion rate is **1/(6−2) = 25%**, with two unresolved visible; the separate on-time first-attempt rate is **1/4 = 25%**; final awards follow the original cohort regardless of review day, redo is not a second assignment, today is labeled in progress, and empty denominators show N/A |
| **AC-106** | D03, D04, D07, D13 | Parent / DEVICE | An original attempt and redo have different planned/actual times and child feedback | The review and timing dashboards are viewed | Planned windows/deadlines and actual accepted starts/submissions are distinguishable; redo remains linked to its occurrence; child emotion is separate from parent participation |
| **AC-107** | D09–D13 | Parent, child / DEVICE | Long-term points, levels, badges, streaks, and on-time metrics exist | The dashboard is inspected after period transition and photo deletion | Non-photo history and parent feedback remain; on-time rate is not labeled a measured self-motivation percentage, no guaranteed level at age eighteen is claimed, and no extra streak points are added |

## 14. Early real-iPhone/iPad feasibility gate

Run the following scenarios on **both actual target devices in both Safari and installed-PWA launch modes**: iPhone/Safari, iPhone/installed PWA, iPad/Safari, and iPad/installed PWA. Record the precise device model, iOS/iPadOS version, launch mode, network condition, and accepted server timestamps. Device availability and setup are future implementation-session prerequisites. A desktop browser simulation is not a pass for these scenarios. No native app or OS kiosk behavior is required.

| ID | Source | Actor / seam | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| **AC-108** | D03, D08, D14 | Child / DEVICE | The intended PWA is opened in target device modes with camera permission available or initially ungranted | The child captures Before, After, and redo images, including orientation changes | Capture and preview are usable; the stored images can be reviewed correctly; permission cancellation/denial produces recoverable instructions without pretending that required evidence exists |
| **AC-109** | D03, D14 | Child / DEVICE + API | A required-photo attempt uses one image and then five images per required phase in separate fixtures | Images are captured/selected and submitted on each device | All required images persist and are linked to the correct phase/occurrence before transition acceptance; progress/error states remain understandable and no six-image loophole bypasses the phase limit |
| **AC-110** | D03, D14, A01, A05 | Child / DEVICE + API | Network is interrupted before start and again during After upload | Connectivity returns before or after the applicable day closure | Before failure never starts the timer; After failure never stops it early; allowed retry preserves identifiers; post-closure completion is not backdated or rescued |
| **AC-111** | D03, D14, A02 | Child, parent / DEVICE + API | The server has accepted an active attempt | The app is backgrounded, screen locked, process closed, and parent area used in separate runs | Reopening the child profile restores the authoritative elapsed/overdue state and same attempt on both devices; no pause or fresh duration is granted |
| **AC-112** | D03, D14; ED-17 | Child / DEVICE | The child starts a task with a valid audio interaction | Elapsed time passes 50% and 75% of original duration in foreground; a separate run crosses both while backgrounded | Audible reminders are observed near both foreground thresholds; return from background does not replay a burst of missed reminders; no background/screen-off playback promise is added and actual device restrictions are recorded |
| **AC-113** | D01, D14 | Parent, child / DEVICE + API | The same target device is shared between a parent and child | Parent authentication, child mode, browser history, reload, and return-to-parent paths are exercised | Separate parent authorization remains effective in actual device/browser storage behavior; child mode does not inherit parent capabilities |
| **AC-114** | D03–D05, D13, D14 | Six-year-old use case / DEVICE | A task and reason vocabulary appropriate to the supplied family setup are available | The child follows capture, execution, completion, emotion, and mandatory-reason steps; the parent then reviews together | Tap targets, text, photo progress, timing, and predefined reasons support the intended workflow; Other has a short-explanation path; child/parent channels and finality are understandable |
| **AC-115** | D01, D08, D14; ED-06, ED-07 | Operator / API + DEVICE | A future non-production slice uses the proposed platform, session adapter, private evidence, and PIN verifier | Storage/retention and current quota checks are performed; PIN verification placement and actual gateway/backend runtime are benchmarked | Slow PIN hashing runs in a suitable trusted backend, with measured authentication and gateway budgets; it is not assumed to fit a thin Free Worker. Record actual capability, limits, and unresolved risks without claiming perpetual free operation or production deployment |

## 15. Engineering-default synchronization and additional boundary checks

These items originate in the handoff's engineering-details list, not in new product discovery. They must use the chosen, labeled defaults in the companion specification. Do not quietly substitute a library's default behavior.

| ID | Source | Required check | Expected contract |
| --- | --- | --- | --- |
| **AC-116** | D02, D03; ED-01, ED-02, ED-10 | Completion before/at/after min(start + duration, deadline), exact day close, and a request arriving before close but waiting across it | Strictly before the on-time boundary is timely; equality is late; acceptance at next local midnight is rejected. Time is resolved at serialized acceptance after stored evidence verification, not request arrival; delayed sweepers and retries cannot backdate acceptance |
| **AC-117** | D02, D09, D10; ED-01 | Offset changes, atypical local day lengths, ambiguous/nonexistent explicit wall times, and device travel | Use the configured IANA zone, UTC-millisecond instants, and local [day start, next midnight) windows; reject ambiguous/nonexistent input for explicit correction/offset choice; device travel and assumed-24-hour arithmetic never rewrite household dates or history |
| **AC-118** | D01, D08; ED-06, ED-07, ED-20 | PIN failures, device/profile cycling, session expiry/revocation, parent-token replay, cross-origin mutation, and cleared enrollment | Five failures in 15 minutes trigger the specified 15-minute lock; device-wide throttling resists profile cycling and survives restart. Checks fail closed; stale parent tokens lose privilege across tabs. Secure/HttpOnly/SameSite=Strict application cookies and origin/anti-CSRF checks prevent a foreign page from issuing a cookie-authorized parent mutation. Cleared enrollment requires parent reauthorization without duplicating child history |
| **AC-119** | D03, D05, D08; ED-08, ED-10, ED-11, ED-20 | Response loss/offline uncertainty, same-key/different-payload replay, stale preview, mismatched image ownership/stage/count/version, and silent failed-image removal | Reconcile by command identity; same payload returns its canonical result, changed payload/stale version fails. Verify the complete non-overwritable evidence manifest, or require an explicit revision within 1–5 images; never accept partial/offline work, duplicate facts, or client time |
| **AC-120** | D08; ED-06, ED-11, ED-12, ED-20 | Final+72h expiry, deletion failures, old evidence URLs, thumbnails/versions/backups, browser cache, and intent+24h expiry | Authenticated no-store reads deny expired/unauthorized access; the service worker persists only the public shell, not photos. Every committed variant is deleted through the byte-removal API with retries, not SQL metadata deletion alone; orphan cleanup cannot remove pending committed evidence |
| **AC-121** | D09; ED-03, ED-04 | Fractional B, awards, rational baselines such as 400/7, cumulative U, and threshold-adjacent values | Awards use exact decimal arithmetic, U uses exact rational arithmetic, and level thresholds use exact comparisons; U may display two decimals without changing stored/derived progress or awarding an early level |
| **AC-122** | D12, D13; ED-13, ED-14 | Three QUALIFIED dates, then one PROVISIONAL, then two QUALIFIED ending yesterday; today is OPEN or PROVISIONAL in separate fixtures | Confirmed best is **3** and latest confirmed suffix is **2**; label the pending bridge separately, never confirmed 6 or a final reset. Per-day precedence is QUALIFIED, then PROVISIONAL, then OPEN for today, otherwise NONQUALIFYING_CLOSED; zero metric denominators remain N/A |

## 16. Handoff traceability

### Confirmed decision coverage

| Handoff decision | Primary acceptance coverage |
| --- | --- |
| D01 — Roles/access/assignment | AC-001–AC-008, AC-098, AC-113, AC-118 |
| D02 — Tasks/scheduling/excuses/closure | AC-009–AC-019, AC-030–AC-031, AC-072, AC-101, AC-103, AC-105, AC-116–AC-117 |
| D03 — Evidence/timer/submission/reflection boundary | AC-020–AC-033, AC-038, AC-108–AC-112, AC-116, AC-119 |
| D04 — Child reflection/parent assessment | AC-034–AC-038, AC-106, AC-114 |
| D05 — Review/finality/reminders/abandonment | AC-039–AC-046, AC-042, AC-061, AC-119 |
| D06 — Exact points/technical exception | AC-010, AC-033–AC-034, AC-047a–AC-052, AC-088, AC-104, AC-121 |
| D07 — Redo | AC-032, AC-045, AC-053–AC-061, AC-094–AC-095 |
| D08 — Private evidence/retention/routines | AC-005, AC-046, AC-062–AC-068, AC-108, AC-115, AC-120 |
| D09 — Normalized progression/baseline/sample workload | AC-060, AC-069–AC-079, AC-107, AC-121 |
| D10 — September cycle/partial period/lifetime continuity | AC-069, AC-074, AC-079, AC-085, AC-107, AC-117 |
| D11 — Four cumulative badge tiers | AC-060, AC-080–AC-085, AC-087 |
| D12 — Strict streak/coverage reminder | AC-086–AC-102, AC-107, AC-122 |
| D13 — Child/parent dashboards/metric meaning | AC-024, AC-039, AC-044, AC-103–AC-107, AC-114, AC-122 |
| D14 — Proposed platform/device feasibility/scope | AC-007, AC-108–AC-115; scope guardrail below |

### Required acceptance-anchor coverage

| Handoff anchor | Scenario IDs | Required invariant |
| --- | --- | --- |
| A01 | AC-020, AC-110 | Failed Before upload creates no accepted start |
| A02 | AC-008, AC-023, AC-111 | Interruption/shared-device use never pauses the timer |
| A03 | AC-025 | Duration and deadline both govern timely credit |
| A04 | AC-029 | Accepted 23:58 completion survives 00:05 reflection |
| A05 | AC-030, AC-110 | Incomplete upload at closure is not accepted completion |
| A06 | AC-043, AC-093 | Review delay changes neither lateness nor work-date attribution |
| A07 | AC-048 | B = 20, late plus redo, positive gives 10 |
| A08 | AC-033, AC-047d, AC-084, AC-089 | Accepted incomplete work is capped and is not full-completion credit |
| A09 | AC-057 | Daily and weekly recurring redo cannot move past the original day |
| A10 | AC-059 | Near-midnight redo does not extend day closure |
| A11 | AC-046, AC-063–AC-064 | Before-only abandonment requires parental zero-point finality before retention starts |
| A12 | AC-041–AC-042, AC-119 | Concurrent/retried review yields one immutable decision and award |
| A13 | AC-087 | Three COMMON completions give one streak day and distinct occurrence counts |
| A14 | AC-090, AC-096, AC-122 | Pending days are provisional and rejection recomputes affected chains |
| A15 | AC-092 | No COMMON assignment/all excused does not freeze streak |
| A16 | AC-058, AC-094–AC-095 | Actual versus evidence-only redo credits exactly the correct one day |
| A17 | AC-071–AC-072 | Original frozen period baseline survives edit/review delays |
| A18 | AC-099 | Expiring recurrence exposes future coverage gaps |
| A19 | AC-032 | Photo-disabled original and redo remain photo-disabled |
| A20 | AC-064–AC-065, AC-107 | Photo bytes expire; non-photo long-term history remains |

## 17. Evidence and completion criteria for a later implementation session

For each executed scenario, record its ID, build/commit when one actually exists, fixture setup, actors, expected outcome, actual outcome, evidence location, and status (**PASS**, **FAIL**, **BLOCKED**, or **NOT RUN**). Record device information for DEVICE checks and official-document dates for provider-limit checks. Tests using fabricated household data must be identified as fixtures.

The early device gate needs successful observations for the required camera, multiple-image acceptance, countdown restoration, foreground audio, interrupted-upload, and shared-device authorization paths on both target devices. A failure is a concrete feasibility finding to resolve before dependent feature expansion; it does not authorize weakening accepted timing or evidence rules.

Full MVP acceptance requires coverage of D01–D14 and A01–A20, confirmed immutable finalization/award behavior, exact scoring/progression/badge/streak calculations, demonstrated private access, and observed retention/deletion retries. Runtime risks must not be labeled solved merely because the specification describes their intended solution.

**Scope guardrail:** This artifact does not authorize implementation or deployment in the specification session. Later implementation must not silently add child self-claim, sibling device-sharing, native/OS-lock features, guaranteed background audio, AI judgment, editable final reviews, extra redo rounds, rescue of closed occurrences, currency/shop/competition, extra badges or streak rewards, paid provisioning, external tracker publication, or production deployment. Four-month in-product reviews are not calendar/ChatGPT automation requests.
