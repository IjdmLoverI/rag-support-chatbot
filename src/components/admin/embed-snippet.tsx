"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function EmbedSnippet({ appUrl, botId, color }: { appUrl: string; botId: string; color: string }) {
  const [copied, setCopied] = useState(false);
  const snippet = `<script src="${appUrl}/widget.js"
  data-bot-id="${botId}"
  data-color="${color}"
  data-position="right"
  data-greeting="Hi! Ask me anything about our products and policies."
  defer></script>`;
  return (
    <div>
      <pre tabIndex={0} role="region" aria-label="Embed code" className="overflow-x-auto rounded-lg bg-panel-2 p-3 font-mono text-xs leading-relaxed">
        <code>{snippet}</code>
      </pre>
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          className="btn btn-sm whitespace-nowrap"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(snippet);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
          {copied ? "Copied" : "Copy snippet"}
        </button>
        <span className="text-xs text-muted">
          Optional: <code className="font-mono">data-mode=&quot;inline&quot; data-target=&quot;#help&quot;</code>,{" "}
          <code className="font-mono">data-suggestions=&quot;A|B|C&quot;</code>
        </span>
      </div>
    </div>
  );
}
