"use client";

import { BarChart3, FileText, Inbox, MessagesSquare, Send, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/admin", label: "Analytics", icon: BarChart3, exact: true },
  { href: "/admin/documents", label: "Documents", icon: FileText },
  { href: "/admin/conversations", label: "Conversations", icon: MessagesSquare },
  { href: "/admin/inbox", label: "Handoff inbox", icon: Inbox, badge: "tickets" as const },
  { href: "/admin/outbox", label: "Notification outbox", icon: Send },
  { href: "/admin/settings", label: "Widget and settings", icon: Settings },
];

export function AdminNav({ openTickets }: { openTickets: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin">
      {/* "relative" keeps the badge's screen-reader text inside the scroll area; without it the page grows sideways. */}
      <ul className="relative flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:pb-0">
        {items.map(({ href, label, icon: Icon, exact, badge }) => {
          const active = exact ? pathname === href : pathname.startsWith(href);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap ${
                  active ? "bg-accent-soft text-accent-text" : "text-text hover:bg-panel-2"
                }`}
              >
                <Icon aria-hidden="true" className="size-4" />
                {label}
                {badge === "tickets" && openTickets > 0 && (
                  <span className="ml-auto rounded-full bg-accent px-2 py-0.5 text-xs text-on-accent">
                    {openTickets}
                    <span className="sr-only"> open</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
