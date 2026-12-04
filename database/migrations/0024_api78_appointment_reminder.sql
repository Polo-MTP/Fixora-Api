-- API-78: cuándo se mandó el recordatorio de una cita (una hora antes). Sirve para mandarlo una
-- sola vez aunque el worker revise cada minuto o se reinicie la API.
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "reminder_sent_at" timestamp;
