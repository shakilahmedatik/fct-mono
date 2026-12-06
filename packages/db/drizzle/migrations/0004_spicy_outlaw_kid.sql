CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text,
	"actor_email" text,
	"actor_role" text,
	"category" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"summary" text NOT NULL,
	"metadata" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "delivery_attempt" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preference" ALTER COLUMN "email_digest" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "delivery_attempt" ADD COLUMN "subscriber_id" text;--> statement-breakpoint
ALTER TABLE "delivery_attempt" ADD COLUMN "recipient_email" text;--> statement-breakpoint
ALTER TABLE "user_preference" ADD COLUMN "email_unsubscribe_token" text;--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_log_category_idx" ON "audit_log" USING btree ("category");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action");--> statement-breakpoint
CREATE INDEX "audit_log_actor_id_idx" ON "audit_log" USING btree ("actor_id");--> statement-breakpoint
ALTER TABLE "delivery_attempt" ADD CONSTRAINT "delivery_attempt_subscriber_id_newsletter_subscriber_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."newsletter_subscriber"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_attempt_digest_subscriber_channel_idx" ON "delivery_attempt" USING btree ("digest_id","subscriber_id","channel");--> statement-breakpoint
CREATE INDEX "delivery_attempt_digest_id_idx" ON "delivery_attempt" USING btree ("digest_id");--> statement-breakpoint
CREATE INDEX "delivery_attempt_subscriber_id_idx" ON "delivery_attempt" USING btree ("subscriber_id");--> statement-breakpoint
CREATE INDEX "delivery_attempt_created_at_idx" ON "delivery_attempt" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "user_preference" ADD CONSTRAINT "user_preference_email_unsubscribe_token_unique" UNIQUE("email_unsubscribe_token");