# Documentación de casos de prueba

Cada caso corresponde a una o más pruebas automatizadas del repositorio. Los resultados versionados en `docs/testing/evidencias/` son históricos; consulta [REPORTE_DE_EJECUCION.md](REPORTE_DE_EJECUCION.md) y los artifacts del workflow `Tests` para saber qué se verificó en la última ejecución. Las correcciones H-01, H-02 y H-03 aún requieren una corrida posterior para confirmar su resultado.

Estados: **Aprobado** (resultado = esperado en una ejecución vigente) · **Hallazgo abierto** (defecto confirmado sin corregir) · **Pendiente** (corrección o caso nuevo sin confirmar en CI).


## Unitaria

| ID | Descripción | Precondiciones | Pasos | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|---|
| UT-AUTH-01 | Login correcto crea sesión y devuelve tokens | Usuario activo con contraseña conocida | 1. Llamar login(email, password) | Devuelve usuario público y tokens Bearer; se guarda 1 sesión | Coincide con lo esperado | Aprobado |
| UT-AUTH-02 | El refresh token se guarda solo como hash SHA-256 | Login correcto | 1. Iniciar sesión 2. Leer la sesión guardada | refresh_hash = sha256(token); el token no aparece en la base | Coincide con lo esperado | Aprobado |
| UT-AUTH-03 | Correo inexistente y contraseña errónea son indistinguibles | Un usuario registrado | 1. Login con correo inexistente 2. Login con contraseña errónea | Mismo estado, código y mensaje (401 INVALID_CREDENTIALS) | Coincide con lo esperado | Aprobado |
| UT-AUTH-04 | Bloqueo al quinto intento fallido | Usuario activo | 1. Cuatro contraseñas erróneas 2. Quinta contraseña errónea | 401 en los cuatro primeros; el quinto 423 ACCOUNT_TEMPORARILY_LOCKED y locked_until ≈ 15 min | Coincide con lo esperado | Aprobado |
| UT-AUTH-05 | Cuenta bloqueada rechaza incluso la contraseña correcta | locked_until en el futuro | 1. Login con la contraseña correcta | 423 ACCOUNT_TEMPORARILY_LOCKED, sin sesión | Coincide con lo esperado | Aprobado |
| UT-AUTH-06 | Estados no activos no inician sesión | Cuentas por_verificar, bloqueada, suspendido, inactivo | 1. Login con contraseña correcta | 403 ACCOUNT_NOT_ACTIVE | Coincide con lo esperado | Aprobado |
| UT-AUTH-07 | Proveedor por_aprobar recibe sesión de alcance limitado | Proveedor en revisión | 1. Login 2. Decodificar tokens | scope = supplier_application en access y refresh | Coincide con lo esperado | Aprobado |
| UT-AUTH-08 | Rotación del refresh token | Sesión iniciada | 1. refresh 2. Reutilizar el refresh anterior | El primero renueva y rota el hash; el segundo 401 INVALID_SESSION | Coincide con lo esperado | Aprobado |
| UT-AUTH-09 | Dos refresh tokens del mismo segundo son distintos (jti) | Dos logins seguidos | 1. Login x2 2. Comparar tokens | Tokens y jti distintos (defecto corregido) | Coincide con lo esperado | Aprobado |
| UT-AUTH-10 | Logout revoca la sesión y no afecta a otras | Dos sesiones del mismo usuario | 1. Logout de la primera 2. Refresh de la segunda | Primera revocada; segunda sigue renovando | Coincide con lo esperado | Aprobado |
| UT-MW-01 | authenticateToken rechaza tokens manipulados | Tokens: firma ajena, vencido, emisor/audiencia distintos, alg none, payload alterado | 1. Invocar el middleware con cada token | 401 INVALID_ACCESS_TOKEN sin consultar la base de datos | Coincide con lo esperado | Aprobado |
| UT-MW-02 | authenticateToken valida sesión y estado de la cuenta en la base | Sesión revocada / vencida / cuenta bloqueada / rol inactivo | 1. Invocar el middleware con un token válido | 401 INVALID_SESSION o 403 ACCOUNT_NOT_ACTIVE | Coincide con lo esperado | Aprobado |
| UT-MW-03 | Alcance supplier_application limitado a 2 rutas | Proveedor por_aprobar con token limitado | 1. GET /api/supplier-applications/me 2. PUT .../documents/:id 3. Cualquier otra ruta | Permite las dos primeras; 403 en el resto | Coincide con lo esperado | Aprobado |
| UT-MW-04 | authorizeRoles permite solo los roles indicados | req.user con distintos roles | 1. Invocar el middleware | 401 sin usuario; 403 rol no permitido; next() si pasa; comparación exacta | Coincide con lo esperado | Aprobado |
| UT-MW-05 | Manejador de errores sin filtración | Errores AuthError, Zod, AppError, JSON roto, cuerpo grande, inesperado | 1. Pasar cada error al manejador | Códigos 4xx correctos; el 500 es genérico sin traza ni mensaje interno | Coincide con lo esperado | Aprobado |
| UT-REC-01 | Recuperación: respuesta genérica sin enumerar cuentas | Un correo registrado y uno no | 1. Pedir recuperación para ambos | Misma respuesta; correo solo al registrado | Coincide con lo esperado | Aprobado |
| UT-REC-02 | Recuperación: el código no se guarda en claro | Código solicitado | 1. Inspeccionar Redis | Solo hay codeHash (HMAC); ni el código ni el correo en claro | Coincide con lo esperado | Aprobado |
| UT-REC-03 | Restablecer: cambia la contraseña y revoca sesiones | Usuario con sesiones abiertas y código válido | 1. reset-password 2. Login con la clave nueva y la vieja | Clave nueva entra, vieja no; sesiones revocadas; hash bcrypt | Coincide con lo esperado | Aprobado |
| UT-REC-04 | Restablecer: código de un solo uso, caducidad e intentos | Código emitido | 1. Reusar el código 2. Expirarlo 3. Cinco códigos erróneos | 400 expirado; 429 RECOVERY_ATTEMPTS_EXCEEDED al quinto; el código correcto ya no sirve | Coincide con lo esperado | Aprobado |
| UT-REC-05 | Restablecer: validación de código y contraseña | Entradas inválidas | 1. Códigos ≠ 6 dígitos 2. Contraseñas < 8 o > 72 bytes | 400 INVALID_RECOVERY_CODE / INVALID_PASSWORD | Coincide con lo esperado | Aprobado |
| UT-REG-01 | Registro: validación de campos | Entradas inválidas (correo, contraseña, nombre, apellido, teléfono, fecha) | 1. registerClient con cada entrada | 400 con código específico y sin tocar la base de datos | Coincide con lo esperado | Aprobado |
| UT-REG-02 | Registro: correo duplicado | Correo existente | 1. registerClient | 409 EMAIL_ALREADY_REGISTERED sin insertar | Coincide con lo esperado | Aprobado |
| UT-REG-03 | Registro: fecha de nacimiento futura | birth_date = 2999-01-01 | 1. registerClient | 400 INVALID_BIRTH_DATE | Corrección implementada; pendiente confirmación CI | Pendiente |

## Integración

| ID | Descripción | Precondiciones | Pasos | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|---|
| INT-01 | Login: HTTP → controlador → servicio → BD | Usuario activo | 1. POST /api/auth/login | 200; BD recibe select users, update users, insert sessions con hash del refresh token | Coincide con lo esperado | Aprobado |
| INT-02 | Contraseña incorrecta suma intento y no crea sesión | Usuario activo | 1. POST /api/auth/login con clave errónea | 401; update users.failed_attempts=1; sin insert en sessions | Coincide con lo esperado | Aprobado |
| INT-03 | Cuerpo inválido no toca la BD | — | 1. POST login con cuerpos vacíos o de tipo incorrecto | 400 INVALID_INPUT; 0 operaciones en BD | Coincide con lo esperado | Aprobado |
| INT-04 | Fallo de BD → 500 genérico | BD lanza error de conexión | 1. POST login | 500 sin detalles internos (host, usuario) y sin sesión | Coincide con lo esperado | Aprobado |
| INT-05 | Ruta protegida consulta la sesión antes del controlador | Administrador con sesión | 1. GET /api/users con token | 200; primera operación = select sessions | Coincide con lo esperado | Aprobado |
| INT-07 | Rol sin permiso se detiene antes del controlador | Cliente con sesión | 1. GET /api/users | 403; solo se consultó la sesión | Coincide con lo esperado | Aprobado |
| INT-08 | Refresh rota el hash en la sesión | Sesión iniciada | 1. POST /api/auth/refresh | 200; update sessions.refresh_hash con RETURNING | Coincide con lo esperado | Aprobado |
| INT-09 | Logout revoca la sesión en la BD | Sesión iniciada | 1. POST /api/auth/logout | 200; update sessions.revoked=true | Coincide con lo esperado | Aprobado |
| INT-12 | Reset de contraseña: transacción en users y sessions | Código válido enviado por correo | 1. forgot-password 2. reset-password | 200; users.password_hash (bcrypt) y sessions.revoked | Coincide con lo esperado | Aprobado |
| INT-15 | Redis caído → 503 y la API sigue viva | Redis no disponible | 1. forgot-password 2. GET /health | 503 RECOVERY_SERVICE_UNAVAILABLE; /health 200 | Coincide con lo esperado | Aprobado |
| INT-20 | JSON mal formado / cuerpo > 20 KB | — | 1. POST login con JSON roto 2. con 25 KB | 400 INVALID_JSON; 413 PAYLOAD_TOO_LARGE | Coincide con lo esperado | Aprobado |

## Funcional / E2E

| ID | Descripción | Precondiciones | Pasos | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|---|
| E2E-01 | Cliente: login → uso → refresh → logout → acceso denegado | Cliente activo | 1. Login 2. Rutas de cliente y de admin 3. Refresh 4. Reusar refresh 5. Logout 6. Usar tokens | 200 / 403 / renueva / 401 / cierra / 401 INVALID_SESSION | Coincide con lo esperado | Aprobado |
| E2E-02 | Recuperación de contraseña completa | Usuario con una sesión abierta | 1. forgot-password 2. Leer código del correo 3. reset-password 4. Probar sesión previa 5. Login viejo/nuevo 6. Reusar código | Contraseña cambiada; sesión previa cerrada; código no reutilizable | Coincide con lo esperado | Aprobado |
| E2E-03 | Bloqueo de cuenta y liberación por recuperación | Usuario activo | 1. 5 claves erróneas 2. Clave correcta 3. Recuperar contraseña 4. Login | 423 / 423 / bloqueo levantado / 200 | Coincide con lo esperado | Aprobado |
| E2E-04 | Proveedor en revisión: sesión limitada | Proveedor por_aprobar | 1. Login 2. GET solicitud propia 3. Otras rutas 4. Aprobar y volver a entrar | Solo su solicitud; resto 403 ACCOUNT_NOT_ACTIVE; tras aprobar acceso normal | Coincide con lo esperado | Aprobado |
| E2E-05 | Matriz de acceso por rol (rutas seguras) | Un usuario por rol | 1. Login de cada rol 2. Probar 5 rutas por rol | Cada rol entra solo a sus rutas; el resto 403 | Coincide con lo esperado | Aprobado |
| E2E-06 | Bloqueo administrativo con sesión abierta | Cliente con sesión | 1. Cambiar estado a bloqueada 2. Usar token, refresh, login | 403 inmediato en todos | Coincide con lo esperado | Aprobado |
| E2E-08 | Reset de contraseña cierra todos los dispositivos | Dos sesiones | 1. Reset de contraseña 2. Usar ambos tokens y refresh | 401 en todos | Coincide con lo esperado | Aprobado |
| E2E-09 | Registro: validaciones y duplicado | — | 1. Registrar con datos inválidos uno a uno 2. Correo existente | 400 por campo; 409 duplicado | Coincide con lo esperado | Aprobado |

## Seguridad

| ID | Descripción | Precondiciones | Pasos | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|---|
| SEG-AUT-03 | Token «alg: none» | Token sin firma con rol administrador | 1. GET /api/users | 401 | Coincide con lo esperado | Aprobado |
| SEG-AUT-07 | Escalada de rol editando el token | Cliente con sesión | 1. Cambiar role a administrador en el payload 2. Enviar con token legítimo que miente en el rol | 401 por firma; con token legítimo prevalece el rol de la BD (403) | Coincide con lo esperado | Aprobado |
| SEG-AUT-09 | Refresh y access no son intercambiables | Sesión iniciada | 1. Refresh como Bearer 2. Access como refresh | 401 en ambos | Coincide con lo esperado | Aprobado |
| SEG-AUT-10 | Logout invalida el access token vigente | Sesión iniciada | 1. Logout 2. Usar el access token | 401 | Coincide con lo esperado | Aprobado |
| SEG-AUT-11 | Reutilización de refresh token rotado | Refresh token robado | 1. Rotar 2. Reusar el viejo | 401 | Coincide con lo esperado | Aprobado |
| SEG-AUT-14 | Tokens y contraseñas fuera del registro | Petición con token y secretos en la consulta | 1. Hacer peticiones 2. Leer el log | No aparecen token, consulta ni contraseña | Coincide con lo esperado | Aprobado |
| SEG-AUT-17 | Contraseña del endpoint de prueba fuera de logs | Petición inválida a `/api/dev/users` con una contraseña centinela | 1. Capturar logs 2. Enviar la petición 3. Buscar el centinela | Respuesta 400; el centinela no aparece en logs | Prueba añadida; pendiente confirmación CI | Pendiente |
| SEG-AUZ-02 | Todas las operaciones protegidas del contrato exigen token | docs/openapi.yaml (≈108 operaciones protegidas) | 1. Invocar cada una sin token | 401 TOKEN_REQUIRED en todas; 0 consultas a BD | Coincide con lo esperado | Aprobado |
| SEG-AUZ-05 | Escalada vertical a rutas de administrador | Un usuario por cada rol no administrador | 1. Probar 6 rutas exclusivas de administrador | 403 INSUFFICIENT_PERMISSIONS | Coincide con lo esperado | Aprobado |
| SEG-AUZ-10 | Recorrido de directorios en descargas | Llaves ../../.env, /etc/passwd | 1. GET /api/files/download con firma falsa | 4xx sin contenido del servidor | Coincide con lo esperado | Aprobado |
| SEG-INY-01 | SQLi en login | Cuenta administrador | 1. Probar 5 payloads en email y password | 401/400; sin sesión; el payload viaja como parámetro enlazado | Coincide con lo esperado | Aprobado |
| SEG-INY-04 | Operadores NoSQL / tipos inesperados | — | 1. Enviar {$ne:null}, arreglos y objetos como email/password | 400 sin tocar la BD | Coincide con lo esperado | Aprobado |
| SEG-INY-05 | Contaminación de prototipos | — | 1. Enviar __proto__ y constructor en el cuerpo | Sin efecto en Object.prototype | Coincide con lo esperado | Aprobado |
| SEG-INY-03b | Id no numérico en ruta pública | — | 1. GET /api/branches/' OR '1'='1/public | 400 INVALID_ID | Corrección implementada; pendiente confirmación CI | Pendiente |
| SEG-XSS-01 | Payload XSS reflejado en errores | — | 1. GET /api/no-existe/<script>… | JSON, nosniff y CSP default-src none (no ejecutable) | Coincide con lo esperado | Aprobado |
| SEG-XSS-04 | Plantillas de correo escapan HTML | Nombre con <script> | 1. Renderizar el correo de recuperación | El HTML no contiene el payload sin escapar | Coincide con lo esperado | Aprobado |
| SEG-CSRF-01 | Sin cookies de sesión | — | 1. Login correcto e incorrecto | Ninguna respuesta con Set-Cookie | Coincide con lo esperado | Aprobado |
| SEG-CSRF-03 | Formulario cruzado no ejecuta acciones | Origen evil.example | 1. POST login como form-urlencoded / text/plain | 400; sin sesión creada | Coincide con lo esperado | Aprobado |
| SEG-CORS-02 | Origen no permitido | CORS_ORIGIN con lista | 1. Preflight y GET con Origin ajeno | Sin Access-Control-Allow-Origin | Coincide con lo esperado | Aprobado |
| SEG-HDR-01 | Cabeceras de seguridad en todas las respuestas | — | 1. Respuestas 200, 400, 401 y 404 | nosniff, DENY, no-referrer, CSP, COOP, Permissions-Policy | Coincide con lo esperado | Aprobado |
| SEG-RL-01 | Límite de intentos por cuenta+IP | — | 1. 12 logins a la misma cuenta | Desde el 11.º: 429 con Retry-After | Coincide con lo esperado | Aprobado |
| SEG-RL-07 | Adivinar el código de recuperación | Código emitido | 1. Enviar códigos erróneos x6 2. Enviar el correcto | 4 × INVALID, 5.º RECOVERY_ATTEMPTS_EXCEEDED; luego el correcto ya no sirve | Coincide con lo esperado | Aprobado |
| SEG-PRD-01 | Rutas de desarrollo y Swagger apagados | NODE_ENV=production | 1. Arrancar la app 2. POST /api/dev/users y GET /api/docs | 404 en ambos; HSTS presente | Coincide con lo esperado | Aprobado |

**Resumen:** 65 casos documentados. Los conteos de aprobado/fallido de los reportes versionados corresponden a ejecuciones históricas; el estado vigente se obtiene del último artifact de CI. H-01, H-02 y H-03 están corregidos en código y pendientes de confirmación.

> Además de estos casos descritos, la suite ejecuta cientos de variantes (tablas de entradas inválidas, estados de cuenta, rutas del contrato OpenAPI). Todas están listadas, con su resultado, en `docs/testing/evidencias/resultado-*.txt`.
