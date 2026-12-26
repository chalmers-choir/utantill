CREATE TABLE "auth_login_uses" (
	"digest" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_logout_events" (
	"digest" text PRIMARY KEY,
	"issuer" text NOT NULL,
	"subject" text,
	"sid" text,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"digest" text PRIMARY KEY,
	"singer" text NOT NULL,
	"can_edit" boolean NOT NULL,
	"name" text NOT NULL,
	"issuer" text,
	"subject" text,
	"sid" text,
	"auth_started_at" timestamp with time zone NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "auth_login_uses_expiry" ON "auth_login_uses" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_logout_events_expiry" ON "auth_logout_events" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_logout_events_issuer" ON "auth_logout_events" ("issuer");--> statement-breakpoint
CREATE INDEX "auth_sessions_expiry" ON "auth_sessions" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_subject" ON "auth_sessions" ("issuer","subject");--> statement-breakpoint
CREATE INDEX "auth_sessions_sid" ON "auth_sessions" ("issuer","sid");