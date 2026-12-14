// Cliente da API do Zigui. A sessão vai em cookie httpOnly (o JavaScript nunca vê o token).

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const UNAUTHORIZED_EVENT = "zigui:unauthorized";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        // Exigido pelo backend em alterações (proteção CSRF).
        "X-Zigui-Client": "web",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Sem conexão. Verifique sua internet e tente novamente.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== "/auth/google") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, data?.error?.message ?? "Algo deu errado. Tente novamente.");
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
};

export function errorText(e: unknown): string {
  return e instanceof ApiError ? e.message : "Algo deu errado. Tente novamente.";
}

// ---------- Tipos da API ----------
export type Plan = "free" | "pro";

export interface ApiUser {
  id: string;
  email: string;
  roles: string[];
  plan?: Plan;
}

export interface ApiProfile {
  display_name: string | null;
  avatar_url: string | null;
}

export type ZiguiState =
  | "racing" | "anxious" | "panic" | "overwhelmed" | "angry" | "breathe"
  | "morning" | "rain" | "confidence" | "love" | "tired" | "eyes" | "sleep" | "headache" | "hungry"
  | "low" | "cheer" | "courage" | "longing" | "selfcare" | "gratitude"
  | "switch" | "stuck" | "focus" | "creative" | "decide" | "meditate";
export type ZiguiMode = "pulse" | "dump";
export type ZiguiCheckin = "lighter" | "same" | "ready";

/** Formato da sessão na API (snake_case). */
export interface ApiZiguiSession {
  client_id: string;
  state: ZiguiState | null;
  mode: ZiguiMode;
  started_at: string;
  planned_seconds: number;
  duration_seconds: number;
  completed: boolean;
  checkin: ZiguiCheckin | null;
  next_step: string | null;
}
