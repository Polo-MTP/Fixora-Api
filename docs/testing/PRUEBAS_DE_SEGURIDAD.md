# Pruebas de seguridad · Fixora API

Se ejecutan con `pnpm test:security` (179 pruebas en la evidencia histórica del 4 de diciembre de 2026). La suite automatizada no requiere servicios externos; consulta [REPORTE_DE_EJECUCION.md](REPORTE_DE_EJECUCION.md) y el artifact más reciente de CI antes de citar resultados vigentes. Referencia: OWASP Top 10 2021.

| Área | OWASP | Qué se prueba | Pruebas | Resultado |
|---|---|---|---|---|
| **Autenticación** | A07 | Token ausente, mal formado, «alg: none», secreto ajeno, vencido, HS384/512, firma o payload alterados, encabezado `Authorization` con basura | `SEG-AUT-01…08`, `15` | Aprobado |
| **Manejo de tokens y secretos en logs** | A02 / A07 | Refresh ≠ access (ambos sentidos), logout invalida el access vigente, reutilización de refresh rotado, tokens/consultas/contraseñas fuera del registro, secretos ≥ 32 y distintos | `SEG-AUT-09…11`, `14`, `16`, `17` + unitarias `auth.service` | Pendiente de corrida CI |
| **Credenciales** | A07 | Mensaje idéntico para correo inexistente y clave errónea; bcrypt; el hash nunca sale en respuestas; bloqueo a los 5 intentos | `SEG-AUT-12`, `13`, `SEG-RL-08` | Aprobado |
| **Autorización / rutas seguras** | A01 | Cada operación protegida de `openapi.yaml` sin token → 401 (con 0 consultas a BD) y con token falso → 401; las públicas no exigen token | `SEG-AUZ-01…04` (≈110 operaciones) | Aprobado |
| **Escalada de privilegios** | A01 | Cinco roles no administrador contra rutas de administrador; cliente ↔ proveedor ↔ soporte; el rol de la BD prevalece sobre el del token; `POST /api/admin/staff` valida rol | `SEG-AUZ-05…08`, `SEG-AUT-07` | Aprobado |
| **Archivos** | A01 / A05 | Descarga sin firma, firma falsa o vencida; recorrido `../` | `SEG-AUZ-09`, `10` | Aprobado |
| **Inyección SQL** | A03 | 5 payloads clásicos en login, recuperación y parámetros de ruta/consulta; el texto viaja como parámetro enlazado; sin detalles del motor en errores | `SEG-INY-01…03` | Aprobado |
| **Inyección de operadores / prototipos** | A03 | `{$ne:null}`, arreglos, `__proto__`, campos extra (`role`, `state`) en el registro | `SEG-INY-04…06` | Aprobado |
| **XSS** | A03 | Payloads reflejados salen como JSON con `nosniff` y CSP `default-src 'none'`; la API nunca responde HTML; `escapeHtml`; plantillas de correo | `SEG-XSS-01…04` | Aprobado |
| **CSRF** | A01 | Sin cookies de sesión (token en `Authorization`); una cookie sola no autentica; formularios cruzados no ejecutan acciones | `SEG-CSRF-01…04` | Aprobado |
| **CORS** | A05 | Solo orígenes de la lista; sin `*` ni credenciales; orígenes parecidos rechazados | `SEG-CORS-01…04` | Aprobado |
| **Cabeceras** | A05 | `nosniff`, `X-Frame-Options`, `Referrer-Policy`, CSP, COOP, `Permissions-Policy` en respuestas 200/400/401/404; sin `X-Powered-By` | `SEG-HDR-01`, `02` | Aprobado |
| **Fuerza bruta / abuso** | A04 | 10 intentos por cuenta+IP y 100 por IP en 15 min (429 + `Retry-After`); cubre registro, verificación, reenvío y recuperación; 1 correo/min de recuperación; código de recuperación se corta a los 5 intentos | `SEG-RL-01…08` | Aprobado |
| **Producción** | A05 | Con `NODE_ENV=production` (proceso aparte): `/api/dev/*` y Swagger no existen, HSTS activo, CORS exige lista, creación de usuarios de prueba bloqueada | `SEG-PRD-01…05` | Aprobado |
| **Fuga de información** | A09 | Error 500 genérico (sin SQL, hosts, usuarios ni traza); 404/400/413 en JSON | `SEG-INY-*`, `INT-04`, unitarias `error.middleware` | Aprobado |

## Hallazgos de seguridad

| ID | Severidad | Hallazgo | Estado |
|---|---|---|---|
| H-04 | Media | Los refresh tokens no tenían identificador único (`jti`): dos emitidos en el mismo segundo eran idénticos, así que la rotación no invalidaba al anterior. | **Corregido** en `src/services/auth.service.ts` (`jwtid: randomUUID()`); cubierto por prueba. |
| H-02 | Baja | `GET /api/branches/:id/public` con un id no numérico respondía **500** (`BigInt()` sin validar). No era inyección (el valor no llegaba al SQL). | Corregido en código: valida el ID y responde 400 `INVALID_ID`; `SEG-INY-03b` está activa y pendiente de confirmación CI. |
| H-01 | Baja | El registro aceptaba fechas de nacimiento futuras (solo validaba formato y existencia). | Corregido en código: rechaza fechas futuras con 400 `INVALID_BIRTH_DATE`; la prueba está activa y pendiente de confirmación CI. |
| H-03 | Baja (solo desarrollo) | `createTestUserController` registraba el cuerpo de petición, incluida la contraseña. | Corregido en código; prueba de regresión `SEG-AUT-17` añadida, pendiente confirmar con el próximo pipeline. |

## Limitaciones

- No sustituye una prueba de penetración externa ni un análisis de dependencias (`pnpm audit`).
- La inyección SQL se verifica en la frontera de la aplicación (valores enlazados, respuestas) con el simulador de BD; Drizzle parametriza las consultas, y esto debe confirmarse en `tests/e2e-live`.
- CSRF/CORS se prueban a nivel de servidor; la política real la aplica el navegador.
