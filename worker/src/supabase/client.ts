export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface SupabaseGatewayConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  anonKey?: string;
  evidenceBucket: string;
  fetchFn?: FetchLike;
}

export interface ParentAuthResult {
  ok: boolean;
  status: number;
  userId?: string;
  error?: string;
}

export interface StorageDownloadResult {
  ok: boolean;
  status: number;
  bytes?: Uint8Array;
  contentType?: string;
}

export interface StorageMutationResult {
  ok: boolean;
  status: number;
  error?: string;
}

export interface RestQueryResult<T> {
  ok: boolean;
  status: number;
  data?: T;
}

function normalizeSafeStoragePath(storagePath: string): string {
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.includes("..") || trimmed.includes("\\")) {
    throw new Error("Invalid private storage object path");
  }
  return trimmed
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Server-only Supabase REST/Auth/Private-Storage HTTP adapter (ARCH-002, SEC-001, SEC-002).
 * Uses private object endpoints exclusively and never exposes secrets or public/signed URLs.
 */
export class SupabaseGatewayClient {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly anonKey: string;
  private readonly evidenceBucket: string;
  private readonly fetchFn: FetchLike;

  constructor(config: SupabaseGatewayConfig) {
    if (!config.supabaseUrl || !config.serviceRoleKey || !config.evidenceBucket) {
      throw new Error("SupabaseGatewayClient requires supabaseUrl, serviceRoleKey, and evidenceBucket");
    }
    this.baseUrl = config.supabaseUrl.replace(/\/+$/, "");
    this.serviceRoleKey = config.serviceRoleKey;
    this.anonKey = config.anonKey?.trim() || "";
    this.evidenceBucket = encodeURIComponent(config.evidenceBucket.trim());
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async signInParentWithPassword(email: string, password: string): Promise<ParentAuthResult> {
    if (!this.anonKey) {
      return {
        ok: false,
        status: 500,
        error: "SUPABASE_ANON_KEY_REQUIRED",
      };
    }
    const response = await this.fetchFn(`${this.baseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: this.anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: "PARENT_AUTH_FAILED",
      };
    }

    const payload = (await response.json()) as { user?: { id?: string } };
    const userId = payload.user?.id;
    if (!userId) {
      return {
        ok: false,
        status: 502,
        error: "INVALID_AUTH_RESPONSE",
      };
    }
    return { ok: true, status: 200, userId };
  }

  async callRpc<T>(fnName: string, params: Record<string, unknown>): Promise<RestQueryResult<T>> {
    const safeFn = encodeURIComponent(fnName);
    const response = await this.fetchFn(`${this.baseUrl}/rest/v1/rpc/${safeFn}`, {
      method: "POST",
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data };
  }

  async restSelect<T>(table: string, queryString: string): Promise<RestQueryResult<T[]>> {
    const safeTable = encodeURIComponent(table);
    const response = await this.fetchFn(`${this.baseUrl}/rest/v1/${safeTable}?${queryString}`, {
      method: "GET",
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
      },
    });
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const data = (await response.json()) as T[];
    return { ok: true, status: response.status, data };
  }

  async restUpsert(
    table: string,
    row: Record<string, unknown>,
    onConflict: string,
    options?: { ignoreDuplicates?: boolean },
  ): Promise<StorageMutationResult> {
    const safeTable = encodeURIComponent(table);
    const prefer = options?.ignoreDuplicates
      ? "resolution=ignore-duplicates,return=minimal"
      : "resolution=merge-duplicates,return=minimal";
    const response = await this.fetchFn(
      `${this.baseUrl}/rest/v1/${safeTable}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: "POST",
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          "Content-Type": "application/json",
          Prefer: prefer,
        },
        body: JSON.stringify(row),
      },
    );
    if (!response.ok) {
      return { ok: false, status: response.status, error: "REST_UPSERT_FAILED" };
    }
    return { ok: true, status: response.status };
  }

  async restPatch(
    table: string,
    queryString: string,
    patch: Record<string, unknown>,
  ): Promise<StorageMutationResult> {
    const safeTable = encodeURIComponent(table);
    const response = await this.fetchFn(`${this.baseUrl}/rest/v1/${safeTable}?${queryString}`, {
      method: "PATCH",
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: "REST_PATCH_FAILED" };
    }
    return { ok: true, status: response.status };
  }

  async uploadPrivateObject(
    storagePath: string,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<StorageMutationResult> {
    const encodedPath = normalizeSafeStoragePath(storagePath);
    const bodyCopy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(bodyCopy).set(bytes);

    const response = await this.fetchFn(
      `${this.baseUrl}/storage/v1/object/${this.evidenceBucket}/${encodedPath}`,
      {
        method: "POST",
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          "Content-Type": mimeType,
          "x-upsert": "false",
        },
        body: bodyCopy,
      },
    );

    if (!response.ok) {
      return { ok: false, status: response.status, error: "STORAGE_UPLOAD_FAILED" };
    }
    return { ok: true, status: response.status };
  }

  async downloadPrivateObject(storagePath: string): Promise<StorageDownloadResult> {
    const encodedPath = normalizeSafeStoragePath(storagePath);
    const response = await this.fetchFn(
      `${this.baseUrl}/storage/v1/object/${this.evidenceBucket}/${encodedPath}`,
      {
        method: "GET",
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
        },
      },
    );

    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const contentType = response.headers.get("Content-Type") ?? undefined;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { ok: true, status: 200, bytes, contentType };
  }

  async deletePrivateObjects(storagePaths: readonly string[]): Promise<StorageMutationResult> {
    if (storagePaths.length === 0) {
      return { ok: true, status: 200 };
    }
    for (const item of storagePaths) {
      normalizeSafeStoragePath(item);
    }

    const response = await this.fetchFn(
      `${this.baseUrl}/storage/v1/object/${this.evidenceBucket}`,
      {
        method: "DELETE",
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prefixes: [...storagePaths] }),
      },
    );

    if (!response.ok) {
      return { ok: false, status: response.status, error: "STORAGE_DELETE_FAILED" };
    }
    return { ok: true, status: response.status };
  }
}
