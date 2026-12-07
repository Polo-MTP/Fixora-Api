# Plan de pruebas · Fixora API

| | |
|---|---|
| **Sistema** | Fixora API (Express 5 + TypeScript, Drizzle ORM, PostgreSQL, Redis) |
| **Versión del plan** | 1.1 · 7 de diciembre de 2026 |
| **Estado** | Vigente. El workflow configurado ejecuta las suites en cada push y pull request; los resultados quedan como artifacts. |

## 1. Objetivos

1. Comprobar que la autenticación (inicio de sesión, renovación, cierre de sesión, bloqueo por intentos, registro y recuperación de contraseña) funciona y no se puede eludir.
2. Comprobar que cada ruta exige la sesión y el rol que le corresponden (control de acceso).
3. Detectar regresiones al agregar tareas nuevas (API-XX) mediante una suite automática que corre en segundos y sin infraestructura.
4. Dejar evidencia verificable (reportes, cobertura) y casos de prueba trazables.
5. Documentar los hallazgos de seguridad y su estado.

## 2. Alcance

**Dentro del alcance**

- Autenticación y sesiones (`auth.service`, `auth.middleware`, `role.middleware`, rutas `/api/auth/*`).
- Recuperación de contraseña (Redis + correo + PostgreSQL) y registro/verificación de correo.
- Protección de rutas: las ≈108 operaciones protegidas del contrato `docs/openapi.yaml`.
- Manejo de errores, límites de peticiones, cabeceras de seguridad, CORS, configuración de producción.
- Lógica de negocio con pruebas existentes (agenda, pagos, ajustes de precio, reportes, sanciones, búsqueda, etc.).

**Fuera del alcance (limitaciones declaradas)**

- **Frontend:** el repositorio solo contiene la API; no hay aplicación web o móvil que probar. La integración «frontend ↔ backend ↔ BD» se prueba desde el lado del cliente HTTP (mismas peticiones que haría la app) contra la API real. Las pruebas de interfaz (Cypress/Playwright/Detox) quedan para el repositorio del frontend.
- **Pruebas de carga y rendimiento**, **pentest externo** y **WebSocket** (`/ws`) no están cubiertas por esta fase.
- Servicios externos reales (Resend, Firebase, OSRM): se simulan.

## 3. Tipos de prueba y estrategia

| Tipo | Qué verifica | Dónde vive | Infraestructura |
|---|---|---|---|
| **Unitarias** | Funciones, servicios, middlewares y reglas aisladas | `src/**/__tests__/*.test.ts` | Ninguna (BD y Redis simulados) |
| **Integración simulada** | Petición HTTP → Express → controlador → servicio; verifica las operaciones solicitadas a la capa de persistencia | `tests/integration/` | BD y Redis simulados |
| **Funcionales / E2E simuladas** | Recorridos completos de autenticación, recuperación y autorización con estado compartido entre peticiones | `tests/functional/` | BD, Redis y correo simulados |
| **E2E en vivo** | Recorridos HTTP contra la API con PostgreSQL y Redis reales | `tests/e2e-live/` | PostgreSQL + Redis + API; CI usa servicios aislados |
| **Seguridad** | Autenticación, autorización, inyecciones, XSS, CSRF, CORS, cabeceras, fuerza bruta, producción | `tests/security/` | Ninguna |

**Cómo se simulan la base de datos y Redis.** `tests/helpers/fake-db.ts` sustituye los métodos `select/insert/update/delete/transaction` del `db` real: el código de servicios, middlewares y controladores se ejecuta sin modificar; solo cambia lo que devuelve el motor SQL. `tests/helpers/auth-world.ts` mantiene usuarios y sesiones en memoria con la misma lógica que las consultas reales (sesión vigente = no revocada y no vencida, rotación condicionada al hash, etc.), de modo que lo que escribe el login lo lee la petición siguiente. `fake-redis.ts` y `mail.ts` hacen lo propio con Redis y con el correo (se captura el mensaje y se lee el código de 6 dígitos).

Las pruebas unitarias, de integración simulada y funcionales validan la **lógica de la aplicación**, no el SQL ni las respuestas reales del motor. CI aplica las migraciones en PostgreSQL limpio y ejecuta `tests/e2e-live` contra la API conectada a PostgreSQL y Redis reales. Esto no sustituye pruebas live de cada módulo de negocio.

**Aplicación bajo prueba.** Se extrajo `createApp()` a `src/create-app.ts`; `src/app.ts` la usa y solo agrega el arranque (puerto, WebSocket, workers). Así las pruebas ejercitan exactamente la misma configuración que producción.

## 4. Criterios de aceptación

| Criterio | Umbral |
|---|---|
| Pruebas automáticas (unitarias, integración, funcionales, seguridad) | 100 % aprobadas y sin `todo`; hallazgos abiertos deben estar documentados y ninguno puede ser de severidad alta |
| Cobertura de líneas en módulos de autenticación y seguridad (`auth.service`, `auth.middleware`, `role.middleware`, `error.middleware`, `security.middleware`, `rate-limit.middleware`, `app-error`) | ≥ 90 % |
| Cobertura de ramas en esos mismos módulos | ≥ 85 % |
| Rutas protegidas del contrato sin token | 100 % responden 401 |
| Defectos de severidad alta o crítica abiertos | 0 al cerrar el sprint |
| Cada tarea nueva (API-XX) | Al menos pruebas unitarias de sus reglas y un caso en `CASOS_DE_PRUEBA.md` si cambia un flujo de usuario |
| Pipeline de pruebas | Build y todas las suites correctas; cero pruebas `todo`; evidencias guardadas como artifacts |
| E2E en vivo | Migraciones y seed completan; API responde; suite live termina sin fallos ni omisiones |

## 5. Herramientas

| Herramienta | Uso |
|---|---|
| `node:test` + `node:assert` (ya usado en el proyecto) | Ejecutor y aserciones |
| `tsx` | Ejecutar TypeScript (scripts de `package.json`) |
| `fetch` nativo + `createApp()` | Cliente HTTP contra la API real en un puerto efímero |
| Cobertura V8 de Node (`--experimental-test-coverage`) | Reporte histórico `lcov`; el workflow guarda el resumen de cobertura y verifica umbrales críticos |
| Reporteros `spec` y `junit` | Evidencia legible y XML para CI |
| `jsonwebtoken`, `bcryptjs` | Fabricar y verificar tokens/contraseñas en los casos de seguridad |
| `docs/openapi.yaml` | Fuente del contrato para las pruebas de rutas protegidas |
| GitHub Actions (`.github/workflows/tests.yml`) | Configurado para ejecutar build y suites en push/PR; prepara PostgreSQL/Redis; guarda logs y cobertura como artifacts por 30 días |

## 6. Entorno de pruebas

- Node.js ≥ 22 y pnpm. `tests/helpers/test-env.ts` fija secretos, URLs y `NODE_ENV=test`; no depende del `.env` de quien ejecuta.
- La BD y Redis apuntan a un puerto cerrado: si una prueba olvida simular una consulta, falla al instante en lugar de tocar una base real.
- `TRUST_PROXY=1` en pruebas: cada petición usa su propia IP (`X-Forwarded-For`) para que el límite de peticiones no se contamine entre pruebas.
- E2E en vivo: `docker compose up -d redis`, PostgreSQL con migraciones, `pnpm dev` y `E2E_BASE_URL=http://localhost:3000`.
- CI usa PostgreSQL 16 y Redis 8 efímeros, ejecuta `pnpm db:migrate` y `pnpm db:seed`; el job live inicia la API sin depender de credenciales externas de Resend.

## 7. Ejecución

```bash
pnpm test               # unitarias (script existente)
pnpm test:integration   # HTTP + capa de BD
pnpm test:functional    # recorridos E2E
pnpm test:security      # seguridad
pnpm test:all           # todo lo anterior
pnpm test:coverage      # todo + cobertura
E2E_BASE_URL=http://localhost:3000 pnpm test:e2e:live   # contra API real
```

El workflow `.github/workflows/tests.yml` ejecuta automáticamente build, cada suite, cobertura y E2E live en pushes, pull requests y ejecuciones manuales. Guarda logs por suite, build, coverage y API como artifacts `fixora-test-reports-*` y `fixora-live-e2e-*` por 30 días. El pipeline falla ante una suite fallida o pruebas pendientes (`todo`).

Siete archivos de pruebas **anteriores** necesitan PostgreSQL real (`observers`, `debt-reminder-manual`, `device-token-and-fcm`, `income`, `payment`, `price-adjustment`, `service-request-dispatch-summary`); con la base levantada corren como siempre. Sin base fallan por `ECONNREFUSED`, no por la lógica.

## 8. Responsables

Los responsables se asignan por función porque el repositorio no define nombres individuales. El equipo puede vincular estos roles a CODEOWNERS o a sus responsables de Plane.

| Rol | Responsabilidad | Responsable |
|---|---|---|
| Desarrollador/a de la tarea | Escribe y mantiene pruebas unitarias de su API-XX | Responsable de la tarea en Plane |
| Líder técnico | Revisa PR y resultados de CI; valida criterios de aceptación | Líder técnico del equipo API |
| QA / seguridad | Mantiene `tests/security`, casos, plan y hallazgos | Responsable QA/seguridad del equipo |
| DevOps | Mantiene el workflow y servicios de CI | Responsable DevOps del proyecto |

## 9. Gestión de hallazgos

Un defecto confirmado se registra con ID `H-nn` en [`REPORTE_DE_EJECUCION.md`](REPORTE_DE_EJECUCION.md). Las pruebas pendientes (`todo`) hacen fallar el pipeline hasta resolverse o contar con una excepción documentada y aprobada. Al corregir un hallazgo se elimina el `todo` y se confirma en un run de CI aprobado.

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| La BD simulada no detecta errores de SQL o de esquema | Migraciones y suite `e2e-live` sobre PostgreSQL limpio en CI; los módulos restantes requieren cobertura live propia |
| Cambia la forma de una consulta y el simulador no la reconoce | `auth-world.ts` distingue las consultas por tabla y columnas; un cambio hace fallar la prueba de forma visible |
| Cobertura global baja por servicios sin pruebas | Consultar el reporte de ejecución y priorizar los módulos con menor cobertura |

## 11. Entregables

`PLAN_DE_PRUEBAS.md` (este), `CASOS_DE_PRUEBA.md`, `PRUEBAS_DE_SEGURIDAD.md`, `REPORTE_DE_EJECUCION.md` y los artifacts del workflow (logs `spec`, resultados y resumen de cobertura). Los archivos versionados en `evidencias/` son históricos; el run más reciente de Actions es la evidencia vigente.
