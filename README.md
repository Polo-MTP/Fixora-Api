# Fixora API

API REST de Fixora, construida con Node.js, Express, TypeScript y PostgreSQL. También ofrece comunicación en tiempo real por WebSocket. Este README explica cómo instalarla, configurarla, desplegarla en producción, entender su estructura y usar su autenticación.

## Requisitos

- Node.js LTS y pnpm (el proyecto declara `pnpm@10.27.0` en `package.json`).
- PostgreSQL accesible desde la máquina donde corre la API.
- Docker Compose para iniciar Redis localmente. Redis se usa para funciones de tiempo real y recuperación de contraseña.
- Una cuenta y una llave de API de Resend para enviar correo de verificación y recuperación.

El archivo `compose.yaml` solo inicia Redis; PostgreSQL debe estar instalado o disponible por separado.

## Instalación local

Desde la raíz del repositorio:

```bash
pnpm install
```

Crea `.env` a partir de la plantilla:

```powershell
Copy-Item .env.example .env
```

En macOS o Linux:

```bash
cp .env.example .env
```

Edita `.env` con una URL válida de PostgreSQL, secretos aleatorios y los datos de correo. Para generar un secreto aleatorio de 48 bytes con Node.js:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64'))"
```

Genera secretos distintos para `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `EMAIL_VERIFICATION_SECRET`, `PASSWORD_RECOVERY_SECRET` y `STORAGE_SIGNED_URL_SECRET`. Configura además `DATA_ENCRYPTION_KEY` y guárdala en un respaldo seguro: los datos cifrados no se pueden recuperar si se pierde o cambia esa llave.

Inicia Redis y aplica las migraciones de PostgreSQL:

```bash
docker compose up -d redis
pnpm db:migrate
```

Para cargar los datos iniciales y crear el administrador principal, configura `ADMIN_PRINCIPAL_EMAIL` y `ADMIN_PRINCIPAL_PASSWORD` en `.env` y ejecuta:

```bash
pnpm db:seed
```

Finalmente, inicia la API:

```bash
pnpm dev
```

La terminal indica el puerto activo. El valor predeterminado en el código y `.env.example` es `3001`; se puede cambiar con `PORT`. Comprueba el servicio en `http://localhost:3001/health` y la documentación interactiva en `http://localhost:3001/api/docs` (disponible en desarrollo).

## Variables de entorno

`.env.example` contiene la lista completa de opciones y valores de referencia. No subas `.env` ni secretos reales al repositorio.

| Variable | Uso |
| --- | --- |
| `NODE_ENV` | Entorno, normalmente `development` o `production`. |
| `PORT` | Puerto HTTP; predeterminado `3001`. |
| `DATABASE_URL` | URL de conexión PostgreSQL. Necesaria para iniciar la API y ejecutar migraciones. |
| `REDIS_URL` | URL de Redis; predeterminada `redis://localhost:6379`. |
| `JWT_ACCESS_SECRET` | Firma de tokens de acceso; mínimo 32 caracteres. |
| `JWT_REFRESH_SECRET` | Firma de tokens de renovación; mínimo 32 caracteres y distinta de la llave de acceso. |
| `ACCESS_TOKEN_TTL` | Vigencia del token de acceso; predeterminada `15m`. |
| `REFRESH_TOKEN_DAYS` | Vigencia de la sesión y token de renovación en días; predeterminada `7`. |
| `MAX_LOGIN_ATTEMPTS` | Intentos de contraseña incorrecta antes del bloqueo; predeterminado `5`. |
| `LOCK_MINUTES` | Duración del bloqueo de inicio de sesión; predeterminada `15`. |
| `EMAIL_VERIFICATION_SECRET` | Firma de códigos de verificación; mínimo 32 caracteres. |
| `EMAIL_VERIFICATION_CODE_TTL_MINUTES` | Duración del código de verificación; predeterminada `10`. |
| `EMAIL_VERIFICATION_MAX_ATTEMPTS` | Intentos permitidos para verificar el código; predeterminado `5`. |
| `EMAIL_VERIFICATION_RESEND_SECONDS` | Espera para reenviar el código; predeterminada `60`. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Credenciales y remitente verificado para el proveedor Resend. |
| `PASSWORD_RECOVERY_SECRET` | Firma de códigos de recuperación; mínimo 32 caracteres. En producción es obligatorio. |
| `DATA_ENCRYPTION_KEY` | Cifra datos fiscales y documentos; mínimo 32 caracteres y obligatoria en producción. Debe conservarse y mantenerse estable. |
| `STORAGE_DIR` | Directorio local de archivos; predeterminado `storage`. |
| `STORAGE_SIGNED_URL_SECRET` | Firma enlaces temporales de archivos; mínimo 32 caracteres. En producción es obligatorio. |
| `APP_URL` | URL pública de la aplicación, usada al formar enlaces; por defecto usa `localhost` y `PORT`. |
| `CORS_ORIGIN` | Orígenes web permitidos separados por comas. En producción es obligatorio y no puede ser `*`. |
| `TRUST_PROXY` | Saltos de proxy confiables para obtener la IP real del cliente detrás del proxy. |
| `API_DOCS` | Con `true`, permite Swagger en producción; fuera de producción está habilitado. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Credenciales de Firebase Cloud Messaging para notificaciones push. Las secuencias `\\n` de la llave se convierten a saltos de línea. |
| `ROUTING_API_URL` | Motor compatible con OSRM; por defecto usa el servidor público de OSRM. |
| `OPENFREEMAP_STYLE_URL` | Estilo de mapa; por defecto usa OpenFreeMap Liberty. |
| `ADMIN_PRINCIPAL_*` | Datos del administrador inicial utilizados por `pnpm db:seed`. |
| `SANCTION_AUTO_MARK_THRESHOLD` | Reportes confirmados que preceden al marcado automático; predeterminado `2` (se marca al tercero). |

En desarrollo, si faltan `DATA_ENCRYPTION_KEY`, `PASSWORD_RECOVERY_SECRET` o `STORAGE_SIGNED_URL_SECRET`, algunos módulos usan llaves temporales y registran un aviso. No uses ese comportamiento en producción: los datos o códigos protegidos con llaves temporales pueden dejar de ser legibles o válidos tras reiniciar.

## Comandos

| Comando | Descripción |
| --- | --- |
| `pnpm dev` | Ejecuta la API con recarga automática. |
| `pnpm build` | Compila TypeScript con `tsc`. |
| `pnpm lint` | Ejecuta ESLint. |
| `pnpm format:check` | Comprueba el formato con Prettier. |
| `pnpm test` | Ejecuta las pruebas unitarias de `src`. |
| `pnpm test:integration` | Ejecuta pruebas de integración. |
| `pnpm test:functional` | Ejecuta pruebas funcionales. |
| `pnpm test:security` | Ejecuta pruebas de seguridad. |
| `pnpm test:all` | Ejecuta las suites unitarias, de integración, funcionales y de seguridad. |
| `pnpm db:generate` | Genera una migración Drizzle a partir de cambios en el esquema. |
| `pnpm db:migrate` | Aplica migraciones pendientes a `DATABASE_URL`. |
| `pnpm db:seed` | Carga datos iniciales y crea o completa el administrador principal. |
| `pnpm db:studio` | Abre Drizzle Studio para inspeccionar la base de datos. |
| `pnpm storage:encrypt` | Cifra archivos existentes usando `DATA_ENCRYPTION_KEY`. |

Verifica `DATABASE_URL` antes de ejecutar migraciones, seed o tareas de almacenamiento: estos comandos modifican el recurso al que apunta esa variable.

## Arquitectura

```text
src/
├── app.ts                 # Arranque HTTP, WebSocket y workers
├── create-app.ts          # Configuración Express, middleware y montaje de rutas
├── config/                # Entorno, PostgreSQL, Redis y Swagger
├── controllers/           # Adaptadores HTTP: entrada, llamada al servicio y respuesta
├── routes/                # Rutas REST agrupadas por dominio
├── middlewares/           # Autenticación, autorización, límites y errores
├── services/              # Reglas de negocio y acceso coordinado a datos
├── database/schema/       # Tablas y relaciones Drizzle ORM
├── events/                # Eventos de dominio y observadores
├── realtime/              # Servidor WebSocket y seguimiento en vivo
├── utils/                 # Serialización, cifrado y claves Redis
└── types/                 # Tipos compartidos

database/migrations/       # Migraciones SQL versionadas de Drizzle
docs/openapi.yaml          # Contrato OpenAPI
tests/                     # Pruebas de integración, funcionales y seguridad
```

### Componentes principales

- **Express y TypeScript:** la capa HTTP instala cabeceras de seguridad, CORS, JSON limitado a 20 KB, registro de solicitudes, límite global de peticiones y manejadores de error.
- **PostgreSQL y Drizzle ORM:** almacenamiento persistente de usuarios, sesiones, solicitudes y datos del negocio. Los cambios del esquema se versionan en `database/migrations/`.
- **Redis:** temporizadores y presencia en tiempo real, además de códigos de recuperación con expiración. Se puede levantar localmente con `docker compose up -d redis`.
- **WebSocket:** conexión en `/ws` para eventos y seguimiento en vivo; requiere un token de acceso válido.
- **Eventos y workers:** observadores reaccionan a eventos de dominio. Los workers de expiración y recordatorios se inician junto con el servidor.
- **Archivos:** almacenamiento local bajo `STORAGE_DIR`, con enlaces firmados. Los documentos y datos fiscales usan `DATA_ENCRYPTION_KEY`.
- **Correo y notificaciones:** Resend entrega códigos de verificación y recuperación; Firebase Cloud Messaging gestiona notificaciones push cuando se configura.

### Patrones de diseño

| Patrón | Uso en Fixora | Motivo |
| --- | --- | --- |
| **Observer / publicación-suscripción** | `EventBus` distribuye eventos tipados (`DomainEvent`) a `NotificationObserver`, `HistoryObserver`, `RealTimeObserver`, `EmailObserver`, `RatingObserver` y otros. `setupDomainEventObservers()` registra las suscripciones al arrancar la API. | Los servicios de dominio publican cambios sin implementar cada canal de notificación, bitácora, correo o tiempo real. |
| **Repository** | `UserRepository` encapsula consultas de usuarios y `UserService` lo consume. | Separa el acceso a datos de la lógica del servicio y permite mantener las consultas de usuario en un punto común. |
| **Singleton por módulo** | `eventBus`, `db` y `redis` se exportan como instancias compartidas por el proceso. | Evita crear buses y conexiones duplicadas en cada servicio; la API comparte una instancia por proceso. |
| **MVC / capas HTTP** | Las rutas seleccionan controladores; los controladores traducen HTTP y delegan reglas a servicios. | Mantiene el protocolo HTTP separado de las reglas de negocio y de la persistencia. |

El `EventBus` ejecuta observadores concurrentemente, aísla y registra sus errores, y devuelve un resumen del despacho. Los efectos de Observer son en memoria y no tienen cola durable ni reintentos automáticos; los publicadores deben revisar el resumen cuando un efecto sea requisito de la operación. Para efectos que deban sobrevivir a una caída del proceso haría falta una estrategia durable, por ejemplo un outbox.

## Autenticación

La API usa JWT con dos llaves diferentes: una para el token de acceso y otra para el de renovación. Ambos incluyen emisor `fixora-api` y audiencia `fixora-client`. Las sesiones se guardan en PostgreSQL; el token de renovación se almacena como hash, rota al renovarse y puede revocarse al cerrar sesión.

### Registro y verificación

`POST /api/auth/register` crea una cuenta de cliente pendiente de verificación y envía un código por correo:

```json
{
  "email": "cliente@example.com",
  "password": "UnaClaveSegura123",
  "name": "Carla",
  "lastname_p": "Núñez",
  "lastname_m": "López",
  "birth_date": "1995-05-14",
  "phone": "5512345678"
}
```

Después, confirma el código enviado a ese correo:

```http
POST /api/auth/verify-email
Content-Type: application/json
```

```json
{ "email": "cliente@example.com", "code": "123456" }
```

`POST /api/auth/resend-verification` acepta `{ "email": "cliente@example.com" }` y aplica una espera entre envíos.

### Inicio de sesión

`POST /api/auth/login` recibe correo y contraseña:

```json
{ "email": "cliente@example.com", "password": "UnaClaveSegura123" }
```

La respuesta incluye `user`, `accessToken`, `refreshToken` y `expiresIn`. La contraseña debe tener al menos 8 caracteres y no superar 72 bytes. Tras varios intentos incorrectos, la cuenta queda bloqueada temporalmente según `MAX_LOGIN_ATTEMPTS` y `LOCK_MINUTES`.

### Enviar el token de acceso

En rutas protegidas envía el token de acceso en la cabecera `Authorization`:

```http
GET /api/me
Authorization: Bearer <accessToken>
```

El middleware valida firma, emisor, audiencia, tipo y vencimiento del token, y confirma que la sesión siga activa. Las rutas con autorización adicional también revisan el rol actual del usuario.

### Renovar y cerrar sesión

Cuando expire el token de acceso, rota la sesión con `POST /api/auth/refresh`:

```json
{ "refreshToken": "<refreshToken>" }
```

La respuesta devuelve un nuevo par de tokens. Reemplaza los dos tokens anteriores por los nuevos. Para revocar la sesión, llama `POST /api/auth/logout` con el token de renovación actual:

```json
{ "refreshToken": "<refreshToken>" }
```

El cierre de sesión invalida la sesión asociada.

### Recuperación de contraseña

- `POST /api/auth/forgot-password`: solicita un código de recuperación usando el correo.
- `POST /api/auth/reset-password`: valida el código y establece la nueva contraseña.

Estos endpoints son públicos, tienen límites de peticiones y usan Redis para guardar códigos temporales y controlar intentos.

## Rutas y documentación

La mayoría de las rutas de negocio está agrupada por recurso bajo `/api`, por ejemplo:

- `/api/auth`: registro, inicio/cierre de sesión, verificación y recuperación.
- `/api/me`: perfil, direcciones y operaciones de la cuenta autenticada.
- `/api/branches`, `/api/categories`, `/api/search`: sucursales, categorías y búsqueda pública.
- `/api/service-requests`, `/api/agenda`, `/api/portfolio`: solicitudes, agenda y trabajos publicados.
- `/api/supplier-applications`, `/api/supplier-documents`, `/api/employees`, `/api/technicians`: proveedores, documentos y personal.
- `/api/reports`, `/api/support`, `/api/sanctions`, `/api/admin`: reportes, soporte y administración.
- `/api/health`: estado de dependencias.

El detalle vigente de rutas, parámetros, cuerpos y respuestas está en [`docs/openapi.yaml`](docs/openapi.yaml). Swagger se sirve en `/api/docs` en desarrollo y se habilita en producción solo con `API_DOCS=true`.

También están disponibles `GET /` (información básica del servicio) y `GET /health` (estado HTTP). Las rutas `/api/dev/*` existen solo fuera de producción.

## Despliegue en producción

La API está publicada en `https://apifixora.sandialab.online`, junto con el portal web en `https://fixora.sandialab.online`. Las dos corren en un servidor propio con Docker Compose, detrás de nginx y de Cloudflare.

### Cómo llega una petición

```text
Usuario ──HTTPS──► Cloudflare (proxy: oculta la IP del servidor, certificado público)
                       │  HTTPS con certificado de origen + certificado de cliente (mTLS)
                       ▼
             router (solo 443) ──► firewall (solo IPs de Cloudflare) ──► nginx del servidor
                                   ├─ fixora.sandialab.online    ─► web (127.0.0.1)
                                   │     └─ /api/                 ─► api
                                   └─ apifixora.sandialab.online ─► api (127.0.0.1, incluye /ws)
                                                                      ├─ postgres (red interna)
                                                                      ├─ redis    (red interna)
                                                                      └─ osrm     (rutas)
```

Solo Cloudflare puede hablar con el servidor, con tres candados:

- El firewall solo abre el 443 a las IPs de Cloudflare.
- nginx vuelve a revisar la IP de origen.
- Cloudflare presenta un certificado de cliente propio (Authenticated Origin Pulls); sin él, nginx corta la conexión.

Entre Cloudflare y el servidor se usa un certificado de origen de Cloudflare con el modo **Full (strict)**.

### Servicios de Docker Compose

| Servicio   | Imagen                                    | Qué hace                                                                                                      |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `api`      | `fixora-api` (construida desde este repo) | La API. Solo escucha en `127.0.0.1`; la alcanza nginx, no internet.                                           |
| `web`      | `fixora-web` (desde Fixora-Frontend)      | El portal Angular, servido por nginx sin root.                                                                |
| `postgres` | `postgres:18-alpine`                      | Base de datos, en una red interna sin salida a internet y con contraseña.                                     |
| `redis`    | `redis:8-alpine`                          | Tiempo real, límites y códigos, con contraseña y `appendonly`.                                                |
| `osrm`     | `osrm-backend`                            | Rutas y tiempo de llegada con un recorte del mapa de Coahuila y Durango (`ROUTING_API_URL=http://osrm:5000`). |
| `tools`    | `fixora-api-tools` (perfil `tools`)       | Imagen con las dependencias de desarrollo, solo para `db:migrate` y `db:seed`. No queda corriendo.            |

La imagen de la API:

- Usa Node 26 Alpine y corre `src/app.ts` directo, sin compilar.
- Instala solo las dependencias de producción, con pnpm descargado de su release oficial y comprobado con su SHA-256.
- Corre sin root (`USER node`), con el sistema de archivos de solo lectura salvo `storage/`.
- No trae npm.
- Tiene un `HEALTHCHECK` contra `/health`.

Los registros de cada contenedor se limitan a 3 archivos de 10 MB.

### Variables de producción

Van en un `api.env` en el servidor, con permisos `600`. Nunca se suben al repositorio. Además de las de [Variables de entorno](#variables-de-entorno):

- `NODE_ENV=production`.
- `DATABASE_URL` y `REDIS_URL`: apuntan a los servicios `postgres` y `redis`, con sus contraseñas.
- `CORS_ORIGIN`: los orígenes exactos del portal. En producción la API no arranca con `*`.
- `TRUST_PROXY=1`: así `req.ip` es la IP real del usuario y los límites de peticiones funcionan.
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `EMAIL_VERIFICATION_SECRET`, `PASSWORD_RECOVERY_SECRET` y `STORAGE_SIGNED_URL_SECRET`: cada uno distinto, generados con `openssl rand -base64 48`.
- `DATA_ENCRYPTION_KEY`: cifra el RFC y los documentos. Se respalda aparte; si se pierde, los datos cifrados no se recuperan.
- `RESEND_*` (correo), `FIREBASE_*` (notificaciones push), `ROUTING_API_URL` (OSRM) y `ADMIN_PRINCIPAL_*` (solo para el primer `db:seed`; después se borra la contraseña).

### Primer despliegue

Desde la carpeta del proyecto en el servidor:

```bash
docker compose --profile tools build --pull
```

```bash
docker compose up -d postgres redis
```

```bash
docker compose run --rm tools pnpm db:migrate
```

```bash
docker compose run --rm tools pnpm db:seed
```

```bash
docker compose up -d api web osrm
```

`db:migrate` debe terminar con `migrations applied successfully!`; si falla, copia el error completo antes de reintentar.

### Actualizar a una versión nueva

Cuando una versión entra a `main`, los pasos son, en orden:

1. Respaldar la base y los archivos subidos. Las migraciones no se pueden deshacer.
2. Anotar el commit actual (`git log --oneline -1`), por si hay que regresar.
3. Actualizar el código con `git pull --ff-only origin main`. En el servidor nunca se edita código; todo entra por GitHub.
4. Reconstruir y migrar:

```bash
docker compose --profile tools build --pull
```

```bash
docker compose run --rm tools pnpm db:migrate
```

```bash
docker compose up -d api web
```

```bash
docker image prune -f
```

Si la versión trae datos que hay que cifrar (por ejemplo documentos guardados antes de `DATA_ENCRYPTION_KEY`), después de migrar se corre `docker compose run --rm tools pnpm storage:encrypt`.

### Si la versión nueva falla

1. Regresar el código al commit anotado: `git checkout <commit>`.
2. Reconstruir y levantar: `docker compose --profile tools build` y `docker compose up -d api web`.
3. Si la versión nueva traía una migración, restaurar también el respaldo sacado antes de actualizar, porque el código viejo puede no entender la base nueva.
4. Cuando el arreglo llegue a `main`, regresar a la rama (`git switch main`) y actualizar otra vez.

### Verificar

```bash
curl -s https://apifixora.sandialab.online/health
```

Debe responder `{"status":"ok","service":"Fixora-Api"}`. Además:

- `dig +short apifixora.sandialab.online` devuelve IPs de Cloudflare, no la del servidor.
- Entrar directo a la IP del servidor no responde.
- `/api/docs` responde 404 en producción.
- Para el WebSocket, una petición `Upgrade: websocket` a `/ws` responde `101 Switching Protocols`.

### Problemas comunes

| Síntoma                      | Causa probable                        | Qué revisar                                                                                                                                                |
| ---------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare muestra 521 o 522 | Cloudflare no llega al servidor       | Que la IP pública en los registros DNS sea la actual (el DDNS), el reenvío del 443 en el router, el firewall, que nginx esté activo y `docker compose ps`. |
| La API no arranca            | Falta una variable de producción      | `docker compose logs api`: en producción la API se niega a arrancar sin `CORS_ORIGIN`, o si `PASSWORD_RECOVERY_SECRET`, `STORAGE_SIGNED_URL_SECRET` o `DATA_ENCRYPTION_KEY` faltan o miden menos de 32 caracteres.                                          |
| `db:migrate` falla           | La base no está lista o cambió a mano | `docker compose ps` (postgres en `healthy`) y el error completo.                                                                                           |

## Errores y seguridad

Los errores controlados responden JSON con `error` y `message`; los errores de validación pueden incluir `details`. No devuelvas ni registres secretos. En producción:

- Configura `CORS_ORIGIN` con orígenes específicos y `TRUST_PROXY` de acuerdo con la topología del proxy.
- Usa secretos aleatorios distintos para JWT, verificación, recuperación y enlaces firmados.
- Respalda `DATA_ENCRYPTION_KEY` junto con el acceso a la base; no la cambies mientras haya datos cifrados.
- Mantén `/api/docs` deshabilitado salvo que necesites publicarlo deliberadamente.
- Sirve la API detrás de HTTPS y no expongas Redis directamente a internet.

## Redis y commits

Redis guarda datos efímeros y de tiempo real; PostgreSQL conserva la información persistente. Para levantar Redis localmente:

```bash
docker compose up -d redis
```

El contenedor usa el volumen `redis-data`, reinicia automáticamente y escucha solo en `127.0.0.1:6379`. Si Redis no está disponible, la API sigue reintentando la conexión y el endpoint `/api/health` refleja el estado.

Los commits siguen Conventional Commits con el ID de tarea de Plane:

```text
<tipo>(<ámbito>): <descripción> (API-XX)
```

El hook `.githooks/commit-msg` se activa con `pnpm install`; para activarlo manualmente:

```bash
git config core.hooksPath .githooks
```

El workflow `Conventional Commits` también revisa nombre de rama, título del PR y commits.
