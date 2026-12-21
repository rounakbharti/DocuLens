ALTER TABLE "citations" ALTER COLUMN "document_title" DROP NOT NULL;--> statement-breakpoint
-- Documents deleted before this change left their title behind.
UPDATE "citations" SET "document_title" = NULL, "cited_text" = NULL WHERE "document_id" IS NULL;
