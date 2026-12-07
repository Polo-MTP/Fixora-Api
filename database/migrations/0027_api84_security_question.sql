-- API-84: pregunta secreta para recuperar la contraseña sin el correo. Una por cuenta; la
-- respuesta se guarda con bcrypt y los intentos fallidos bloquean la recuperación 15 minutos.
CREATE TABLE IF NOT EXISTS "security_questions" (
  "user_id" bigint PRIMARY KEY NOT NULL REFERENCES "users"("UniqueID"),
  "question" varchar(40) NOT NULL,
  "answer_hash" varchar(100) NOT NULL,
  "failed_attempts" integer DEFAULT 0 NOT NULL,
  "locked_until" timestamp,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
