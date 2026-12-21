"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { send } from "@/components/admin/send";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={async () => {
        await send("/api/admin/logout", { method: "POST" });
        router.replace("/admin/login");
        router.refresh();
      }}
    >
      <LogOut aria-hidden="true" className="size-4" /> Sign out
    </button>
  );
}
