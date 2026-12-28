import type { ThemeColors } from "./color";

export function widgetCss(theme: ThemeColors, position: "left" | "right"): string {
  const side = position === "left" ? "left" : "right";
  return `
:host {
  all: initial;
  --kb-accent: ${theme.accent};
  --kb-on-accent: ${theme.onAccent};
  --kb-accent-hover: ${theme.accentHover};
  --kb-accent-text: ${theme.accentText};
  --kb-bg: #ffffff;
  --kb-surface: #f3f4f6;
  --kb-surface-2: #e5e7eb;
  --kb-text: #111827;
  --kb-muted: #4b5563;
  --kb-border: #d1d5db;
  --kb-danger: #b91c1c;
  --kb-shadow: 0 18px 50px rgba(17, 24, 39, 0.22), 0 3px 10px rgba(17, 24, 39, 0.12);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 15px;
  line-height: 1.5;
  color: var(--kb-text);
}
@media (prefers-color-scheme: dark) {
  :host {
    --kb-accent-text: ${theme.accentTextDark};
    --kb-bg: #181b22;
    --kb-surface: #232731;
    --kb-surface-2: #2e3340;
    --kb-text: #f3f4f6;
    --kb-muted: #b4bac6;
    --kb-border: #3b4150;
    --kb-danger: #fca5a5;
    --kb-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
  }
}
*, *::before, *::after { box-sizing: border-box; }
button, input, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
a { color: var(--kb-accent-text); }
:focus-visible { outline: 3px solid var(--kb-accent-text); outline-offset: 2px; border-radius: 6px; }
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}

.launcher {
  position: fixed; bottom: 20px; ${side}: 20px; z-index: 2147483000;
  width: 60px; height: 60px; border-radius: 50%; border: 0;
  display: grid; place-items: center;
  background: var(--kb-accent); color: var(--kb-on-accent);
  box-shadow: var(--kb-shadow);
  transition: transform 160ms ease, background-color 160ms ease;
}
.launcher:hover { background: var(--kb-accent-hover); transform: translateY(-2px); }
.launcher[aria-expanded="true"] .launcher-chat { display: none; }
.launcher[aria-expanded="false"] .launcher-close { display: none; }

.panel {
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--kb-bg); color: var(--kb-text);
  border: 1px solid var(--kb-border);
}
.panel[hidden] { display: none; }
.floating .panel {
  position: fixed; bottom: 92px; ${side}: 20px; z-index: 2147483000;
  width: min(400px, calc(100vw - 40px)); height: min(640px, calc(100vh - 120px));
  border-radius: 18px; box-shadow: var(--kb-shadow);
  animation: kb-in 180ms ease-out;
}
.inline { height: 100%; }
.inline .panel { position: relative; width: 100%; height: 100%; min-height: 420px; border-radius: 16px; }
@keyframes kb-in { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: none; } }

.header {
  display: flex; align-items: center; gap: 10px; padding: 12px 12px 12px 16px;
  background: var(--kb-accent); color: var(--kb-on-accent);
}
.avatar {
  flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
  background: color-mix(in srgb, var(--kb-on-accent) 18%, transparent);
}
.titles { flex: 1; min-width: 0; }
.title { margin: 0; font-size: 16px; font-weight: 650; line-height: 1.25; }
.subtitle { margin: 0; font-size: 12.5px; opacity: 0.92; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.icon-btn {
  flex: none; width: 36px; height: 36px; border-radius: 10px; border: 0; display: grid; place-items: center;
  background: transparent; color: inherit;
}
.icon-btn:hover { background: color-mix(in srgb, currentColor 14%, transparent); }
.header :focus-visible { outline-color: var(--kb-on-accent); }

.demo-banner {
  margin: 0; padding: 7px 16px; font-size: 12.5px; color: var(--kb-muted);
  background: var(--kb-surface); border-bottom: 1px solid var(--kb-border);
}
.demo-banner strong { color: var(--kb-text); }

.body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.log { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 14px; scroll-behavior: smooth; }

.msg { display: flex; flex-direction: column; gap: 6px; max-width: 88%; }
.msg.user { align-self: flex-end; align-items: flex-end; }
.bubble { padding: 10px 13px; border-radius: 16px; overflow-wrap: anywhere; }
.msg.user .bubble { background: var(--kb-accent); color: var(--kb-on-accent); border-bottom-right-radius: 5px; white-space: pre-wrap; }
.msg.bot .bubble { background: var(--kb-surface); border-bottom-left-radius: 5px; }
.bubble p { margin: 0 0 8px; }
.bubble p:last-child, .bubble ul:last-child { margin-bottom: 0; }
.bubble ul { margin: 0 0 8px; padding-left: 20px; }
.bubble li + li { margin-top: 4px; }
.cite {
  display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 4px; margin: 0 1px;
  border-radius: 6px; font-size: 11px; font-weight: 700; line-height: 1; vertical-align: 2px;
  text-decoration: none; background: var(--kb-bg); color: var(--kb-accent-text); border: 1px solid var(--kb-border);
}
.cite:hover { border-color: var(--kb-accent-text); }
.typing { display: inline-flex; gap: 4px; padding: 4px 0; }
.typing span { width: 7px; height: 7px; border-radius: 50%; background: var(--kb-muted); animation: kb-dot 1.2s infinite ease-in-out; }
.typing span:nth-child(2) { animation-delay: 0.15s; }
.typing span:nth-child(3) { animation-delay: 0.3s; }
@keyframes kb-dot { 0%, 80%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

.sources { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.sources-label { font-size: 12px; font-weight: 650; color: var(--kb-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.sources a { display: inline-flex; align-items: baseline; gap: 6px; text-decoration: none; color: var(--kb-text); }
.sources a:hover .src-title { text-decoration: underline; }
.src-n { flex: none; font-weight: 700; color: var(--kb-accent-text); }
.src-title { color: var(--kb-text); }
.src-section { color: var(--kb-muted); }

.meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.chip-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 11px; border-radius: 999px;
  border: 1px solid var(--kb-border); background: var(--kb-bg); color: var(--kb-text); font-size: 13px;
}
.chip-btn:hover { border-color: var(--kb-accent-text); }
.chip-btn[aria-pressed="true"] { background: var(--kb-accent); color: var(--kb-on-accent); border-color: var(--kb-accent); }
.chip-btn.primary { background: var(--kb-accent); color: var(--kb-on-accent); border-color: var(--kb-accent); font-weight: 600; }
.chip-btn.primary:hover { background: var(--kb-accent-hover); }
.feedback-label { font-size: 12.5px; color: var(--kb-muted); }

.suggestions { display: flex; flex-wrap: wrap; gap: 8px; }
.notice { font-size: 13px; color: var(--kb-muted); }
.error-text { color: var(--kb-danger); font-size: 13px; margin: 0; }

.composer { border-top: 1px solid var(--kb-border); padding: 10px 12px 12px; background: var(--kb-bg); }
.composer-row { display: flex; align-items: flex-end; gap: 8px; }
.composer textarea {
  flex: 1; resize: none; min-height: 44px; max-height: 128px; padding: 10px 12px; border-radius: 12px;
  border: 1px solid var(--kb-border); background: var(--kb-bg); line-height: 1.4;
}
.composer textarea::placeholder { color: var(--kb-muted); opacity: 1; }
.composer textarea:focus-visible { outline: 2px solid var(--kb-accent-text); outline-offset: 0; border-color: transparent; }
.send {
  flex: none; width: 44px; height: 44px; border-radius: 12px; border: 0; display: grid; place-items: center;
  background: var(--kb-accent); color: var(--kb-on-accent);
}
.send:hover { background: var(--kb-accent-hover); }
.send:disabled { opacity: 0.55; cursor: not-allowed; }
.composer-foot { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; font-size: 12px; color: var(--kb-muted); }

.form { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.form h3 { margin: 0; font-size: 17px; }
.form p { margin: 0; color: var(--kb-muted); font-size: 14px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.field label { font-size: 13.5px; font-weight: 600; }
.field input, .field textarea {
  width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--kb-border); background: var(--kb-bg);
}
.field textarea { min-height: 96px; resize: vertical; }
.field input:focus-visible, .field textarea:focus-visible { outline: 2px solid var(--kb-accent-text); outline-offset: 0; }
.field [aria-invalid="true"] { border-color: var(--kb-danger); }
.form-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.btn {
  min-height: 42px; padding: 9px 16px; border-radius: 10px; border: 1px solid var(--kb-border);
  background: var(--kb-bg); font-weight: 600;
}
.btn.primary { background: var(--kb-accent); color: var(--kb-on-accent); border-color: var(--kb-accent); }
.btn.primary:hover { background: var(--kb-accent-hover); }
.btn:disabled { opacity: 0.6; cursor: progress; }
.success { text-align: center; align-items: center; justify-content: center; }
.success-icon { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: var(--kb-accent); color: var(--kb-on-accent); }
.ticket-ref { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; color: var(--kb-text); }

@media (max-width: 640px) {
  .floating .panel {
    inset: 0; width: 100%; height: 100%; height: 100dvh; border-radius: 0; border: 0; bottom: 0; ${side}: 0;
  }
  .floating.open .launcher { display: none; }
  /* Below 16px, iPhones zoom the page when a field gets focus. */
  .composer textarea, .field input, .field textarea { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;
}
