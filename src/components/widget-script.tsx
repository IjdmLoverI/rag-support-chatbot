import Script from "next/script";

interface WidgetScriptProps {
  botId: string;
  inlineTarget?: string;
  suggestions?: string[];
}

/** Loads the same embeddable widget the customer site uses, from this app's origin. */
export function WidgetScript({ botId, inlineTarget, suggestions = [] }: WidgetScriptProps) {
  return (
    <Script
      src="/widget.js"
      strategy="afterInteractive"
      data-bot-id={botId}
      data-mode={inlineTarget ? "inline" : "floating"}
      data-target={inlineTarget}
      data-suggestions={suggestions.join("|") || undefined}
    />
  );
}
