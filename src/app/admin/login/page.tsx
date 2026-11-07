import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { LoginForm } from "@/components/admin/login-form";
import { getAdminSession } from "@/lib/auth/guard";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { getContainer } from "@/lib/container";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin sign-in" };

export default async function LoginPage() {
  if (await getAdminSession()) redirect("/admin");
  const { config } = await getContainer();
  const configured = Boolean(config.ADMIN_EMAIL && config.ADMIN_PASSWORD);
  // Only true on a local instance: a public production deployment refuses the demo password.
  const demoCredentials = config.ADMIN_PASSWORD === EXAMPLE_ADMIN_PASSWORD;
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
          {demoCredentials && (
            <p className="mt-1 text-sm text-muted">
              Demo credentials live in <code className="font-mono">.env.example</code>.
            </p>
          )}
          {configured ? (
            <LoginForm />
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
