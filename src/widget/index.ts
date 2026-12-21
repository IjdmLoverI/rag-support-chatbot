import { WidgetApi } from "./api";
import { ChatWidget, type WidgetOptions } from "./widget";

declare global {
  interface Window {
    SupportAssistant?: { open(): void; close(): void };
  }
}

function readOptions(script: HTMLScriptElement): WidgetOptions {
  const d = script.dataset;
  const apiBase = (d.api ?? new URL(script.src, window.location.href).origin).replace(/\/$/, "");
  const target = d.target ? document.querySelector<HTMLElement>(d.target) : null;
  return {
    botId: d.botId ?? "kitebird",
    apiBase,
    mode: d.mode === "inline" && target ? "inline" : "floating",
    target,
    position: d.position === "left" ? "left" : "right",
    color: d.color && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : null,
    greeting: d.greeting ?? null,
    title: d.title ?? null,
    suggestions: (d.suggestions ?? "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4),
    openOnLoad: d.open === "true",
  };
}

async function boot(script: HTMLScriptElement): Promise<void> {
  const options = readOptions(script);
  const api = new WidgetApi(options.apiBase, options.botId);
  try {
    const config = await api.config();
    const widget = new ChatWidget(options, api, config);
    window.SupportAssistant = { open: () => widget.open(), close: () => widget.close() };
    document.dispatchEvent(new CustomEvent("kb-assistant:ready", { detail: { botId: options.botId } }));
  } catch (error) {
    // The browser hides the reason of a refused cross-origin request, so say what to check.
    console.warn(
      `[support-assistant] not loaded (${error instanceof Error ? error.message : String(error)}). ` +
        `Check that ${options.apiBase} is running and that ${window.location.origin} is in its allowed origins (Admin > Widget and settings).`,
    );
  }
}

const current = document.currentScript as HTMLScriptElement | null;
const script = current ?? document.querySelector<HTMLScriptElement>("script[data-bot-id][src*='widget.js']");
if (script) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void boot(script));
  else void boot(script);
}
