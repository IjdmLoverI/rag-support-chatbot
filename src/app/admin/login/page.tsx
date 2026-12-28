import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { LoginForm } from "@/components/admin/login-form";
import { publishedSecretsExposed } from "@/lib/auth/demo-secrets";
import { getAdminSession } from "@/lib/auth/guard";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { getContainer } from "@/lib/container";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin sign-in" };

export default async function LoginPage() {
  if (await getAdminSession()) redirect("/admin");
  const { config } = await getContainer();
  const configured = Boolean(config.ADMIN_EMAIL && config.ADMIN_PASSWORD);
  // Only on localhost or a read-only public demo: anywhere else the published password is refused.
  const demo =
    config.ADMIN_EMAIL && config.ADMIN_PASSWORD === EXAMPLE_ADMIN_PASSWORD && !publishedSecretsExposed(config, await headers())
      ? { email: config.ADMIN_EMAIL, password: config.ADMIN_PASSWORD }
      : undefined;
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2 text-lg font-extrabold">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-accent text-on-accent">
            <MessagesSquare className="size-5" />
          </span>
          Support Assistant
        </div>
        <div className="card p-6">
          <h1 className="text-xl font-bold">Sign in to the admin</h1>
          {demo && <p className="mt-1 text-sm text-muted">This is a demo: the sign-in details are filled in for you.</p>}
          {configured ? (
            <LoginForm demo={demo} />
          ) : (
            <p role="alert" className="mt-4 rounded-lg bg-warn-soft p-3 text-sm text-warn">
              Set ADMIN_EMAIL and ADMIN_PASSWORD in <code className="font-mono">.env</code> and restart the server.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
