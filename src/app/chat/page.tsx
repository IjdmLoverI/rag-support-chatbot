import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { WidgetScript } from "@/components/widget-script";
import { getContainer } from "@/lib/container";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat" };

/** Full-page hosted chat: the embeddable widget in inline mode, for sharing a direct link. */
export default async function ChatPage() {
  const { config, repo } = await getContainer();
  const bot = await repo.getBot(config.BOT_ID);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-4">
        <Link href="/" className="btn btn-sm" aria-label="Back to the overview">
          <ArrowLeft aria-hidden="true" className="size-4" /> Overview
        </Link>
        <h1 className="text-lg font-bold">{bot?.companyName ?? config.COMPANY_NAME} help chat</h1>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6">
        <div id="chat-root" className="h-[min(760px,calc(100vh-120px))] min-h-[520px]" />
        <noscript>The chat needs JavaScript.</noscript>
      </main>
      <WidgetScript
        botId={config.BOT_ID}
        inlineTarget="#chat-root"
        suggestions={["How long does a full charge take?", "Can I take the battery on a plane?", "My display shows E04"]}
      />
    </div>
  );
}
