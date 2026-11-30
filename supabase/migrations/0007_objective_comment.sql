CREATE TABLE "objective_comment" (
	"id" text PRIMARY KEY NOT NULL,
	"objective_id" text NOT NULL,
	"body" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp,
	CONSTRAINT "objective_comment_resolved_pair" CHECK (("objective_comment"."resolved_by" IS NULL) = ("objective_comment"."resolved_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "objective_comment" ADD CONSTRAINT "objective_comment_objective_id_objective_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."objective"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_comment" ADD CONSTRAINT "objective_comment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_comment" ADD CONSTRAINT "objective_comment_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "objective_comment_objectiveId_createdAt_idx" ON "objective_comment" USING btree ("objective_id","created_at");