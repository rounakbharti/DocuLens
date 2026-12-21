ALTER TABLE "chunks" ADD COLUMN "page_offsets" jsonb;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "position" integer DEFAULT 1 NOT NULL;