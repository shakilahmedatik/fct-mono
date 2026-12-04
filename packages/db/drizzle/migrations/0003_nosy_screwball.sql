CREATE TABLE "delivery_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"digest_id" text NOT NULL,
	"user_id" text NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"message_id" text,
	"error_message" text,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "delivery_attempt" ADD CONSTRAINT "delivery_attempt_digest_id_digest_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."digest"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attempt" ADD CONSTRAINT "delivery_attempt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_attempt_digest_user_channel_idx" ON "delivery_attempt" USING btree ("digest_id","user_id","channel");--> statement-breakpoint
CREATE INDEX "delivery_attempt_user_id_idx" ON "delivery_attempt" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "delivery_attempt_status_idx" ON "delivery_attempt" USING btree ("status");