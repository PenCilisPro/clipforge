import { auth } from "./firebase";
import { config } from "./config";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Call the ClipForge backend with the user's Firebase ID token: the same
 * REST API the website uses. A 401 means the token was rejected (expired, or
 * invalidated by a custom-claims change), so force-refresh once and retry.
 */
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new ApiError("Not signed in", 401);

  const send = async (forceRefresh: boolean) =>
    fetch(`${config.apiUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${await user.getIdToken(forceRefresh)}`,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

  let res = await send(false);
  if (res.status === 401) res = await send(true);

  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const serverError = (data as { error?: unknown } | null)?.error;
    const message = serverError ? String(serverError) : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
