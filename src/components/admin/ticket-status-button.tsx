"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/components/admin/send";
import type { TicketStatus } from "@/lib/db/types";

export function TicketStatusButton({ id, status }: { id: string; status: TicketStatus }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next: TicketStatus = status === "open" ? "closed" : "open";

  async function change() {
    setPending(true);
    const result = await send(`/api/admin/tickets/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    setError(result.ok ? null : result.message);
    setPending(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className={`btn btn-sm ${status === "open" ? "btn-primary" : ""}`} disabled={pending} onClick={() => void change()}>
        {status === "open" ? "Mark as resolved" : "Reopen"}
      </button>
      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}
