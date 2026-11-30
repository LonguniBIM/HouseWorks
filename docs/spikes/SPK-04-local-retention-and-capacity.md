# SPK-04 (Local) — Evidence Retention Races, Private Gateway & Free-Tier Capacity Model

- **Packet**: `hw-p1a-03` + `hw-p1a-04` hardening (Phase 1 — Track 1A, local baseline)
- **Status**: Local transactional state contracts, HTTP gateway tests, and capacity math `PASSED`; **Cloud Supabase Storage physical deletion, Cloudflare Cron Trigger scheduling, and real-device iOS/iPad upload tests (`F-05`, `SPK-03`, `SPK-04` cloud) remain `PLANNED / NOT RUN` for Track 1B / `S6`**.
- **Covered Invariants**: `SEC-001`, `SEC-002`, `ED-10`, `ED-11`, `ED-12`, `A11`, `A12`, `A20`, `F-05`, `R02`, `R04`, `AC-004`, `AC-005`, `AC-042`, `AC-046`, `AC-064`, `AC-066`, `AC-119`.

## 1. Guarded State-Transition & Concurrency Contracts Verified Locally

Implemented in `worker/src/retention/contracts.ts`, `worker/src/evidence/gateway.ts`, `supabase/migrations/20261130000001_initial_houseworks_schema.sql`, and verified in `worker/src/__tests__/spk04-retention-and-gateway.test.ts`:

1. **Mutual Exclusion Between `+24h` Orphan Sweep and `Start` / `Submit` (`ED-11`, `AC-066`)**:
   - `createUploadIntent` opens intents with `expiresAtMs = createdAtMs + 86_400_000` (`+24h`).
   - `commitIntent` requires `status === "OPEN"` and `nowMs < expiresAtMs` before atomically transitioning to `COMMITTED` and registering the `EvidenceObjectRecord`.
   - In SQL, `commit_evidence_intent` locks the `evidence_intents` row (`FOR UPDATE`) and only commits `WHERE status = 'OPEN' AND expires_at > p_now`, while `expire_orphan_intents` uses `FOR UPDATE SKIP LOCKED` on `status = 'OPEN' AND expires_at <= p_now`. In addition, `commitIntent` blocks committing once the target occurrence reaches `FINAL` (`OCCURRENCE_ALREADY_FINAL`), and `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` closes Postgres default `PUBLIC` RPC execution (`GRANT EXECUTE` conditionally restricted to `service_role`).
   - Once committed, committed photos never appear in orphan sweeps (`+24h`, `+48h`, `+720h` verified). Expired `ORPHAN_EXPIRED` intents deterministically fail late `commitIntent` calls with `INTENT_STATE_ORPHAN_EXPIRED`.
2. **Abandoned `Before`-Only Preservation Until Zero-Only Finalization (`A11`, `AC-046`)**:
   - A committed `BEFORE` evidence photo on a closed zero-only `PARENT_PENDING` occurrence survives `+48h` orphan sweeps with `photoDueAtMs = null`, while `WAITING_REFLECTION` enforces `REJECTED`-only finalization per Spec §6.
   - `finalizeOccurrence` rejects `NOT_COMPLETED` from `WAITING_REFLECTION` and rejects non-zero awards on `REJECTED`/`NOT_COMPLETED` (`409 INVALID_AWARD_FOR_OUTCOME`, `D06`); finalizing `NOT_COMPLETED` with `0n` sets `photoDueAtMs = finalDecisionAtMs + 259_200_000` (`+72h`).
3. **Concurrent `Finalize` Idempotency & Immutable Award Finality (`ED-10`, `A12`, `AC-042`, `AC-119`)**:
   - Stale `expectedVersion` returns `409 VERSION_CONFLICT`.
   - Same `idempotencyKey` + same payload hash returns `200 IDEMPOTENT_REPLAY` with the original canonical review.
   - Same `idempotencyKey` + altered payload fails with `409 IDEMPOTENCY_PAYLOAD_MISMATCH`.
   - Concurrent second parent with a fresh key on an already `FINAL` occurrence returns `200 ALREADY_FINALIZED` with the winning parent's canonical `FinalReviewRecord` without mutating points or duplicating `retention_jobs`.
4. **Private Evidence Read Gateway & Instant `+72h` Cut-off (`SEC-001`, `SEC-002`, `ED-12`, `A20`)**:
   - Both SQL schema and `createUploadIntent` restrict `mimeType` to `image/jpeg | image/png | image/webp | image/heic`, and `handleEvidenceRead` rejects unexpected MIME types with `415 UNSUPPORTED_MEDIA_TYPE`.
   - `GET /api/evidence/:id` (`handleEvidenceRead`) returns:
     - `401` when unauthenticated, expired, revoked, or using a stale pre-downgrade parent session (`session_version` mismatch);
     - `403` for cross-household reads (`AC-005`) or cross-child reads within the same household (`AC-004`);
     - `200` with `Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: sandbox` before `photoDueAtMs` (resolving against `obj.photoDueAtMs ?? occ?.finalReview?.photoDueAtMs`);
     - `410` immediately at `nowMs >= final_decision_at + 72h` even while `purgedAtMs === null` (before async Storage deletion completes).
   - Redacted `AuditLogger` events contain only `{ timestampMs, route, objectId, actorRole, status, outcome }` with zero cookies, tokens, PINs, or `storagePath` strings.

## 2. Free-Tier Storage & Egress Capacity Model (`F-05`, `R02`, `R04`)

Using the MVP retention policy (client-compressed photos before upload, short-lived evidence reads via private gateway, `72h` retention after final parental decision, `+24h` orphan intent cleanup):

- Let:
  - $N_t$ = active daily tasks per child across all children in the household (`N_t` tasks/day),
  - $P$ = average evidence photos per task attempt (typically $2$ for Before + After, up to $3$ when a single Redo occurs),
  - $S_{\text{img}}$ = compressed WebP/JPEG payload size per photo in MB (target $\le 0.35\text{–}0.50\text{ MB}$ post-compression in `S1`/`SPK-02`),
  - $T_{\text{hold}}$ = effective retention window in days (review wait $W_{\text{days}}$ + $3\text{ days}$ post-finalization),
  - $R_{\text{view}}$ = total view fetches per photo across child preview + parent review + 72h post-final view window.
- **Steady-State Storage Footprint**:
  $$\text{Storage}_{\text{MB}} \approx N_t \times P \times S_{\text{img}} \times T_{\text{hold}}$$
  Example operating point for 1 household (2 children $\times$ 5 tasks/day = $10\text{ tasks/day}$, $P = 2.2\text{ photos/task}$, $S_{\text{img}} = 0.40\text{ MB}$, $T_{\text{hold}} = 4\text{ days}$):
  $$\text{Storage}_{\text{MB}} \approx 10 \times 2.2 \times 0.40 \times 4 = 35.2\text{ MB} \ll 1000\text{ MB (1 GB Supabase Free Storage)}$$
- **Monthly Egress Estimate**:
  $$\text{Egress}_{\text{MB/month}} \approx 30 \times N_t \times P \times S_{\text{img}} \times R_{\text{view}}$$
  At the same operating point with $R_{\text{view}} = 3$ uncached fetches/photo (within Worker/Supabase gateway limits):
  $$\text{Egress}_{\text{MB/month}} \approx 30 \times 10 \times 2.2 \times 0.40 \times 3 = 792\text{ MB/month} < 5000\text{ MB (5 GB Supabase Free Cached/Direct Egress)}$$
- **Risk Note (`R02`, `F-05`)**: Egress scales linearly with `S_img * R_view`; Track 1B `SPK-02` image compression sizing (`S_img <= 0.4 MB` on iPhone HEIC -> JPEG/WebP) and restrained gallery re-fetching are mandatory before declaring `F-05` validated in production-like traffic.
