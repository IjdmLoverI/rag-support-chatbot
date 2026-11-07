import type { Metadata } from "next";
import { DocumentsManager } from "@/components/admin/documents-manager";
import { PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Documents" };

export default async function DocumentsPage() {
  const { repo, embedder, config } = await adminPageContainer();
  const documents = await repo.listDocuments();
  return (
    <>
      <PageHeader
        title="Documents"
        description="Everything the assistant can quote. Uploads are extracted, split by headings and embedded in the background."
      />
      <DocumentsManager
        initialDocuments={documents}
        initialEmbedder={embedder.status()}
        maxUploadMb={config.UPLOAD_MAX_MB}
      />
    </>
  );
}
