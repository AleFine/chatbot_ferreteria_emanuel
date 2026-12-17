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
npm run dev
```

La API queda disponible en `http://localhost:3000`.

## Scripts

| Script                 | Descripción                                           |
| ---------------------- | ----------------------------------------------------- |
| `npm run dev`          | Inicia la API en modo observación cargando `.env`     |
| `npm start`            | Inicia la API cargando `.env`                         |
| `npm run lint`         | Analiza el código con ESLint                          |
| `npm run lint:fix`     | Corrige automáticamente los problemas de ESLint       |
| `npm run format`       | Formatea el proyecto con Prettier                     |
| `npm run format:check` | Verifica el formato sin modificar archivos            |
| `npm test`             | Ejecuta las pruebas una vez                           |
| `npm run test:watch`   | Ejecuta las pruebas en modo observación               |
| `npm run infra:up`     | Levanta MySQL y Qdrant con Docker Compose             |
| `npm run infra:down`   | Detiene los contenedores (los volúmenes se conservan) |

## Endpoints de salud

| Método | Ruta            | Descripción                                                           |
| ------ | --------------- | --------------------------------------------------------------------- |
| GET    | `/health`       | Liveness: `200 { status: 'ok', uptime }`                              |
| GET    | `/health/ready` | Readiness: `200` si MySQL y Qdrant responden, `503` en caso contrario |
