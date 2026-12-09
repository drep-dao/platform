-- Meeting notes & documents — a board-curated document library (meeting notes, minutes, reports,
-- policies…) that everyone reads. Content is files/links (reusing the attachment ingestion, incl.
-- Google Docs/Drive) plus an optional note body. No vote/hash/lifecycle — just a tagged library.

-- CreateTable
CREATE TABLE "meeting_document" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "doc_type" TEXT NOT NULL DEFAULT 'MEETING_NOTES',
    "body_md" TEXT NOT NULL DEFAULT '',
    "display_files_inline" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_document_attachment" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "title" TEXT,
    "source_url" TEXT,
    "file_name" TEXT,
    "mime_type" TEXT,
    "file_data_url" TEXT,
    "extracted_text" TEXT NOT NULL DEFAULT '',
    "sort_idx" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_document_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_label" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'neutral',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_label_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_document_label_link" (
    "document_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,

    CONSTRAINT "meeting_document_label_link_pkey" PRIMARY KEY ("document_id", "label_id")
);

-- CreateIndex
CREATE INDEX "meeting_document_doc_type_created_at_idx" ON "meeting_document"("doc_type", "created_at" DESC);

-- CreateIndex
CREATE INDEX "meeting_document_created_at_idx" ON "meeting_document"("created_at" DESC);

-- CreateIndex
CREATE INDEX "meeting_document_attachment_document_id_sort_idx_idx" ON "meeting_document_attachment"("document_id", "sort_idx");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_label_name_key" ON "meeting_label"("name");

-- CreateIndex
CREATE INDEX "meeting_document_label_link_label_id_idx" ON "meeting_document_label_link"("label_id");

-- AddForeignKey
ALTER TABLE "meeting_document_attachment" ADD CONSTRAINT "meeting_document_attachment_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "meeting_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_document_label_link" ADD CONSTRAINT "meeting_document_label_link_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "meeting_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_document_label_link" ADD CONSTRAINT "meeting_document_label_link_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "meeting_label"("id") ON DELETE CASCADE ON UPDATE CASCADE;
