-- API-85: verificación en dos pasos con app autenticadora (TOTP). El secreto se guarda cifrado con
-- DATA_ENCRYPTION_KEY; los códigos de respaldo, como hash SHA-256 y de un solo uso.
CREATE TABLE IF NOT EXISTS "user_mfa" (
  "user_id" bigint PRIMARY KEY NOT NULL REFERENCES "users"("UniqueID"),
  "secret" text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "last_used_step" bigint,
  "enabled_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mfa_recovery_codes" (
  "UniqueID" bigserial PRIMARY KEY NOT NULL,
  "user_id" bigint NOT NULL REFERENCES "users"("UniqueID"),
  "code_hash" varchar(64) NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mfa_recovery_codes_user_idx" ON "mfa_recovery_codes" USING btree ("user_id");
