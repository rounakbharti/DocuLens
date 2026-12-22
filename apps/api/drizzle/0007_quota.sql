CREATE TABLE "ai_usage" (
	"day" date NOT NULL,
	"service" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"used_up" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ai_usage_day_service_pk" PRIMARY KEY("day","service")
);
--> statement-breakpoint
DROP INDEX "messages_user_id_index";--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN "waiting_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "answer_key" text;--> statement-breakpoint
CREATE INDEX "messages_user_id_answer_key_index" ON "messages" USING btree ("user_id","answer_key");