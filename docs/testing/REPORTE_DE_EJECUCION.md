# Reporte de ejecución · Fixora API

## Estado vigente

El workflow de pruebas está implementado en `.github/workflows/tests.yml`, pero todavía necesita ejecutarse en GitHub Actions para producir evidencia posterior a los cambios H-01, H-02 y H-03. No se ejecutó la suite local durante esta implementación.

La evidencia versionada en `evidencias/` tiene fecha de modificación **4 de diciembre de 2026**. Por tanto, no debe presentarse como validación de la versión actual. Los jobs de CI guardarán preparación de base, logs de suites, build, cobertura y arranque live como artifacts por 30 días; enlaza aquí o en la entrega el run aprobado más reciente cuando exista.

## Última evidencia versionada

| Suite | Tests | Aprobados | Fallidos | Pendientes (`todo`) | Archivo |
|---|---:|---:|---:|---:|---|
| Unitarias | 588 | 587 | 0 | 1 (H-01) | `evidencias/resultado-unit.txt` |
| Integración simulada | 23 | 23 | 0 | 0 | `evidencias/resultado-integracion.txt` |
| Funcionales simuladas | 10 | 10 | 0 | 0 | `evidencias/resultado-funcional.txt` |
| Seguridad | 179 | 178 | 0 | 1 (H-02) | `evidencias/resultado-seguridad.txt` |

Los XML JUnit de las mismas suites y el reporte V8 están en `evidencias/`. La cobertura histórica fue **47.86 % de líneas, 79.48 % de ramas y 43.85 % de funciones** a nivel global. Los módulos prioritarios de autenticación y middleware sí superaban los umbrales del plan en ese reporte: `auth.service` 98.73 % líneas / 90.48 % ramas; `auth.middleware` 96.57 % / 97.30 %; `role.middleware` y `app-error` 100 %; `error.middleware` 100 % / 90 %; `security.middleware` 100 % / 96.30 %; `rate-limit.middleware` 96.46 % / 90 %.

## Ejecuciones posteriores compartidas

En la conversación se compartieron ejecuciones más recientes, todavía anteriores a las correcciones correspondientes:

- Unitarias: 622 tests, 621 aprobados, 0 fallidos y 1 `todo` (H-01).
- Seguridad: 179 tests, 178 aprobados, 0 fallidos y 1 `todo` (H-02).

Después se corrigieron las validaciones de fecha e ID, se activaron ambas pruebas y se retiraron los logs que exponían el cuerpo de usuarios de prueba. **No hay una reejecución registrada que confirme estas correcciones.** El primer run del workflow debe comprobarlas; el pipeline ahora falla si queda alguna prueba `todo`.

## Alcance comprobado y pendiente

- `tests/integration/` recorre HTTP, Express, controladores y servicios, pero usa un simulador de PostgreSQL/Redis. No demuestra SQL ejecutado en un motor real.
- `tests/functional/` cubre recorridos de login, renovación, cierre, recuperación y autorización con BD, Redis y correo simulados.
- `tests/e2e-live/` contiene 8 recorridos configurados para API, PostgreSQL y Redis reales. No se encontró un reporte histórico de su ejecución; el nuevo job `e2e-live` los ejecutará en CI.
- El repositorio no contiene frontend, por lo que las pruebas de interfaz ni el flujo del cliente real no están cubiertos aquí.
- El workflow genera evidencia para builds futuros; hasta que termine su primera ejecución, CI no puede considerarse verificado.

## Registro de hallazgos

| ID | Estado de implementación | Verificación pendiente |
|---|---|---|
| H-01 | Rechazo de fecha de nacimiento futura implementado; prueba activa. | Suite unitaria en CI. |
| H-02 | Validación de ID de sucursal implementada; prueba activa. | Suite de seguridad en CI. |
| H-03 | Se eliminaron logs del cuerpo de petición en el controlador de usuarios de prueba; se añadió la prueba `SEG-AUT-17`. | Suite de seguridad en CI. |
