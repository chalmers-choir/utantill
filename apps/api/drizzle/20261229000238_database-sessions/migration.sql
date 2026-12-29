CREATE TABLE "consumed_logins" (
	"digest" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_digest" text PRIMARY KEY,
	"singer" text NOT NULL,
	"can_edit" boolean NOT NULL,
	"name" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consumed_logins_expires_at" ON "consumed_logins" ("expires_at");--> statement-breakpoint
CREATE INDEX "sessions_expires_at" ON "sessions" ("expires_at");