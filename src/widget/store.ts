import type { Source } from "./api";

export interface StoredMessage {
  role: "user" | "bot";
  text: string;
  messageId?: string;
  sources?: Source[];
  answered?: boolean;
  feedback?: "up" | "down" | "none";
  error?: boolean;
}

export interface StoredState {
  conversationId: string | null;
  messages: StoredMessage[];
}

/** Keeps the conversation across page loads in the same tab. Storage may be blocked; that is fine. */
export class SessionStore {
  constructor(private readonly key: string) {}

  load(): StoredState {
    try {
      const raw = window.sessionStorage.getItem(this.key);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredState;
        if (Array.isArray(parsed.messages)) return parsed;
      }
    } catch {
      // Private mode or blocked storage.
    }
    return { conversationId: null, messages: [] };
  }

  save(state: StoredState): void {
    try {
      window.sessionStorage.setItem(this.key, JSON.stringify({ ...state, messages: state.messages.slice(-40) }));
    } catch {
      // Ignore quota and privacy errors.
    }
  }

  clear(): void {
    try {
      window.sessionStorage.removeItem(this.key);
    } catch {
      // Ignore.
    }
  }
}
