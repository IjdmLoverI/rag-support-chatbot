"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { BotRecord } from "@/lib/db/types";

export function BotSettingsForm({ bot }: { bot: BotRecord }) {
  const router = useRouter();
  const [color, setColor] = useState(bot.color);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setMessage(null);
    const response = await fetch("/api/admin/bot", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        botId: bot.id,
        name: data.get("name"),
        greeting: data.get("greeting"),
        color,
        allowedOrigins: String(data.get("origins") ?? "")
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    setPending(false);
    setMessage(response.ok ? { ok: true, text: "Saved. The widget picks it up on the next page load." } : { ok: false, text: body.message ?? "Could not save." });
    if (response.ok) router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label" htmlFor="bot-name">
          Display name
        </label>
        <input className="input" id="bot-name" name="name" defaultValue={bot.name} required maxLength={60} />
      </div>
      <div>
        <label className="label" htmlFor="bot-greeting">
          Greeting
        </label>
        <textarea className="input min-h-20" id="bot-greeting" name="greeting" defaultValue={bot.greeting} required maxLength={300} />
      </div>
      <div>
        <label className="label" htmlFor="bot-color">
          Theme colour
        </label>
        <div className="flex items-center gap-3">
          <input
            id="bot-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-10 w-14 cursor-pointer rounded-lg border border-line bg-panel"
          />
          <span className="font-mono text-sm">{color}</span>
        </div>
        <p className="mt-1 text-xs text-muted">Text colour on the accent and link colours are adjusted automatically for contrast.</p>
      </div>
      <div>
        <label className="label" htmlFor="bot-origins">
          Allowed origins
        </label>
        <textarea
          className="input min-h-20 font-mono"
          id="bot-origins"
          name="origins"
          defaultValue={bot.allowedOrigins.join("\n")}
          aria-describedby="bot-origins-hint"
        />
        <p id="bot-origins-hint" className="mt-1 text-xs text-muted">
          One per line, like https://www.example.com. Sites not on this list (or the global env list) cannot load the widget.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <p aria-live="polite" className={`text-sm ${message?.ok ? "text-ok" : "text-danger"}`}>
          {message?.text}
        </p>
      </div>
    </form>
  );
}
