import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Support Assistant: RAG chatbot demo",
    template: "%s | Support Assistant",
  },
  description:
    "Self-hostable AI support assistant that answers from your help-centre documents with citations, embeds with one script tag and hands off to a person.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-bg text-text">{children}</body>
    </html>
  );
}
