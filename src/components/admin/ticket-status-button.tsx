"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { TicketStatus } from "@/lib/db/types";

export function TicketStatusButton({ id, status }: { id: string; status: TicketStatus }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const next: TicketStatus = status === "open" ? "closed" : "open";
  return (
    <button
      type="button"
      className={`btn btn-sm ${status === "open" ? "btn-primary" : ""}`}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await fetch(`/api/admin/tickets/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: next }),
        });
        setPending(false);
        router.refresh();
      }}
    >
      {status === "open" ? "Mark as resolved" : "Reopen"}
    </button>
  );
}
