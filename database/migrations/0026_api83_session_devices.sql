-- API-83: de qué dispositivo es cada sesión y cuándo se usó por última vez, para que el usuario
-- vea sus sesiones activas y pueda cerrar las de otros dispositivos.
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "device_name" varchar(120);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "user_agent" varchar(255);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "ip_address" varchar(64);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "last_used_at" timestamp DEFAULT now() NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_user_active_idx" ON "sessions" USING btree ("user_id", "revoked");
