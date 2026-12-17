# Chatbot Ferretería Emanuel

API de atención al cliente para la ferretería ficticia "Ferretería Emanuel". Construida con Express 5, MySQL, Qdrant y OpenAI, y pensada para integrarse con Facebook Messenger.

## Requisitos

- Node.js 24 o superior (ver `.nvmrc`)
- Docker con Docker Compose v2 o superior
- OpenSSL (opcional, para generar claves)

## Puesta en marcha

```bash
cp .env.example .env   # luego reemplaza las claves por valores seguros
npm install
npm run infra:up       # levanta MySQL y Qdrant y espera a que estén sanos
npm run db:reset       # crea las tablas y carga los datos iniciales
npm run dev
```

La API queda disponible en `http://localhost:3000`.

## Scripts

| Script                     | Descripción                                              |
| -------------------------- | -------------------------------------------------------- |
| `npm run dev`              | Inicia la API en modo observación cargando `.env`        |
| `npm start`                | Inicia la API cargando `.env`                            |
| `npm run lint`             | Analiza el código con ESLint                             |
| `npm run lint:fix`         | Corrige automáticamente los problemas de ESLint          |
| `npm run format`           | Formatea el proyecto con Prettier                        |
| `npm run format:check`     | Verifica el formato sin modificar archivos               |
| `npm test`                 | Ejecuta las pruebas unitarias y HTTP una vez             |
| `npm run test:watch`       | Ejecuta las pruebas unitarias y HTTP en modo observación |
| `npm run test:integration` | Ejecuta las pruebas de integración contra MySQL          |
| `npm run infra:up`         | Levanta MySQL y Qdrant con Docker Compose                |
| `npm run infra:down`       | Detiene los contenedores (los volúmenes se conservan)    |
| `npm run db:migrate`       | Aplica las migraciones pendientes                        |
| `npm run db:seed`          | Carga o actualiza los datos iniciales                    |
| `npm run db:reset`         | Elimina todas las tablas, migra y carga los datos        |

## Base de datos

El esquema se define con archivos SQL versionados en `database/migrations/` y los datos iniciales (10 productos y 11 preguntas frecuentes) en `database/seeds/`.

- `npm run db:migrate` aplica en orden las migraciones pendientes y las registra en `schema_migrations` con su checksum. Si una migración ya aplicada se modifica, el comando falla: los cambios de esquema se hacen con una migración nueva.
- `npm run db:seed` es idempotente: actualiza los productos por `sku` y las preguntas frecuentes por `question`, sin duplicarlos.
- `npm run db:reset` elimina todas las tablas de `DB_NAME`, migra y carga los datos. Se niega a ejecutarse con `NODE_ENV=production`.

Los precios se guardan como `DECIMAL(10,2)` en soles y la aplicación los maneja como céntimos enteros.

### Pruebas de integración

Las pruebas de integración usan su propia base de datos, definida en `DB_TEST_NAME` (`ferreteria_test` en `.env.example`), para no tocar la de desarrollo. El contenedor de MySQL la crea y le da permisos al usuario de la aplicación con `docker/mysql/init/01-create-test-database.sh`, que solo se ejecuta cuando el volumen de datos está vacío.

```bash
npm run infra:up
npm run test:integration
```

Antes de las pruebas se eliminan todas las tablas de la base de pruebas y se aplican de nuevo las migraciones y los seeds.

Si el volumen de MySQL se creó antes de añadir `DB_TEST_NAME`, recréalo (se pierden los datos de MySQL):

```bash
docker compose down
docker volume rm ferreteria_mysql-data
npm run infra:up
```

## Endpoints de salud

| Método | Ruta            | Descripción                                                           |
| ------ | --------------- | --------------------------------------------------------------------- |
| GET    | `/health`       | Liveness: `200 { status: 'ok', uptime }`                              |
| GET    | `/health/ready` | Readiness: `200` si MySQL y Qdrant responden, `503` en caso contrario |
