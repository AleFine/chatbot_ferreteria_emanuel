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
| `npm run test:integration` | Ejecuta las pruebas de integración contra MySQL y Qdrant |
| `npm run infra:up`         | Levanta MySQL y Qdrant con Docker Compose                |
| `npm run infra:down`       | Detiene los contenedores (los volúmenes se conservan)    |
| `npm run db:migrate`       | Aplica las migraciones pendientes                        |
| `npm run db:seed`          | Carga o actualiza los datos iniciales                    |
| `npm run db:reset`         | Elimina todas las tablas, migra y carga los datos        |
| `npm run kb:index`         | Indexa las FAQ y los productos en Qdrant                 |
| `npm run kb:eval`          | Mide la precisión de la búsqueda semántica               |
| `npm run chat`             | Abre un chat local con el asistente                      |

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

## Base de conocimiento

La búsqueda semántica usa embeddings de OpenAI guardados en dos colecciones de Qdrant:

- `faq_knowledge`: las preguntas frecuentes (pregunta y respuesta), para consultas sobre horarios, pagos, delivery y dudas técnicas.
- `product_catalog`: los productos activos (nombre, descripción y `search_terms`). Qdrant solo guarda el id y el nombre; el precio y el stock se leen siempre de MySQL.

La columna `search_terms` de `products` recoge sinónimos y usos con los que los clientes piden cada producto ("fierro de media", "foco ahorrador", "algo para medir").

La API arranca sin `OPENAI_API_KEY`; solo fallan, con un mensaje claro, las operaciones que necesitan embeddings.

### Indexación

```bash
npm run kb:index                        # FAQ y productos
npm run kb:index -- --only=products     # solo una colección: faqs | products
npm run kb:index -- --force             # vuelve a embeber todo
```

Crea las colecciones si no existen y es idempotente: cada punto guarda un `content_hash` del texto embebido, sus datos y el modelo, y solo se vuelve a embeber lo que cambió. Elimina los puntos de FAQ borradas o de productos inactivos. Al terminar informa cuántos documentos se indexaron, cuántos no cambiaron y cuántos se eliminaron.

Si cambias `EMBEDDING_DIMENSIONS`, elimina las colecciones antes de indexar: el comando falla si encuentra una colección con otra dimensión.

### Evaluación

```bash
npm run kb:eval
```

Envía a OpenAI una lista de consultas coloquiales con la FAQ o el SKU esperado y muestra, por cada una, el primer resultado, su score y si acierta con y sin el umbral configurado. Sirve para calibrar `KB_FAQ_MIN_SCORE` y `KB_PRODUCT_MIN_SCORE`. Requiere haber ejecutado `kb:index`.

Ambos comandos requieren `OPENAI_API_KEY` y terminan con error si falta.

### Variables

| Variable                   | Por defecto              | Descripción                                                 |
| -------------------------- | ------------------------ | ----------------------------------------------------------- |
| `OPENAI_API_KEY`           | (vacía)                  | Clave de la API de OpenAI                                   |
| `OPENAI_EMBEDDING_MODEL`   | `text-embedding-3-small` | Modelo de embeddings                                        |
| `EMBEDDING_DIMENSIONS`     | `1536`                   | Dimensión de los vectores y de las colecciones              |
| `OPENAI_TIMEOUT_MS`        | `30000`                  | Tiempo máximo por solicitud a OpenAI                        |
| `OPENAI_MAX_RETRIES`       | `2`                      | Reintentos ante fallos temporales de OpenAI                 |
| `KB_FAQ_MIN_SCORE`         | `0.40`                   | Similitud coseno mínima para devolver una FAQ               |
| `KB_PRODUCT_MIN_SCORE`     | `0.40`                   | Similitud coseno mínima para devolver un producto           |
| `KB_FAQ_LIMIT`             | `3`                      | Máximo de FAQ por búsqueda                                  |
| `KB_PRODUCT_LIMIT`         | `5`                      | Máximo de productos por búsqueda                            |
| `QDRANT_COLLECTION_PREFIX` | (vacío)                  | Prefijo de las colecciones, p. ej. para aislar otro entorno |

Las pruebas de integración usan un embedder determinista local y colecciones con un prefijo `test_` propio de cada ejecución, que se eliminan al terminar; no llaman a OpenAI.

## Asistente conversacional

El asistente usa la Responses API de OpenAI con function calling: el modelo decide en cada mensaje si necesita datos de la tienda y qué herramienta consultar, sin menús ni clasificadores previos.

| Herramienta                 | Cuándo la usa el modelo                                                      |
| --------------------------- | ---------------------------------------------------------------------------- |
| `search_knowledge_base`     | Horarios, feriados, entregas, pagos, políticas y dudas técnicas              |
| `search_products`           | Existencia, precio, stock y disponibilidad de un producto (una por producto) |
| `register_pending_question` | La consulta es sobre la ferretería pero no hay información para responderla  |

Cada mensaje entrante pasa por `HandleIncomingMessage`:

1. Identifica o crea al cliente y descarta los mensajes repetidos del canal por su identificador.
2. Reutiliza la conversación activa o abre una nueva si superó `CONVERSATION_IDLE_HOURS` sin actividad.
3. Si es el primer contacto y el cliente solo saluda, responde "Hola, ¿en qué puedo ayudarte hoy?" sin llamar al modelo; si trae una consulta, envía el saludo y luego la respuesta.
4. Envía al modelo el prompt de sistema, los últimos `CONTEXT_WINDOW_MESSAGES` mensajes (con las consultas a herramientas de turnos anteriores resumidas), el contexto de la sesión (fecha y hora de Lima, estado de la tienda y datos del cliente) y el mensaje actual.
5. Ejecuta en paralelo las herramientas que pida el modelo, hasta `AGENT_MAX_TOOL_ROUNDS` rondas, y guarda en una transacción las respuestas y una fila por cada llamada a herramienta.

Los mensajes de un mismo cliente se procesan de a uno. Si OpenAI falla o se supera el máximo de rondas, el cliente recibe un mensaje de contingencia y la conversación queda consistente. El prompt de sistema está en `src/modules/assistant/prompts/` y tiene una versión propia.

### Chat local

```bash
npm run chat                    # usuario fijo de la CLI
npm run chat -- --new           # usuario nuevo, para probar el primer contacto
npm run chat -- --user=ana      # usuario indicado
npm run chat -- --new --debug   # muestra las herramientas usadas y los tokens
```

Escribe `/salir` para terminar. También acepta mensajes por tubería, uno por línea:

```bash
printf 'hola\n¿abren el domingo?\n' | npm run chat -- --new --debug
```

Usa el `HandleIncomingMessage` real con el canal `cli` y requiere `OPENAI_API_KEY`, MySQL y Qdrant con las colecciones indexadas. Sin `OPENAI_API_KEY` la API arranca igual y el asistente responde con el mensaje de contingencia.

### Variables del asistente

| Variable                  | Por defecto  | Descripción                                                      |
| ------------------------- | ------------ | ---------------------------------------------------------------- |
| `OPENAI_MODEL`            | `gpt-6-luna` | Modelo conversacional                                            |
| `OPENAI_REASONING_EFFORT` | `low`        | Esfuerzo de razonamiento: `none` a `max`                         |
| `AGENT_MAX_TOOL_ROUNDS`   | `4`          | Rondas de herramientas por mensaje antes de la contingencia      |
| `AGENT_MAX_OUTPUT_TOKENS` | `2048`       | Tope de tokens por respuesta del modelo, razonamiento incluido   |
| `CONTEXT_WINDOW_MESSAGES` | `20`         | Mensajes recientes que recibe el modelo                          |
| `CONVERSATION_IDLE_HOURS` | `24`         | Horas de inactividad tras las que se abre una conversación nueva |

## Endpoints de salud

| Método | Ruta            | Descripción                                                           |
| ------ | --------------- | --------------------------------------------------------------------- |
| GET    | `/health`       | Liveness: `200 { status: 'ok', uptime }`                              |
| GET    | `/health/ready` | Readiness: `200` si MySQL y Qdrant responden, `503` en caso contrario |
