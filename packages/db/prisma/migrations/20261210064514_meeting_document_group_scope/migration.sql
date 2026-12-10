-- Scope meeting documents + labels per surface: '' = the board-curated Library (unchanged), a group
-- key = that group's "Documents" (uploaded by its members). Existing rows default to '' (Library).

-- AlterTable
ALTER TABLE "meeting_document" ADD COLUMN "group_key" TEXT NOT NULL DEFAULT '';
ALTER TABLE "meeting_label" ADD COLUMN "group_key" TEXT NOT NULL DEFAULT '';

-- Labels are now unique per (scope, name), not globally by name.
DROP INDEX "meeting_label_name_key";
CREATE UNIQUE INDEX "meeting_label_group_key_name_key" ON "meeting_label"("group_key", "name");

-- Reader lists are always filtered by scope, so lead the indexes with group_key.
DROP INDEX "meeting_document_doc_type_created_at_idx";
DROP INDEX "meeting_document_created_at_idx";
CREATE INDEX "meeting_document_group_key_created_at_idx" ON "meeting_document"("group_key", "created_at" DESC);
CREATE INDEX "meeting_document_group_key_doc_type_created_at_idx" ON "meeting_document"("group_key", "doc_type", "created_at" DESC);
