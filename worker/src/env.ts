export interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export type AppMode = "local-baseline" | "s1-nonprod" | "production";

export interface WorkerEnv {
  ASSETS?: AssetsFetcher;
  APP_MODE?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  APP_SESSION_SECRET?: string;
  CHILD_PIN_PEPPER?: string;
  EVIDENCE_BUCKET_NAME?: string;
  HOUSEHOLD_DEFAULT_TIMEZONE?: string;
}

export function isSupabaseConfigured(env: WorkerEnv | undefined): boolean {
  if (!env) {
    return false;
  }
  return Boolean(
    env.SUPABASE_URL &&
      env.SUPABASE_URL.trim().length > 0 &&
      env.SUPABASE_SERVICE_ROLE_KEY &&
      env.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0,
  );
}

export function resolveAppMode(env: WorkerEnv | undefined): AppMode {
  if (env?.APP_MODE === "s1-nonprod") {
    return "s1-nonprod";
  }
  if (env?.APP_MODE === "production") {
    return "production";
  }
  return "local-baseline";
}
