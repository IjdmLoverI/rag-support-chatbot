export interface SendResult {
  ok: boolean;
  body: Record<string, unknown>;
  /** What went wrong, ready to show; empty when it worked. */
  message: string;
}

/** An admin API call that never throws, so no button is left spinning when the server is away. */
export async function send(url: string, init?: RequestInit): Promise<SendResult> {
  try {
    const response = await fetch(url, init);
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const message = typeof body.message === "string" ? body.message : `Request failed (${response.status}).`;
    return { ok: response.ok, body, message: response.ok ? "" : message };
  } catch {
    const message = "Could not reach the server. Check the connection and try again.";
    return { ok: false, body: { message }, message };
  }
}
