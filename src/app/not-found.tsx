import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <h1 className="text-2xl font-bold">This page does not exist</h1>
      <p className="mt-2 text-muted">The link may be old, or the document it points to was deleted.</p>
      <Link href="/" className="btn mt-6">
        Go to the start page
      </Link>
    </main>
  );
}
