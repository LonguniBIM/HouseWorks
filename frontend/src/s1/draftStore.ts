/**
 * Non-sensitive local draft metadata store (`SEC-001` / `SEC-002`).
 * Stores ONLY metadata (`occurrenceId`, `beforeObjectIds`, `afterObjectIds`, `occurrenceVersion`, `durationSec`, `updatedAtMs`).
 * Explicitly rejects sensitive keys (`pin`, `token`, `cookie`, `secret`, `password`, `imageBytes`, etc.)
 * both statically and dynamically at runtime.
 */

export interface S1DraftMetadata {
  occurrenceId: string;
  beforeObjectIds: string[];
  afterObjectIds: string[];
  occurrenceVersion: number | null;
  durationSec: number;
  updatedAtMs: number;
}

const DB_NAME = "houseworks-s1-drafts";
const STORE_NAME = "draft_metadata";
const DB_VERSION = 2;

const FORBIDDEN_KEY_RE =
  /(token|pin|cookie|secret|password|csrf|authorization|blob|base64|imagebytes|dataurl)/i;

function assertNoSensitiveKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoSensitiveKeys(item);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEY_RE.test(k)) {
        throw new Error("FORBIDDEN_SENSITIVE_KEY");
      }
      assertNoSensitiveKeys(v);
    }
  }
}

function sanitizeDraft(raw: S1DraftMetadata): S1DraftMetadata {
  assertNoSensitiveKeys(raw);
  return {
    occurrenceId: String(raw.occurrenceId),
    beforeObjectIds: Array.isArray(raw.beforeObjectIds)
      ? raw.beforeObjectIds.map((id) => String(id))
      : [],
    afterObjectIds: Array.isArray(raw.afterObjectIds)
      ? raw.afterObjectIds.map((id) => String(id))
      : [],
    occurrenceVersion:
      typeof raw.occurrenceVersion === "number" && Number.isInteger(raw.occurrenceVersion)
        ? raw.occurrenceVersion
        : null,
    durationSec: Number(raw.durationSec),
    updatedAtMs: Number(raw.updatedAtMs),
  };
}

export class DraftMetadataStore {
  private readonly memoryFallback = new Map<string, S1DraftMetadata>();

  private hasIndexedDb(): boolean {
    return typeof indexedDB !== "undefined" && typeof indexedDB.open === "function";
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "occurrenceId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IDB_OPEN_FAILED"));
    });
  }

  async saveDraft(draft: S1DraftMetadata): Promise<void> {
    const clean = sanitizeDraft(draft);
    this.memoryFallback.set(clean.occurrenceId, clean);
    if (!this.hasIndexedDb()) {
      return;
    }
    const db = await this.openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(clean);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IDB_PUT_FAILED"));
      });
    } finally {
      db.close();
    }
  }

  async loadDraft(occurrenceId: string): Promise<S1DraftMetadata | null> {
    if (!this.hasIndexedDb()) {
      const found = this.memoryFallback.get(occurrenceId);
      return found ? { ...found, beforeObjectIds: [...found.beforeObjectIds], afterObjectIds: [...found.afterObjectIds] } : null;
    }
    const db = await this.openDb();
    try {
      return await new Promise<S1DraftMetadata | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(occurrenceId);
        req.onsuccess = () => {
          const res = req.result as S1DraftMetadata | undefined;
          resolve(res ? sanitizeDraft(res) : null);
        };
        req.onerror = () => reject(req.error ?? new Error("IDB_GET_FAILED"));
      });
    } finally {
      db.close();
    }
  }

  async loadLatestDraft(): Promise<S1DraftMetadata | null> {
    if (!this.hasIndexedDb()) {
      const all = Array.from(this.memoryFallback.values()).sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs,
      );
      return all[0] ?? null;
    }
    const db = await this.openDb();
    try {
      return await new Promise<S1DraftMetadata | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = (req.result as S1DraftMetadata[] | undefined) ?? [];
          const sorted = rows.slice().sort((a, b) => Number(b.updatedAtMs) - Number(a.updatedAtMs));
          resolve(sorted[0] ? sanitizeDraft(sorted[0]) : null);
        };
        req.onerror = () => reject(req.error ?? new Error("IDB_GET_ALL_FAILED"));
      });
    } finally {
      db.close();
    }
  }

  async clearDraft(occurrenceId: string): Promise<void> {
    this.memoryFallback.delete(occurrenceId);
    if (!this.hasIndexedDb()) {
      return;
    }
    const db = await this.openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(occurrenceId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IDB_DELETE_FAILED"));
      });
    } finally {
      db.close();
    }
  }
}
