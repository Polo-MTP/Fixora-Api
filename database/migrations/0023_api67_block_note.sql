-- API-67: el técnico escribe el motivo de un bloqueo de su agenda con sus palabras («Comida»,
-- «Junta con proveedores»). `reason` se queda para los bloqueos que ya existen y como respaldo.
ALTER TABLE "schedule_blocks" ADD COLUMN IF NOT EXISTS "note" varchar(80);
