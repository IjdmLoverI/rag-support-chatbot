import { MessagesSquare } from "lucide-react";
import Link from "next/link";
import { AdminNav } from "@/components/admin/nav";
import { LogoutButton } from "@/components/admin/logout-button";
import { adminPageContainer, requireAdminPage } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdminPage();
  const { config, provider, repo } = await adminPageContainer();
  const openTickets = (await repo.listTickets("open")).length;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="border-b border-line bg-panel lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-2 px-4 py-4 lg:px-5">
          <Link href="/" className="flex items-center gap-2 font-extrabold">
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-accent text-on-accent">
              <MessagesSquare className="size-5" />
            </span>
            Support Assistant
          </Link>
        </div>
        <AdminNav openTickets={openTickets} />
        <div className="hidden px-5 pt-6 text-xs text-muted lg:block">
          <p className="font-semibold text-text">Answering mode</p>
          <p className="mt-1">{provider.label}</p>
          <p className="mt-4 truncate" title={session.sub}>
            Signed in as {session.sub}
          </p>
          <div className="mt-2">
            <LogoutButton />
          </div>
        </div>
      </aside>
      <div className="min-w-0">
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
          {config.PUBLIC_DEMO && (
            <p className="mb-5 rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
              Public demo: look around, but changes are switched off. Visitors&apos; contact details are masked before they are
              saved, and everything resets every {config.DEMO_RESET_HOURS} hours.
            </p>
          )}
          {children}
        </main>
        <div className="px-4 pb-6 lg:hidden">
          <LogoutButton />
        </div>
      </div>
    </div>
  );
}
