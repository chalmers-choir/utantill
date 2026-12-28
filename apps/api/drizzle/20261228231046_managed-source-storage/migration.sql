-- Discard old source archive references and metadata, not canonical songs or takes.
UPDATE "songs" SET "source_hash" = NULL WHERE "source_hash" IS NOT NULL;
--> statement-breakpoint
DELETE FROM "sources";
--> statement-breakpoint
CREATE TABLE "storage_file" (
	"id" uuid PRIMARY KEY,
	"digest" text NOT NULL,
	"delete_after" timestamp with time zone,
	"live_id" uuid GENERATED ALWAYS AS (case when delete_after is null then id end) STORED UNIQUE,
	"retry_after" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "file_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_file_id_key" UNIQUE("file_id");--> statement-breakpoint
CREATE INDEX "storage_file_due" ON "storage_file" ("delete_after") WHERE "delete_after" is not null;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");