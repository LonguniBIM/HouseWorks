import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchHealth, type WorkerHealthResponse } from "./health";
import { ForegroundChimePlayer } from "./s1/audio";
import { DraftMetadataStore } from "./s1/draftStore";
import {
  compressEvidenceImage,
  MAX_EVIDENCE_PHOTOS,
  validateTrayCount,
} from "./s1/imageCompress";
import {
  computeServerOffsetMs,
  evaluateTimerTick,
  formatRemainingDuration,
  type FiredCuesState,
} from "./s1/timer";

interface AuthMeResponse {
  ok: boolean;
  role?: "parent" | "child";
  householdId?: string;
  childProfileId?: string | null;
  deviceEnrollmentId?: string;
  sessionVersion?: number;
  error?: string;
}

interface UploadItemTelemetry {
  objectId: string;
  stage: "BEFORE" | "AFTER";
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  width: number | null;
  height: number | null;
  usedFallback: boolean;
  durationMs: number;
}

interface TelemetryEvent {
  atIso: string;
  action: string;
  status: number | string;
  detail: Record<string, unknown>;
}

export const S1_SYNTHETIC_CHILD_OPTIONS = [
  { id: "00000000-0000-4000-8000-000000000201", label: "Synthetic Child Six (...0201)" },
  { id: "00000000-0000-4000-8000-000000000202", label: "Synthetic Child Ten (...0202)" },
] as const;

function toRestoredUploads(ids: string[], stage: "BEFORE" | "AFTER"): UploadItemTelemetry[] {
  return ids.map((id) => ({
    objectId: id,
    stage,
    mimeType: "image/jpeg",
    originalBytes: 0,
    compressedBytes: 0,
    width: null,
    height: null,
    usedFallback: false,
    durationMs: 0,
  }));
}

const cardStyle: React.CSSProperties = {
  background: "#0f172a",
  border: "1px solid #334155",
  borderRadius: 12,
  padding: 14,
  marginBottom: 14,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  border: "1px solid #475569",
  background: "#1e293b",
  color: "#f8fafc",
  fontSize: 15,
  marginBottom: 8,
};

const buttonStyle: React.CSSProperties = {
  padding: "10px 14px",
  borderRadius: 8,
  border: "none",
  background: "#0284c7",
  color: "#ffffff",
  fontWeight: 600,
  fontSize: 14,
  cursor: "pointer",
  marginRight: 8,
  marginBottom: 8,
};

export function App() {
  const chimeRef = useRef<ForegroundChimePlayer | null>(null);
  const draftStoreRef = useRef<DraftMetadataStore | null>(null);
  if (!chimeRef.current) {
    chimeRef.current = new ForegroundChimePlayer();
  }
  if (!draftStoreRef.current) {
    draftStoreRef.current = new DraftMetadataStore();
  }

  const [health, setHealth] = useState<WorkerHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string>("");
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [isForeground, setIsForeground] = useState<boolean>(
    typeof document !== "undefined" ? document.visibilityState !== "hidden" : true,
  );

  // Auth & Session (csrfToken kept strictly in React state, never persisted)
  const [email, setEmail] = useState<string>("parent-dev@houseworks.test");
  const [password, setPassword] = useState<string>("");
  const [deviceEnrollmentId, setDeviceEnrollmentId] = useState<string>("s1-shared-ipad-01");
  const [selectedChildId, setSelectedChildId] = useState<string>(S1_SYNTHETIC_CHILD_OPTIONS[0].id);
  const [childPin, setChildPin] = useState<string>("");
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [sessionInfo, setSessionInfo] = useState<AuthMeResponse | null>(null);

  // Occurrence & Tray
  const [occurrenceId, setOccurrenceId] = useState<string>("s1-occ-default");
  const [durationSec, setDurationSec] = useState<number>(60);
  const [retentionOverrideSec, setRetentionOverrideSec] = useState<number>(60);
  const [occurrenceVersion, setOccurrenceVersion] = useState<number | null>(null);
  const [beforeUploads, setBeforeUploads] = useState<UploadItemTelemetry[]>([]);
  const [afterUploads, setAfterUploads] = useState<UploadItemTelemetry[]>([]);
  const [probeObjectId, setProbeObjectId] = useState<string>("");

  // Timer & Audio
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const serverOffsetRef = useRef<number>(0);
  const wasForegroundRef = useRef<boolean>(
    typeof document !== "undefined" ? document.visibilityState !== "hidden" : true,
  );
  const lastTimerSampleMsRef = useRef<number | null>(null);
  const [resumedFromBg, setResumedFromBg] = useState<boolean>(false);
  const [appMode, setAppMode] = useState<string>("unknown");
  const [serverStartedAtMs, setServerStartedAtMs] = useState<number | null>(null);
  const [deadlineAtMs, setDeadlineAtMs] = useState<number | null>(null);
  const [firedCues, setFiredCues] = useState<FiredCuesState>({
    cue50Handled: false,
    cue75Handled: false,
  });
  const [tickNowMs, setTickNowMs] = useState<number>(() => Date.now());
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);

  // Telemetry & Errors
  const [benchmarkSummary, setBenchmarkSummary] = useState<Record<string, unknown> | null>(null);
  const [probeSummary, setProbeSummary] = useState<Record<string, unknown> | null>(null);
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("Ready.");
  const [copyStatus, setCopyStatus] = useState<string>("");

  const isStandalonePwa = useMemo(() => {
    if (typeof window === "undefined") {
      return false;
    }
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const mediaStandalone =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches;
    return Boolean(nav.standalone || mediaStandalone);
  }, []);

  const recordEvent = useCallback(
    (action: string, status: number | string, detail: Record<string, unknown>) => {
      setEvents((prev) => [
        { atIso: new Date().toISOString(), action, status, detail },
        ...prev.slice(0, 29),
      ]);
    },
    [],
  );

  const syncServerTime = useCallback(async () => {
    try {
      const t0 = Date.now();
      const res = await fetch("/api/s1/time", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const t1 = Date.now();
      const body = (await res.json()) as {
        ok?: boolean;
        serverNowMs?: number;
        appMode?: string;
        error?: string;
      };
      if (res.ok && typeof body.serverNowMs === "number") {
        const midpointClient = Math.round((t0 + t1) / 2);
        const offset = computeServerOffsetMs(body.serverNowMs, midpointClient);
        serverOffsetRef.current = offset;
        setServerOffsetMs(offset);
        setAppMode(body.appMode ?? "s1-nonprod");
        recordEvent("TIME_SYNC", res.status, { serverOffsetMs: offset, appMode: body.appMode });
      } else {
        recordEvent("TIME_SYNC", res.status, { error: body.error ?? "UNAVAILABLE" });
      }
    } catch (err: unknown) {
      recordEvent("TIME_SYNC", "ERR", {
        message: err instanceof Error ? err.message : "Network error",
      });
    }
  }, [recordEvent]);

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch("/api/s1/auth/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = (await res.json()) as AuthMeResponse;
      setSessionInfo(res.ok ? body : { ok: false, error: body.error ?? "UNAUTHENTICATED" });
      recordEvent("AUTH_ME", res.status, { role: body.role ?? null, version: body.sessionVersion ?? null });
    } catch (err: unknown) {
      recordEvent("AUTH_ME", "ERR", { message: err instanceof Error ? err.message : "Network error" });
    }
  }, [recordEvent]);

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch((err: unknown) => {
        if (active) setHealthError(err instanceof Error ? err.message : "Unknown error");
      });
    void syncServerTime();
    void refreshMe();
    void draftStoreRef.current
      ?.loadLatestDraft()
      .then((draft) => {
        if (!active || !draft) return;
        if (draft.beforeObjectIds.length === 0 && draft.afterObjectIds.length === 0) return;
        setOccurrenceId(draft.occurrenceId);
        setDurationSec(draft.durationSec);
        setOccurrenceVersion(draft.occurrenceVersion);
        setBeforeUploads(toRestoredUploads(draft.beforeObjectIds, "BEFORE"));
        setAfterUploads(toRestoredUploads(draft.afterObjectIds, "AFTER"));
        const lastId =
          draft.afterObjectIds[draft.afterObjectIds.length - 1] ??
          draft.beforeObjectIds[draft.beforeObjectIds.length - 1];
        if (lastId) {
          setProbeObjectId(lastId);
        }
        recordEvent("DRAFT_RESTORED", "LOCAL_IDB", {
          occurrenceId: draft.occurrenceId,
          beforeCount: draft.beforeObjectIds.length,
          afterCount: draft.afterObjectIds.length,
          occurrenceVersion: draft.occurrenceVersion,
        });
      })
      .catch(() => {
        recordEvent("DRAFT_RESTORE_SKIPPED", "IDB_ERROR", {});
      });

    const onOnline = () => {
      setIsOnline(true);
      void syncServerTime();
    };
    const onOffline = () => setIsOnline(false);
    const onVisibility = () => {
      const fg = document.visibilityState !== "hidden";
      const now = Date.now();
      if (fg && !wasForegroundRef.current) {
        setResumedFromBg(true);
        void syncServerTime();
      }
      wasForegroundRef.current = fg;
      lastTimerSampleMsRef.current = now;
      setIsForeground(fg);
      setTickNowMs(now);
      recordEvent("VISIBILITY", fg ? "FOREGROUND" : "BACKGROUND", {
        serverOffsetMs: serverOffsetRef.current,
      });
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [recordEvent, refreshMe, syncServerTime]);

  useEffect(() => {
    if (serverStartedAtMs === null || deadlineAtMs === null) {
      lastTimerSampleMsRef.current = null;
      return;
    }
    lastTimerSampleMsRef.current = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      if (lastTimerSampleMsRef.current !== null && now - lastTimerSampleMsRef.current > 5_000) {
        setResumedFromBg(true);
      }
      lastTimerSampleMsRef.current = now;
      setTickNowMs(now);
    }, 1000);
    return () => window.clearInterval(id);
  }, [deadlineAtMs, serverStartedAtMs]);

  const timerSnapshot = useMemo(() => {
    if (serverStartedAtMs === null || deadlineAtMs === null) {
      return null;
    }
    return evaluateTimerTick({
      serverStartedAtMs,
      deadlineAtMs,
      clientNowMs: tickNowMs,
      serverOffsetMs,
      isForeground,
      resumedFromBackground: resumedFromBg,
      firedCues,
    });
  }, [deadlineAtMs, firedCues, isForeground, resumedFromBg, serverOffsetMs, serverStartedAtMs, tickNowMs]);

  useEffect(() => {
    if (!timerSnapshot) {
      return;
    }
    if (resumedFromBg) {
      setResumedFromBg(false);
    }
    if (
      timerSnapshot.nextFiredCues.cue50Handled !== firedCues.cue50Handled ||
      timerSnapshot.nextFiredCues.cue75Handled !== firedCues.cue75Handled
    ) {
      setFiredCues(timerSnapshot.nextFiredCues);
      if (timerSnapshot.suppressedWhileBackground.length > 0) {
        recordEvent("CUE_SUPPRESSED_BG", "NO_BURST", {
          suppressed: timerSnapshot.suppressedWhileBackground,
        });
      }
      if (timerSnapshot.cue50Triggered) {
        void chimeRef.current?.playCue("50").then((r) => {
          recordEvent("CUE_50_FG", r.reason, { frequencyHz: r.frequencyHz });
        });
      }
      if (timerSnapshot.cue75Triggered) {
        void chimeRef.current?.playCue("75").then((r) => {
          recordEvent("CUE_75_FG", r.reason, { frequencyHz: r.frequencyHz });
        });
      }
    }
  }, [firedCues.cue50Handled, firedCues.cue75Handled, recordEvent, resumedFromBg, timerSnapshot]);

  async function postJson<T extends Record<string, unknown>>(
    path: string,
    payload: Record<string, unknown> | null,
    includeCsrf = true,
  ): Promise<{ ok: boolean; status: number; body: T }> {
    try {
      const headers: Record<string, string> = {};
      if (payload !== null) {
        headers["Content-Type"] = "application/json";
      }
      if (includeCsrf && csrfToken) {
        headers["X-CSRF-Token"] = csrfToken;
      }
      const res = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: payload !== null ? JSON.stringify(payload) : undefined,
      });
      const body = (await res.json().catch(() => ({ error: "INVALID_RESPONSE_JSON" }))) as T;
      return { ok: res.ok, status: res.status, body };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 0,
        body: { error: err instanceof Error ? err.message : "NETWORK_ERROR" } as unknown as T,
      };
    }
  }

  async function handleParentLogin() {
    setStatusMessage("Signing in parent...");
    const { ok, status, body } = await postJson<{
      ok?: boolean;
      csrfToken?: string;
      sessionVersion?: number;
      error?: string;
    }>("/api/s1/auth/parent-login", { email, password, deviceEnrollmentId }, false);
    if (ok && body.csrfToken) {
      setCsrfToken(body.csrfToken);
      setPassword("");
      setStatusMessage(`Parent signed in (v${body.sessionVersion ?? 1}).`);
      await refreshMe();
    } else {
      setStatusMessage(`Parent login failed (${status}: ${body.error ?? "ERROR"}).`);
    }
    recordEvent("PARENT_LOGIN", status, {
      sessionVersion: body.sessionVersion ?? null,
      error: body.error ?? null,
    });
  }

  async function handleSwitchChild() {
    setStatusMessage("Switching to child...");
    const { ok, status, body } = await postJson<{
      ok?: boolean;
      csrfToken?: string;
      sessionVersion?: number;
      childProfileId?: string;
      error?: string;
    }>("/api/s1/auth/switch-child", { childProfileId: selectedChildId, pin: childPin });
    if (ok && body.csrfToken) {
      setCsrfToken(body.csrfToken);
      setChildPin("");
      setStatusMessage(`Switched to ${body.childProfileId} (v${body.sessionVersion ?? "?"}).`);
      await refreshMe();
    } else {
      setStatusMessage(`Switch child failed (${status}: ${body.error ?? "ERROR"}).`);
    }
    recordEvent("SWITCH_CHILD", status, {
      childProfileId: selectedChildId,
      sessionVersion: body.sessionVersion ?? null,
      error: body.error ?? null,
    });
  }

  async function handlePinBenchmark() {
    setStatusMessage("Running edge PIN CPU benchmark...");
    const { ok, status, body } = await postJson<Record<string, unknown>>("/api/s1/benchmark/pin", null);
    setBenchmarkSummary({ status, ...body });
    recordEvent("PIN_BENCHMARK", status, { ok: body.ok ?? false });
    setStatusMessage(ok ? "Benchmark complete." : `Benchmark failed (${status}).`);
  }

  async function handleFilesSelected(stage: "BEFORE" | "AFTER", fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const currentList = stage === "BEFORE" ? beforeUploads : afterUploads;
    const files = Array.from(fileList);
    if (currentList.length + files.length > MAX_EVIDENCE_PHOTOS) {
      setStatusMessage(`Tray max is ${MAX_EVIDENCE_PHOTOS} photos (${stage}).`);
      recordEvent("TRAY_BOUND_BLOCKED", "LOCAL", {
        stage,
        attemptedCount: currentList.length + files.length,
      });
      return;
    }

    let runningList = [...currentList];
    let confirmedCount = 0;
    for (const file of files) {
      setStatusMessage(`Compressing ${file.name} (${stage})...`);
      let compressed;
      try {
        compressed = await compressEvidenceImage(file);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "UNSUPPORTED_EVIDENCE_TYPE";
        setStatusMessage(msg);
        recordEvent("EVIDENCE_REJECTED_CLIENT", "UNSUPPORTED", { stage, fileName: file.name, error: msg });
        return;
      }
      let res: Response;
      try {
        res = await fetch("/api/s1/evidence/upload", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": compressed.mimeType,
            "X-CSRF-Token": csrfToken,
            "X-Evidence-Stage": stage,
            "X-Occurrence-Id": occurrenceId,
            "X-Attempt-Id": "s1-att-default",
          },
          body: compressed.blob,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "NETWORK_ERROR";
        setStatusMessage(`Upload ${stage} failed (network: ${msg}).`);
        recordEvent("EVIDENCE_UPLOAD", 0, { stage, error: msg });
        return;
      }
      const body = (await res.json().catch(() => ({ error: "INVALID_RESPONSE_JSON" }))) as {
        ok?: boolean;
        objectId?: string;
        error?: string;
      };
      if (!res.ok || !body.objectId) {
        setStatusMessage(`Upload ${stage} failed (${res.status}: ${body.error ?? "ERROR"}).`);
        recordEvent("EVIDENCE_UPLOAD", res.status, { stage, error: body.error ?? "ERROR" });
        return;
      }
      const uploadedItem: UploadItemTelemetry = {
        objectId: body.objectId,
        stage,
        mimeType: compressed.mimeType,
        originalBytes: compressed.originalBytes,
        compressedBytes: compressed.compressedBytes,
        width: compressed.width,
        height: compressed.height,
        usedFallback: compressed.usedFallback,
        durationMs: compressed.durationMs,
      };
      runningList = [...runningList, uploadedItem];
      confirmedCount += 1;
      if (stage === "BEFORE") {
        setBeforeUploads(runningList);
      } else {
        setAfterUploads(runningList);
      }
      setProbeObjectId(body.objectId);
      const nextBeforeIds =
        stage === "BEFORE"
          ? runningList.map((u) => u.objectId)
          : beforeUploads.map((u) => u.objectId);
      const nextAfterIds =
        stage === "AFTER"
          ? runningList.map((u) => u.objectId)
          : afterUploads.map((u) => u.objectId);
      try {
        await draftStoreRef.current?.saveDraft({
          occurrenceId,
          beforeObjectIds: nextBeforeIds,
          afterObjectIds: nextAfterIds,
          occurrenceVersion,
          durationSec,
          updatedAtMs: Date.now(),
        });
      } catch {
        recordEvent("DRAFT_SAVE_SKIPPED", "IDB_ERROR", { occurrenceId });
      }
      recordEvent("EVIDENCE_UPLOAD", res.status, {
        stage,
        objectId: body.objectId,
        mimeType: compressed.mimeType,
        originalBytes: compressed.originalBytes,
        compressedBytes: compressed.compressedBytes,
        usedFallback: compressed.usedFallback,
      });
    }
    setStatusMessage(`Uploaded ${confirmedCount} ${stage} photo(s).`);
  }

  function resetOccurrenceState() {
    setBeforeUploads([]);
    setAfterUploads([]);
    setOccurrenceVersion(null);
    setServerStartedAtMs(null);
    setDeadlineAtMs(null);
    setFiredCues({ cue50Handled: false, cue75Handled: false });
  }

  function handleOccurrenceIdChange(nextOccurrenceId: string) {
    setOccurrenceId(nextOccurrenceId);
    resetOccurrenceState();
    void draftStoreRef.current
      ?.loadDraft(nextOccurrenceId)
      .then((draft) => {
        if (!draft) return;
        setDurationSec(draft.durationSec);
        setOccurrenceVersion(draft.occurrenceVersion);
        setBeforeUploads(toRestoredUploads(draft.beforeObjectIds, "BEFORE"));
        setAfterUploads(toRestoredUploads(draft.afterObjectIds, "AFTER"));
        const lastId =
          draft.afterObjectIds[draft.afterObjectIds.length - 1] ??
          draft.beforeObjectIds[draft.beforeObjectIds.length - 1];
        if (lastId) {
          setProbeObjectId(lastId);
        }
        recordEvent("DRAFT_HYDRATED", "LOCAL_IDB", {
          occurrenceId: nextOccurrenceId,
          beforeCount: draft.beforeObjectIds.length,
          afterCount: draft.afterObjectIds.length,
        });
      })
      .catch(() => {
        recordEvent("DRAFT_RESTORE_SKIPPED", "IDB_ERROR", { occurrenceId: nextOccurrenceId });
      });
  }

  async function handleStartTask() {
    const check = validateTrayCount(beforeUploads.length);
    if (!check.ok) {
      setStatusMessage(`Start blocked locally: ${check.reason} (need 1..5 Before photos).`);
      recordEvent("TASK_START_BLOCKED", "LOCAL", { reason: check.reason, count: check.count });
      return;
    }
    const unlocked = (await chimeRef.current?.unlock()) ?? false;
    setAudioUnlocked(unlocked);
    await syncServerTime();

    const { ok, status, body } = await postJson<{
      ok?: boolean;
      occurrenceVersion?: number;
      serverStartedAtMs?: number;
      deadlineAtMs?: number;
      error?: string;
    }>("/api/s1/tasks/start", {
      occurrenceId,
      beforeObjectIds: beforeUploads.map((item) => item.objectId),
      durationSec,
    });
    if (ok && typeof body.serverStartedAtMs === "number" && typeof body.deadlineAtMs === "number") {
      const nextVer = body.occurrenceVersion ?? 2;
      setOccurrenceVersion(nextVer);
      setServerStartedAtMs(body.serverStartedAtMs);
      setDeadlineAtMs(body.deadlineAtMs);
      setFiredCues({ cue50Handled: false, cue75Handled: false });
      setTickNowMs(Date.now());
      try {
        await draftStoreRef.current?.saveDraft({
          occurrenceId,
          beforeObjectIds: beforeUploads.map((item) => item.objectId),
          afterObjectIds: afterUploads.map((item) => item.objectId),
          occurrenceVersion: nextVer,
          durationSec,
          updatedAtMs: Date.now(),
        });
      } catch {
        recordEvent("DRAFT_SAVE_SKIPPED", "IDB_ERROR", { occurrenceId });
      }
      setStatusMessage(`Started ${occurrenceId} (v${nextVer}).`);
    } else {
      setStatusMessage(`Start failed (${status}: ${body.error ?? "ERROR"}).`);
    }
    recordEvent("TASK_START", status, {
      occurrenceId,
      audioUnlocked: unlocked,
      version: body.occurrenceVersion ?? null,
      error: body.error ?? null,
    });
  }

  async function handleSubmitAfter() {
    const check = validateTrayCount(afterUploads.length);
    if (!check.ok) {
      setStatusMessage(`Submit blocked locally: ${check.reason} (need 1..5 After photos).`);
      recordEvent("TASK_SUBMIT_BLOCKED", "LOCAL", { reason: check.reason, count: check.count });
      return;
    }
    const { ok, status, body } = await postJson<{
      ok?: boolean;
      occurrenceVersion?: number;
      handlingState?: string;
      error?: string;
    }>("/api/s1/tasks/submit", {
      occurrenceId,
      afterObjectIds: afterUploads.map((item) => item.objectId),
    });
    if (ok && body.occurrenceVersion) {
      setOccurrenceVersion(body.occurrenceVersion);
      try {
        await draftStoreRef.current?.saveDraft({
          occurrenceId,
          beforeObjectIds: beforeUploads.map((item) => item.objectId),
          afterObjectIds: afterUploads.map((item) => item.objectId),
          occurrenceVersion: body.occurrenceVersion,
          durationSec,
          updatedAtMs: Date.now(),
        });
      } catch {
        recordEvent("DRAFT_SAVE_SKIPPED", "IDB_ERROR", { occurrenceId });
      }
      setStatusMessage(`Submitted -> ${body.handlingState} (v${body.occurrenceVersion}).`);
    } else {
      setStatusMessage(`Submit failed (${status}: ${body.error ?? "ERROR"}).`);
    }
    recordEvent("TASK_SUBMIT", status, {
      occurrenceVersion: body.occurrenceVersion ?? null,
      error: body.error ?? null,
    });
  }

  async function handleFinalize() {
    const payload: Record<string, unknown> = {
      occurrenceId,
      outcome: "APPROVED_FULL",
      participation: "NEUTRAL",
      retentionOverrideSec,
      idempotencyKey: `ui-${occurrenceId}-v${occurrenceVersion ?? "latest"}`,
    };
    if (occurrenceVersion !== null) {
      payload.expectedVersion = occurrenceVersion;
    }
    const { ok, status, body } = await postJson<{
      ok?: boolean;
      code?: string;
      awardFormatted?: string;
      photoDueAtMs?: number;
      error?: string;
    }>("/api/s1/tasks/finalize", payload);
    if (ok) {
      try {
        await draftStoreRef.current?.clearDraft(occurrenceId);
      } catch {
        recordEvent("DRAFT_CLEAR_SKIPPED", "IDB_ERROR", { occurrenceId });
      }
      resetOccurrenceState();
      setStatusMessage(`Finalized (${body.code}): award ${body.awardFormatted ?? "?"}.`);
    } else {
      setStatusMessage(`Finalize failed (${status}: ${body.error ?? "ERROR"}).`);
    }
    recordEvent("TASK_FINALIZE", status, {
      code: body.code ?? null,
      awardFormatted: body.awardFormatted ?? null,
      photoDueAtMs: body.photoDueAtMs ?? null,
      error: body.error ?? null,
    });
  }

  async function handleProbeEvidence() {
    if (!probeObjectId) {
      setStatusMessage("No uploaded objectId available to probe.");
      return;
    }
    try {
      const res = await fetch(`/api/evidence/${encodeURIComponent(probeObjectId)}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const summary = {
        objectId: probeObjectId,
        status: res.status,
        cacheControl: res.headers.get("Cache-Control"),
        csp: res.headers.get("Content-Security-Policy"),
        contentType: res.headers.get("Content-Type"),
        byteLength: res.ok ? (await res.arrayBuffer()).byteLength : 0,
      };
      setProbeSummary(summary);
      recordEvent("EVIDENCE_PROBE", res.status, summary);
      setStatusMessage(`Probe /api/evidence/${probeObjectId} -> HTTP ${res.status}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "NETWORK_ERROR";
      recordEvent("EVIDENCE_PROBE", 0, { objectId: probeObjectId, error: msg });
      setStatusMessage(`Probe failed (${msg}).`);
    }
  }

  async function handleRunRetentionNow() {
    const { status, body } = await postJson<Record<string, unknown>>("/api/s1/retention/run-now", null);
    recordEvent("RETENTION_SWEEP", status, body);
    setStatusMessage(`Retention sweep HTTP ${status}.`);
  }

  async function handleCopyTelemetry() {
    const payload = JSON.stringify(
      {
        capturedAtIso: new Date().toISOString(),
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
        isStandalonePwa,
        isOnline,
        appMode,
        serverOffsetMs,
        session: sessionInfo
          ? {
              ok: sessionInfo.ok,
              role: sessionInfo.role ?? null,
              childProfileId: sessionInfo.childProfileId ?? null,
              sessionVersion: sessionInfo.sessionVersion ?? null,
            }
          : null,
        benchmarkSummary,
        probeSummary,
        beforeUploads,
        afterUploads,
        events,
      },
      null,
      2,
    );
    try {
      await navigator.clipboard.writeText(payload);
      setCopyStatus("Telemetry copied.");
    } catch {
      setCopyStatus("Clipboard unavailable; inspect telemetry JSON below.");
    }
  }

  return (
    <main
      style={{
        maxWidth: 680,
        margin: "0 auto",
        padding: 16,
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
        background: "#020617",
        color: "#f8fafc",
        minHeight: "100vh",
      }}
    >
      <header style={cardStyle}>
        <h1 style={{ margin: "0 0 6px", fontSize: 22 }}>HouseWorks S1 Vertical Harness</h1>
        <p style={{ margin: 0, fontSize: 13, color: "#94a3b8" }}>
          Mode: <strong>{appMode}</strong> | PWA Standalone:{" "}
          <strong>{isStandalonePwa ? "YES" : "NO (Browser Tab)"}</strong> | Offset:{" "}
          <strong>{serverOffsetMs}ms</strong>
        </p>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: "#38bdf8" }}>{statusMessage}</p>
        {!isOnline && (
          <p
            role="status"
            style={{
              marginTop: 8,
              padding: 8,
              borderRadius: 8,
              background: "#7f1d1d",
              color: "#fecaca",
              fontSize: 13,
            }}
          >
            Offline detected — draft metadata stays local without secrets until connectivity returns.
          </p>
        )}
        {healthError && <p role="alert">{healthError}</p>}
        {health && (
          <p style={{ margin: "6px 0 0", fontSize: 12, color: "#cbd5e1" }}>
            Health: {health.service} ({health.mode})
          </p>
        )}
      </header>

      <section style={cardStyle}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>1. Auth & Session Downgrade (F-02 / SPK-01)</h2>
        <input
          aria-label="Parent Email"
          style={inputStyle}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="parent-dev@houseworks.test"
        />
        <input
          aria-label="Parent Password"
          type="password"
          style={inputStyle}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Non-prod parent password"
        />
        <input
          aria-label="Device Enrollment ID"
          style={inputStyle}
          value={deviceEnrollmentId}
          onChange={(e) => setDeviceEnrollmentId(e.target.value)}
        />
        <button type="button" style={buttonStyle} onClick={() => void handleParentLogin()}>
          Parent Login
        </button>
        <button type="button" style={buttonStyle} onClick={() => void refreshMe()}>
          Check /me
        </button>
        <button type="button" style={buttonStyle} onClick={() => void handlePinBenchmark()}>
          Run PIN CPU Benchmark
        </button>

        <div style={{ marginTop: 10 }}>
          <select
            aria-label="Child Profile"
            style={inputStyle}
            value={selectedChildId}
            onChange={(e) => setSelectedChildId(e.target.value)}
          >
            {S1_SYNTHETIC_CHILD_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            aria-label="Child PIN"
            type="password"
            inputMode="numeric"
            style={inputStyle}
            value={childPin}
            onChange={(e) => setChildPin(e.target.value)}
            placeholder="Enter child PIN"
          />
          <button type="button" style={buttonStyle} onClick={() => void handleSwitchChild()}>
            Switch Child (Revoke Parent)
          </button>
        </div>
        {sessionInfo && (
          <pre style={{ fontSize: 12, overflowX: "auto", color: "#cbd5e1" }}>
            {JSON.stringify(sessionInfo, null, 2)}
          </pre>
        )}
        {benchmarkSummary && (
          <pre style={{ fontSize: 12, overflowX: "auto", color: "#86efac" }}>
            {JSON.stringify(benchmarkSummary, null, 2)}
          </pre>
        )}
      </section>

      <section style={cardStyle}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>
          2. Evidence Capture Tray 1..5 (F-01 / SPK-02)
        </h2>
        <input
          aria-label="Occurrence ID"
          style={inputStyle}
          value={occurrenceId}
          onChange={(e) => handleOccurrenceIdChange(e.target.value)}
        />
        <div style={{ marginBottom: 8 }}>
          <label style={{ display: "block", fontSize: 13, marginBottom: 4 }}>
            BEFORE Camera / Gallery ({beforeUploads.length}/{MAX_EVIDENCE_PHOTOS}):
          </label>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFilesSelected("BEFORE", e.target.files)}
          />
        </div>
        <div>
          <label style={{ display: "block", fontSize: 13, marginBottom: 4 }}>
            AFTER Camera / Gallery ({afterUploads.length}/{MAX_EVIDENCE_PHOTOS}):
          </label>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFilesSelected("AFTER", e.target.files)}
          />
        </div>
      </section>

      <section style={cardStyle}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>
          3. Server-Anchored Timer & Cues (F-03 / SPK-03)
        </h2>
        <input
          aria-label="Duration Seconds"
          type="number"
          style={inputStyle}
          value={durationSec}
          onChange={(e) => setDurationSec(Number(e.target.value) || 60)}
        />
        <button type="button" style={buttonStyle} onClick={() => void handleStartTask()}>
          Start Task + Unlock Audio
        </button>
        <button type="button" style={buttonStyle} onClick={() => void handleSubmitAfter()}>
          Submit After Photos
        </button>
        <p style={{ margin: "6px 0 0", fontSize: 14 }}>
          Audio Unlocked: <strong>{audioUnlocked ? "YES" : "NO"}</strong> | Foreground:{" "}
          <strong>{isForeground ? "YES" : "NO"}</strong>
          {timerSnapshot && (
            <>
              {" "}
              | Remaining:{" "}
              <strong>{formatRemainingDuration(timerSnapshot.remainingMs)}</strong> (
              {timerSnapshot.elapsedPct.toFixed(1)}%)
            </>
          )}
        </p>
      </section>

      <section style={cardStyle}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>
          4. Finalize, Private Read Probe & Purge (F-04 / F-05 / SPK-04)
        </h2>
        <input
          aria-label="Retention Override Seconds"
          type="number"
          style={inputStyle}
          value={retentionOverrideSec}
          onChange={(e) => setRetentionOverrideSec(Number(e.target.value) || 60)}
        />
        <input
          aria-label="Probe Object ID"
          style={inputStyle}
          value={probeObjectId}
          onChange={(e) => setProbeObjectId(e.target.value)}
          placeholder="Uploaded objectId to probe via /api/evidence/:id"
        />
        <button type="button" style={buttonStyle} onClick={() => void handleFinalize()}>
          Finalize (APPROVED_FULL)
        </button>
        <button type="button" style={buttonStyle} onClick={() => void handleProbeEvidence()}>
          Probe /api/evidence/:id
        </button>
        <button type="button" style={buttonStyle} onClick={() => void handleRunRetentionNow()}>
          Run Retention Purge Now
        </button>
        {probeSummary && (
          <pre style={{ fontSize: 12, overflowX: "auto", color: "#fde68a" }}>
            {JSON.stringify(probeSummary, null, 2)}
          </pre>
        )}
      </section>

      <section style={cardStyle}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>5. Redacted Device Telemetry</h2>
        <button type="button" style={buttonStyle} onClick={() => void handleCopyTelemetry()}>
          Copy Telemetry JSON
        </button>
        {copyStatus && <span style={{ fontSize: 13 }}>{copyStatus}</span>}
        <pre style={{ fontSize: 11, maxHeight: 220, overflow: "auto", color: "#94a3b8" }}>
          {JSON.stringify(events, null, 2)}
        </pre>
      </section>
    </main>
  );
}
