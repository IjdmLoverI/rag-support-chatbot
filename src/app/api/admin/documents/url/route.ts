import { z } from "zod";
import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorMessage } from "@/lib/guard/logger";
import { UnsupportedDocumentError } from "@/lib/ingest/extract";
import { UrlFetchError } from "@/lib/ingest/fetch-url";
import { DocumentTooLargeError } from "@/lib/ingest/service";
import { errorJson, json, readJson } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ url: z.string().trim().min(8).max(2000) });

export async function POST(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { ingestion } = await getContainer();

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch {
    return errorJson(400, "bad_request", "Expected { url }.");
  }

  try {
    const { document, duplicate } = await ingestion.addUrl(body.url);
    return json({ ok: true, duplicate, document }, { status: 202 });
  } catch (error) {
    if (
      error instanceof UrlFetchError ||
      error instanceof UnsupportedDocumentError ||
      error instanceof DocumentTooLargeError
    ) {
      return errorJson(422, "fetch_failed", errorMessage(error));
    }
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return errorJson(504, "timeout", "The page took too long to respond.");
    }
    return errorJson(502, "fetch_failed", "The page could not be fetched.");
  }
}
