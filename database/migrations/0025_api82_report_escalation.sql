-- API-82: Soporte puede escalar un reporte a Administración. "responsible" dice qué área lo
-- atiende; escalated_at y escalated_by guardan cuándo y quién lo escaló.
DO $$ BEGIN
  CREATE TYPE "public"."report_responsible" AS ENUM('soporte', 'administrador');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TYPE "public"."report_event_type" ADD VALUE IF NOT EXISTS 'escalamiento';
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN IF NOT EXISTS "responsible" "report_responsible" DEFAULT 'soporte' NOT NULL;
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN IF NOT EXISTS "escalated_at" timestamp;
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN IF NOT EXISTS "escalated_by" bigint REFERENCES "users"("UniqueID");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reports_responsible_status_idx" ON "reports" USING btree ("responsible", "status");
