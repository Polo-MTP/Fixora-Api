## Descripción de los cambios

<!-- Breve explicación de qué hace este PR y qué problema resuelve. Si depende de otro PR, di de cuál y en qué orden unirlos. -->

## Vinculación con Plane

Relacionado con la tarea: [API-XX](enlace-a-la-tarea-en-plane)

## Pruebas realizadas

<!-- Las llena quien abre el PR. -->

- [ ] Pruebas unitarias ejecutadas con éxito (`pnpm test`).
- [ ] Tipos, lint y formato sin errores (`pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm format:check`).
- [ ] Probado contra la base de datos local.
- [ ] Si cambia la base de datos: hay migración nueva en `database/migrations` y su registro en `meta/_journal.json`.
- [ ] Si cambia un endpoint: está actualizado `docs/openapi.yaml`.

## Capturas / videos (opcional)

<!-- Muestra los cambios de UI/UX, si aplica. -->

## Checklist de revisión

<!-- Lo llena quien revisa, antes de aprobar. Políticas completas: https://github.com/Polo-MTP/Fixora-Documentacion/blob/main/Unidad%203/Pol%C3%ADticas%20de%20pull%20request.md -->

- [ ] El cambio hace lo que pide la tarea de Plane, sin cosas de más.
- [ ] Las revisiones automáticas están en verde.
- [ ] Si hay migración, se puede aplicar sobre los datos que ya existen sin perderlos.
- [ ] Hay pruebas nuevas o actualizadas para lo que cambió, o el PR explica por qué no aplican.
- [ ] No hay contraseñas, llaves ni tokens en el código, y no quedaron logs de depuración.
- [ ] Los nombres y comentarios se entienden.
- [ ] Si hubo conflictos, se resolvieron como dicen las políticas y se volvieron a correr las pruebas.
