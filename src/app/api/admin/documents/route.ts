import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorMessage } from "@/lib/guard/logger";
import { DocumentTooLargeError } from "@/lib/ingest/service";
import { UnsupportedDocumentError } from "@/lib/ingest/extract";
import { BodyTooLargeError, errorJson, json, readBody } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILES = 25;

export async function GET(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { repo, ingestion, embedder } = await getContainer();
  return json({ documents: await repo.listDocuments(), pending: ingestion.pending, embedder: embedder.status() });
}

export async function POST(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { ingestion, config } = await getContainer();

  // Read at most what MAX_FILES full-size files plus multipart overhead can take, before parsing.
  const maxBody = Math.round(config.UPLOAD_MAX_MB * 1_000_000) * MAX_FILES + 1_000_000;
  let form: FormData;
  try {
    const bytes = await readBody(request, maxBody);
    form = await new Response(bytes, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return errorJson(413, "payload_too_large", `Upload at most ${MAX_FILES} files of up to ${config.UPLOAD_MAX_MB} MB each.`);
    }
    return errorJson(400, "bad_request", "Send the files as multipart/form-data in a field named 'files'.");
  }
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
  if (!files.length) return errorJson(400, "no_files", "Choose at least one file.");
  if (files.length > MAX_FILES) return errorJson(400, "too_many_files", `Upload at most ${MAX_FILES} files at once.`);

  const results = [];
  for (const file of files) {
    try {
      const { document, duplicate } = await ingestion.addFile({
        filename: file.name,
        mime: file.type || null,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      results.push({ filename: file.name, ok: true, duplicate, document });
    } catch (error) {
      const expected = error instanceof UnsupportedDocumentError || error instanceof DocumentTooLargeError;
      results.push({ filename: file.name, ok: false, error: expected ? errorMessage(error) : "Could not read the file." });
    }
  }
  const status = results.some((r) => r.ok) ? 202 : 400;
  return json({ results }, { status });
}
