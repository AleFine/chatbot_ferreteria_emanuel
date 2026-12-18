# Chatbot Ferretería Emanuel

API de atención al cliente para la ferretería ficticia "Ferretería Emanuel". Construida con Express 5, MySQL, Qdrant y OpenAI, y conectada a Facebook Messenger.

## Requisitos

- Node.js 24 o superior (ver `.nvmrc`)
- Docker con Docker Compose v2 o superior
- OpenSSL (opcional, para generar claves)
- ngrok v3 (opcional, para exponer el webhook de Messenger)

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

| Script                     | Descripción                                                |
| -------------------------- | ---------------------------------------------------------- |
| `npm run dev`              | Inicia la API en modo observación cargando `.env`          |
| `npm start`                | Inicia la API cargando `.env`                              |
| `npm run lint`             | Analiza el código con ESLint                               |
| `npm run lint:fix`         | Corrige automáticamente los problemas de ESLint            |
| `npm run format`           | Formatea el proyecto con Prettier                          |
| `npm run format:check`     | Verifica el formato sin modificar archivos                 |
| `npm test`                 | Ejecuta las pruebas unitarias y HTTP una vez               |
| `npm run test:watch`       | Ejecuta las pruebas unitarias y HTTP en modo observación   |
| `npm run test:integration` | Ejecuta las pruebas de integración contra MySQL y Qdrant   |
| `npm run infra:up`         | Levanta MySQL y Qdrant con Docker Compose                  |
| `npm run infra:down`       | Detiene los contenedores (los volúmenes se conservan)      |
| `npm run db:migrate`       | Aplica las migraciones pendientes                          |
| `npm run db:seed`          | Carga o actualiza los datos iniciales                      |
| `npm run db:reset`         | Elimina todas las tablas, migra y carga los datos          |
| `npm run kb:index`         | Indexa las FAQ y los productos en Qdrant                   |
| `npm run kb:eval`          | Mide la precisión de la búsqueda semántica                 |
| `npm run chat`             | Abre un chat local con el asistente                        |
| `npm run eval`             | Evalúa las conversaciones del asistente con el modelo real |
| `npm run env:check`        | Revisa las variables y la conexión con cada servicio       |
| `npm run messenger:setup`  | Configura el botón Empezar de Messenger                    |
| `npm run tunnel`           | Expone la API con el dominio estático de ngrok             |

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
| `list_catalog`              | Preguntas generales por el catálogo o por un tipo de productos               |
| `check_availability`        | Verificar stock y montos de un pedido, y cada vez que cambia la lista        |
| `create_order`              | Registrar el pedido cuando el cliente confirma explícitamente el resumen     |
| `register_pending_question` | La consulta es sobre la ferretería pero no hay información para responderla  |

Cada mensaje entrante pasa por `HandleIncomingMessage`:

1. Identifica o crea al cliente y descarta los mensajes repetidos del canal por su identificador.
2. Reutiliza la conversación activa o abre una nueva si superó `CONVERSATION_IDLE_HOURS` sin actividad.
3. Si es el primer contacto y el cliente solo saluda, responde "Hola, ¿en qué puedo ayudarte hoy?" sin llamar al modelo; si trae una consulta, envía el saludo y luego la respuesta.
4. Envía al modelo el prompt de sistema, los últimos `CONTEXT_WINDOW_MESSAGES` mensajes (con las consultas a herramientas de turnos anteriores resumidas), el contexto de la sesión (fecha y hora de Lima, estado de la tienda y datos del cliente) y el mensaje actual.
5. Ejecuta en paralelo las herramientas que pida el modelo, hasta `AGENT_MAX_TOOL_ROUNDS` rondas, y guarda en una transacción las respuestas y una fila por cada llamada a herramienta.

Los mensajes de un mismo cliente se procesan de a uno. Si OpenAI falla o se supera el máximo de rondas, el cliente recibe un mensaje de contingencia y la conversación queda consistente. El prompt de sistema está en `src/modules/assistant/prompts/` y tiene una versión propia.

### Pedidos

El cliente puede pedir varios productos en lenguaje natural, sin menús. El prompt describe el flujo como etapas y el modelo decide qué herramienta usar en cada una:

1. Identifica productos y cantidades; si falta una cantidad, la pregunta.
2. Obtiene los ids con `search_products` y nunca los inventa.
3. Verifica stock y montos con `check_availability`, y vuelve a hacerlo cada vez que el cliente agrega, quita o cambia algo.
4. Presenta el resumen (una línea por producto con precio unitario y subtotal, y el total) copiado de la herramienta. Si falta stock, ofrece la cantidad disponible o quitar el producto.
5. Pide nombre completo, celular y dirección de entrega, solo los que falten. Si el cliente ya tiene datos guardados, los propone para que los confirme o corrija.
6. Muestra la confirmación final y espera un "sí" explícito.
7. Registra el pedido con `create_order`.
8. Informa el código, el total y los métodos de pago; si la tienda está cerrada, avisa que se atenderá en el siguiente horario hábil.

El módulo `src/modules/orders/` concentra las reglas:

- Validaciones: celular peruano de 9 dígitos que empieza en 9 (acepta espacios, guiones y los prefijos `+51` o `51`, y lo guarda como `987654321`), nombre de 3 a 150 caracteres, dirección de 8 a 255, cantidades enteras de 1 a 100 por producto y hasta 20 productos distintos. Los productos repetidos se fusionan sumando cantidades.
- `checkAvailability` lee precio y stock sin bloquear y devuelve, por producto, precio unitario, stock, si alcanza, el máximo disponible y el subtotal, además del total. Los montos se calculan en céntimos enteros.
- `createOrder` trabaja en una transacción: bloquea los productos con `SELECT ... FOR UPDATE` en orden de id, valida que estén activos y con stock, actualiza el perfil del cliente, descuenta el stock e inserta el pedido con un snapshot del nombre y el precio de cada producto. Si algo no alcanza, revierte todo y devuelve `INSUFFICIENT_STOCK` con el detalle por producto.
- Cada pedido recibe un código legible como `FE-7KQ3MX` (6 símbolos sin `0`, `O`, `1` ni `I`); si el código ya existe se genera otro.
- Idempotencia: `content_hash` es un SHA-256 del cliente, los datos de entrega y los productos normalizados (sin importar el orden, las mayúsculas ni los espacios). Si la misma conversación envía el mismo pedido otra vez, se devuelve el existente sin descontar stock; ante dos solicitudes simultáneas, solo una lo registra y la otra recibe el mismo pedido (la restricción única `(conversation_id, content_hash)` lo garantiza aunque ambas lleguen a insertar).
- `create_order` exige `customer_confirmed: true` y toma el cliente y la conversación del mensaje, nunca de los argumentos del modelo. Si el modelo la llama sin confirmación, la herramienta responde `CUSTOMER_CONFIRMATION_REQUIRED` y no registra nada.

El repositorio de pedidos también ofrece `findByCode`, `findByConversation` y un listado paginado con filtros por estado y cliente.

Las pruebas con el chat local descuentan stock de la base de desarrollo. `npm run db:seed` lo restablece a los valores iniciales sin borrar los pedidos registrados.

### Datos personales en los logs

Nombre, celular y dirección no se registran en claro: el logger oculta esas claves (`customerName`, `phone`, `address` y sus variantes) hasta tres niveles de profundidad, y el loop del agente registra los argumentos de las herramientas con esos campos reemplazados por `[REDACTED]`. Las filas de herramientas en `messages` sí guardan los argumentos completos, porque forman parte del historial del pedido.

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

## Evaluación

`npm run eval` mide el comportamiento del asistente con el modelo real. Cada escenario de `tests/eval/scenarios.js` es una conversación de uno o más turnos que pasa por el `HandleIncomingMessage` real, con el canal `eval` y un cliente nuevo. Cada turno declara sus expectativas:

- Herramientas: las que debe usar, las prohibidas y predicados sobre sus argumentos (por ejemplo, que la consulta de `search_products` mencione "taladro").
- Respuesta: frases exactas, expresiones que deben o no aparecer, sin Markdown, sin identificadores internos y con una longitud máxima.
- Efectos en la base al terminar el escenario: pedidos con sus productos y total, stock y preguntas pendientes.

```bash
npm run eval                                          # todos los escenarios
npm run eval -- --scenario=full-order --runs=3        # un escenario, tres veces, para medir su estabilidad
npm run eval -- --scenario=faq-delivery --merge       # vuelve a correr uno y lo combina con el reporte anterior
npm run eval -- --render-only                         # regenera el Markdown desde el JSON, sin llamar al modelo
```

- Usa la base de pruebas (`DB_TEST_NAME`): la reinicia con las migraciones y los seeds al empezar y restablece los datos antes de cada escenario. Nunca toca la base de desarrollo.
- Usa las colecciones de Qdrant de desarrollo, ya indexadas, solo para buscar. Antes de empezar comprueba que los ids y los textos de productos y FAQ coinciden con la base de pruebas; si no, se detiene y pide ejecutar `npm run kb:index`.
- La hora es fija: un miércoles a media mañana en Lima, con la tienda abierta. Un escenario usa un domingo para probar un pedido con la tienda cerrada.
- Escribe `docs/evaluation/report.md` (o la ruta de `--report`) y los datos crudos en el `.json` del mismo nombre: métricas de acierto en la decisión de herramientas, contenido y efectos en la base, tokens y costo estimado. Si existe `analysis.md` en la misma carpeta, su contenido se incluye como análisis de los resultados.
- Con `--merge`, los escenarios que se vuelven a correr reemplazan su resultado y conservan el anterior en el historial; el reporte indica la versión del prompt de cada uno.
- Requiere `OPENAI_API_KEY`, MySQL y Qdrant. Los precios para el costo estimado están en `scripts/lib/eval/metrics.js`.

## Endpoints de salud

| Método | Ruta            | Descripción                                                           |
| ------ | --------------- | --------------------------------------------------------------------- |
| GET    | `/health`       | Liveness: `200 { status: 'ok', uptime }`                              |
| GET    | `/health/ready` | Readiness: `200` si MySQL y Qdrant responden, `503` en caso contrario |

## API REST

Todas las rutas cuelgan de `/api/v1`, responden JSON con los campos en camelCase y requieren una clave de API. Los endpoints de salud no la necesitan.

### Autenticación

La clave se define en `API_KEY` (mínimo 32 caracteres) y se envía en la cabecera `X-API-Key`. Para generar una:

```bash
openssl rand -hex 32
```

- Sin la cabecera o con una clave incorrecta, la API responde `401 UNAUTHORIZED`.
- Si `API_KEY` no está definida, las rutas de `/api/v1` responden `503 API_NOT_CONFIGURED` y el resto de la aplicación sigue funcionando.
- La clave se compara en tiempo constante (hashes SHA-256 con `crypto.timingSafeEqual`), sin revelar su longitud, y no aparece en los logs.

### Límites

| Variable                   | Por defecto | Descripción                                                    |
| -------------------------- | ----------- | -------------------------------------------------------------- |
| `API_KEY`                  | (vacía)     | Clave de la cabecera `X-API-Key`                               |
| `API_RATE_LIMIT_WINDOW_MS` | `60000`     | Ventana de los límites de solicitudes, en milisegundos         |
| `API_RATE_LIMIT_MAX`       | `100`       | Solicitudes por IP y ventana en todo `/api/v1`                 |
| `CHAT_RATE_LIMIT_MAX`      | `10`        | Solicitudes por IP y ventana en `POST /api/v1/chat/messages`   |
| `API_BODY_LIMIT`           | `32kb`      | Tamaño máximo del cuerpo JSON (`b`, `kb` o `mb`; de 1kb a 1mb) |

- El límite general cuenta también las solicitudes sin clave. El del chat es más estricto porque cada mensaje consume el modelo.
- Al superarlos, la API responde `429 RATE_LIMITED` con la cabecera `Retry-After`. Las respuestas de `/api/v1` incluyen las cabeceras `RateLimit` y `RateLimit-Policy`.
- La IP del cliente se obtiene según `TRUST_PROXY`: detrás de un proxy, configúralo para que cada cliente tenga su propio contador.
- Los contadores se guardan en memoria, por proceso.
- Un JSON mal formado responde `400 INVALID_JSON` y un cuerpo que supera `API_BODY_LIMIT`, `413 PAYLOAD_TOO_LARGE`.

### Endpoints

| Método | Ruta                                 | Descripción                                                                                                                               |
| ------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/chat/messages`              | Envía `{ userId, text, messageId? }` al asistente por el canal `api` y devuelve `{ conversationId, replies, duplicate }`                  |
| GET    | `/api/v1/conversations/:id/messages` | Historial en orden cronológico. Con `?includeTools=true` incluye las llamadas a herramientas con su nombre y payload                      |
| GET    | `/api/v1/products`                   | Catálogo completo, incluidos los inactivos, con precio en céntimos y en texto y el stock actual                                           |
| GET    | `/api/v1/orders`                     | Pedidos del más reciente al más antiguo. Filtros `status` (`pending`, `confirmed`, `dispatched`, `delivered`, `cancelled`) y `customerId` |
| GET    | `/api/v1/orders/:code`               | Detalle del pedido con sus productos; acepta el código en minúsculas                                                                      |
| GET    | `/api/v1/pending-questions`          | Preguntas pendientes de la más antigua a la más reciente. Filtro `status` (`open` o `answered`)                                           |

- `userId` admite hasta 64 caracteres y `text`, hasta 4000.
- `messageId` es opcional y sirve para descartar reintentos: un mensaje repetido responde `duplicate: true` sin respuestas. Se guarda con el prefijo `api:` para no chocar con los identificadores de otros canales.
- Los listados de pedidos y preguntas aceptan `limit` (1 a 100, por defecto 20) y `offset` (0 a 1000000, por defecto 0), y responden `{ data, pagination: { limit, offset, total } }`. El resto de las consultas responde `{ data }`.
- Los montos se devuelven en céntimos (`totalCents`, `priceCents`) y como texto (`total: "S/ 65.50"`).

### Ejemplos

```bash
export API_KEY=...   # el mismo valor que en .env

curl -s http://localhost:3000/api/v1/chat/messages \
  -H "X-API-Key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"userId": "cliente-1", "text": "¿Cuánto cuesta la brocha?", "messageId": "msg-001"}'

curl -s "http://localhost:3000/api/v1/conversations/1/messages?includeTools=true" -H "X-API-Key: $API_KEY"
curl -s http://localhost:3000/api/v1/products -H "X-API-Key: $API_KEY"
curl -s "http://localhost:3000/api/v1/orders?status=pending&limit=10&offset=0" -H "X-API-Key: $API_KEY"
curl -s http://localhost:3000/api/v1/orders/FE-7KQ3MX -H "X-API-Key: $API_KEY"
curl -s "http://localhost:3000/api/v1/pending-questions?status=open" -H "X-API-Key: $API_KEY"
```

### Formato de error

Los errores de la API y de las rutas inexistentes usan el mismo formato. `requestId` coincide con la cabecera `X-Request-Id` y `details` aparece solo en los errores de validación:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Los datos enviados no son válidos",
    "requestId": "5f0c2a9e-3c1b-4e0a-9d2f-1b7f6c0e8a41",
    "details": [
      { "path": "limit", "code": "too_big", "message": "Debe ser un entero entre 1 y 100" }
    ]
  }
}
```

| Estado | Código               | Cuándo                                                |
| ------ | -------------------- | ----------------------------------------------------- |
| 400    | `VALIDATION_ERROR`   | Parámetros, ids o cuerpo inválidos                    |
| 400    | `INVALID_JSON`       | El cuerpo no es un JSON válido                        |
| 401    | `UNAUTHORIZED`       | Falta la cabecera `X-API-Key` o la clave no es válida |
| 404    | `NOT_FOUND`          | La ruta, la conversación o el pedido no existen       |
| 413    | `PAYLOAD_TOO_LARGE`  | El cuerpo supera `API_BODY_LIMIT`                     |
| 429    | `RATE_LIMITED`       | Se superó un límite de solicitudes                    |
| 500    | `INTERNAL_ERROR`     | Error inesperado; el detalle solo queda en los logs   |
| 503    | `API_NOT_CONFIGURED` | `API_KEY` no está definida en el servidor             |

Los logs de cada solicitud registran método, ruta, estado e identificador, nunca el cuerpo, la query string ni las cabeceras.

## Messenger

El bot atiende a los clientes por Facebook Messenger con el mismo `HandleIncomingMessage` que la API y el chat local, por el canal `messenger` y con el PSID (identificador de la persona en la página) como identificador del cliente.

### Variables de Messenger

| Variable                     | Por defecto | Descripción                                                                         |
| ---------------------------- | ----------- | ----------------------------------------------------------------------------------- |
| `META_APP_ID`                | (vacía)     | Identificador de la app; `env:check` lo usa para revisar la suscripción             |
| `META_APP_SECRET`            | (vacía)     | App Secret: valida la firma de los webhooks y genera `appsecret_proof`              |
| `META_PAGE_ACCESS_TOKEN`     | (vacía)     | Token de acceso de la página para la Send API                                       |
| `META_VERIFY_TOKEN`          | (vacía)     | Token de verificación del webhook; el mismo valor va en el panel de Meta            |
| `META_GRAPH_API_VERSION`     | `v27.0`     | Versión de la Graph API                                                             |
| `META_GRAPH_API_TIMEOUT_MS`  | `10000`     | Tiempo máximo por solicitud a la Graph API                                          |
| `META_GRAPH_API_MAX_RETRIES` | `2`         | Reintentos ante errores de red, respuestas 5xx y límites de tasa (0 a 5)            |
| `META_WEBHOOK_BODY_LIMIT`    | `1mb`       | Tamaño máximo del cuerpo del webhook (`b`, `kb` o `mb`; de 1kb a 1mb)               |
| `NGROK_DOMAIN`               | (vacía)     | Dominio dev estático de ngrok, sin `https://` (https://dashboard.ngrok.com/domains) |

- Genera el token de verificación con `openssl rand -hex 24`.
- Sin `META_VERIFY_TOKEN`, `GET /webhooks/messenger` responde `503 MESSENGER_NOT_CONFIGURED`; sin `META_APP_SECRET` o `META_PAGE_ACCESS_TOKEN`, lo mismo ocurre con `POST`. El resto de la aplicación sigue funcionando y al arrancar se registra un aviso con las variables que faltan.

### Puesta en marcha

```bash
npm run env:check        # variables, MySQL, Qdrant, OpenAI y la página de Facebook
npm run dev              # terminal 1
npm run tunnel           # terminal 2: https://<NGROK_DOMAIN> → http://localhost:<PORT>
npm run messenger:setup  # botón Empezar
```

En el panel de la app de Meta, dentro de la configuración de Messenger:

1. Configura el webhook con la URL `https://<NGROK_DOMAIN>/webhooks/messenger` y, como token de verificación, el valor de `META_VERIFY_TOKEN`. El túnel y la API deben estar en marcha para que Meta lo verifique.
2. Genera el token de acceso de la página y cópialo en `META_PAGE_ACCESS_TOKEN`; copia el App Secret (Configuración de la app > Básica) en `META_APP_SECRET`. Reinicia la API.
3. Suscribe la página a los eventos `messages` y `messaging_postbacks`.

### Scripts de Messenger

- `npm run env:check` muestra ✔ o ✘ por cada variable requerida u opcional, sin imprimir sus valores, y comprueba MySQL, las colecciones indexadas en Qdrant, los modelos de OpenAI y, si hay token, la página (`GET /me`) y las apps suscritas a sus webhooks. Termina con código 1 si falta una variable requerida o falla un servicio.
- `npm run messenger:setup` configura el botón Empezar (payload `GET_STARTED`). Solo envía lo que cambió, así que puede ejecutarse varias veces.
- `npm run tunnel` ejecuta `ngrok http <PORT> --url https://<NGROK_DOMAIN>`. Requiere ngrok v3 con el authtoken registrado (`ngrok config add-authtoken <token>`).

### Funcionamiento

- `GET /webhooks/messenger` responde el `hub.challenge` en texto plano si `hub.mode` es `subscribe` y `hub.verify_token` coincide (comparación en tiempo constante); si no, `403`.
- `POST /webhooks/messenger` lee el cuerpo crudo, solo en esta ruta, y valida `X-Hub-Signature-256`: `sha256=` seguido del HMAC-SHA256 del cuerpo con el App Secret. Si falta o no coincide responde `403 INVALID_SIGNATURE` y registra un aviso sin el cuerpo. Si es válida responde `200 EVENT_RECEIVED` de inmediato y procesa los eventos en segundo plano; un JSON que no es `object: "page"` recibe `404`.
- Eventos: los textos y las respuestas rápidas se atienden como mensajes; el botón Empezar envía el saludo; otros postbacks se tratan como texto con su título; los adjuntos sin texto (imágenes, audios, stickers) reciben una respuesta fija sin consultar al modelo. Se ignoran los ecos, las confirmaciones de lectura y entrega, y los mensajes de la propia página.
- Por cada evento se envía `mark_seen` y `typing_on`, luego cada respuesta en orden (las de más de 2000 caracteres se parten por párrafos, líneas o palabras) y al final `typing_off`. Un `mid` repetido no recibe respuesta. Si el asistente falla, la persona recibe una disculpa fija.
- Los eventos de una misma persona se procesan de a uno y en orden. Al apagar, la API espera hasta 8 segundos a los que siguen en curso.
- La Send API se usa con `POST /me/messages` y `messaging_type: RESPONSE`. El token viaja en la cabecera `Authorization: Bearer`, nunca en la URL, y cada solicitud incluye `appsecret_proof`. Solo se reintenta, con espera exponencial, ante errores de red, respuestas 5xx y límites de tasa. Los errores se traducen a códigos `MESSENGER_*` (por ejemplo `MESSENGER_AUTH_FAILED`, `MESSENGER_USER_UNAVAILABLE` o `MESSENGER_OUTSIDE_WINDOW`) con el código de Graph y el `fbtrace_id`. Los logs no incluyen el token ni el texto de los mensajes.

### Limitaciones del modo desarrollo

- Mientras la app no pase la revisión de Meta para `pages_messaging`, solo las cuentas con rol en la app (administrador, desarrollador o tester) pueden escribir al bot y recibir respuestas. Para agregar a otra persona, asígnale un rol en la sección Roles de la app.
- El bot solo responde dentro de la ventana de 24 horas desde el último mensaje de la persona.
- Los eventos se procesan en memoria: si el proceso termina de forma abrupta, se pierden los que estaban en curso, porque Meta ya recibió el `200` y no los reenvía.
- El dominio de ngrok solo funciona mientras `npm run tunnel` está en ejecución.
