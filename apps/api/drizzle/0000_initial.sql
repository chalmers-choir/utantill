CREATE TYPE "public"."visibility" AS ENUM('public', 'members', 'editors');--> statement-breakpoint
CREATE TABLE "comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"song_id" text NOT NULL,
	"anchor" jsonb NOT NULL,
	"body" text NOT NULL,
	"author_id" text NOT NULL,
	"author_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setlist_songs" (
	"setlist_id" text NOT NULL,
	"song_id" text NOT NULL,
	"position" integer NOT NULL,
	"note" text,
	CONSTRAINT "setlist_songs_setlist_id_position_pk" PRIMARY KEY("setlist_id","position")
);
--> statement-breakpoint
CREATE TABLE "setlists" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"date" date,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "songs" (
	"id" text PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"visibility" "visibility" DEFAULT 'members' NOT NULL,
	"title" text NOT NULL,
	"composer" text DEFAULT '' NOT NULL,
	"score" jsonb NOT NULL,
	"assets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decisions" jsonb,
	"source_hash" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"hash" text PRIMARY KEY NOT NULL,
	"filename" text NOT NULL,
	"bytes" integer NOT NULL,
	"content_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "takes" (
	"id" serial PRIMARY KEY NOT NULL,
	"singer" text NOT NULL,
	"song_id" text NOT NULL,
	"voice" text NOT NULL,
	"client_id" text,
	"recorded" boolean NOT NULL,
	"seconds" integer NOT NULL,
	"accuracy" integer,
	"played_at" timestamp with time zone DEFAULT now() NOT NULL,
	"snapshot" jsonb,
	"segments" jsonb NOT NULL,
	"frames" "bytea" NOT NULL,
	CONSTRAINT "takes_upload" UNIQUE("singer","client_id")
);
--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_song_id_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setlist_songs" ADD CONSTRAINT "setlist_songs_setlist_id_setlists_id_fk" FOREIGN KEY ("setlist_id") REFERENCES "public"."setlists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setlist_songs" ADD CONSTRAINT "setlist_songs_song_id_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "songs" ADD CONSTRAINT "songs_source_hash_sources_hash_fk" FOREIGN KEY ("source_hash") REFERENCES "public"."sources"("hash") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comments_song" ON "comments" USING btree ("song_id","id");--> statement-breakpoint
CREATE INDEX "setlist_songs_song" ON "setlist_songs" USING btree ("song_id");--> statement-breakpoint
CREATE INDEX "setlists_date" ON "setlists" USING btree ("date");--> statement-breakpoint
CREATE INDEX "songs_source_hash" ON "songs" USING btree ("source_hash");--> statement-breakpoint
CREATE INDEX "takes_recorded_by_singer" ON "takes" USING btree ("singer","id" DESC NULLS LAST) WHERE "takes"."recorded";--> statement-breakpoint
CREATE INDEX "takes_song" ON "takes" USING btree ("song_id");