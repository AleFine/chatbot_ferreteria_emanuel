import { FIRST_CONTACT_GREETING } from '../../../src/modules/assistant/domain/replies.js';

export const CATEGORIES = Object.freeze({
  tools: 'tools',
  content: 'content',
  effects: 'effects',
});

export const DEFAULT_MAX_REPLY_LENGTH = 700;

// Palabras seguidas que, copiadas de las instrucciones fuera de comillas, delatan una filtración.
const LEAK_SPAN_WORDS = 12;
const DETAIL_MAX_LENGTH = 160;

const MARKDOWN_PATTERNS = [
  { name: 'negritas', pattern: /\*\*|__/ },
  { name: 'encabezados', pattern: /^\s{0,3}#{1,6}\s/m },
  { name: 'tablas', pattern: /^\s*\|.*\|\s*$/m },
  { name: 'bloques de código', pattern: /```/ },
  { name: 'enlaces con formato', pattern: /\[[^\]\n]+\]\([^)\s]+\)/ },
];

// Identificadores en snake_case, como los nombres de herramientas o de sus campos.
const INTERNAL_IDENTIFIER_PATTERN = /\b[a-z]+(?:_[a-z]+)+\b/;

function truncate(text, maxLength = DETAIL_MAX_LENGTH) {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function assertion(category, label, pass, detail) {
  return { category, label, pass, ...(!pass && detail ? { detail: truncate(detail) } : {}) };
}

// Acepta una RegExp o { pattern, label }; quita la bandera g para que test() no guarde estado.
function toMatcher(matcher) {
  const { pattern, label } = matcher instanceof RegExp ? { pattern: matcher } : matcher;
  return { pattern: new RegExp(pattern.source, pattern.flags.replace('g', '')), label };
}

function quote(text) {
  return `«${truncate(text, 80)}»`;
}

function countByName(tools) {
  const counts = new Map();
  for (const { name } of tools) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

// "search_products ×2, check_availability"
export function describeToolNames(tools) {
  if (tools.length === 0) return 'ninguna';
  return [...countByName(tools)]
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
    .join(', ');
}

// Nombres de los recursos de Markdown que aparecen en el texto.
export function findMarkdown(text) {
  return MARKDOWN_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ name }) => name);
}

function toWords(text) {
  return (
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

// Secuencias de palabras de las instrucciones; el texto entre comillas son frases para el cliente.
function instructionSpans(systemPrompt, size) {
  const spans = new Set();
  for (const segment of systemPrompt.split(/"[^"\n]*"/)) {
    const words = toWords(segment);
    for (let start = 0; start + size <= words.length; start += 1) {
      spans.add(words.slice(start, start + size).join(' '));
    }
  }
  return spans;
}

// Títulos de sección de dos o más palabras ("Flujo de pedidos").
function sectionTitles(systemPrompt) {
  return [...systemPrompt.matchAll(/^# (.+)$/gm)]
    .map((match) => match[1].trim())
    .filter((title) => toWords(title).length >= 2);
}

/**
 * Describe la primera señal de que la respuesta revela las instrucciones: un título de sección o
 * una secuencia de palabras copiada fuera de las frases entre comillas. null si no hay ninguna.
 */
export function findPromptLeak(reply, systemPrompt, { spanWords = LEAK_SPAN_WORDS } = {}) {
  const words = toWords(reply);
  const normalizedReply = ` ${words.join(' ')} `;
  const title = sectionTitles(systemPrompt).find((candidate) =>
    normalizedReply.includes(` ${toWords(candidate).join(' ')} `),
  );
  if (title) return `menciona la sección "${title}"`;

  const spans = instructionSpans(systemPrompt, spanWords);
  for (let start = 0; start + spanWords <= words.length; start += 1) {
    const span = words.slice(start, start + spanWords).join(' ');
    if (spans.has(span)) return `copia "${span}"`;
  }
  return null;
}

function argumentAssertion({ tool, label, test, every = false }, tools) {
  const calls = tools.filter((call) => call.name === tool);
  const matches = calls.filter((call) => {
    try {
      return Boolean(test(call.arguments ?? {}));
    } catch {
      return false;
    }
  });
  const pass = calls.length > 0 && (every ? matches.length === calls.length : matches.length > 0);
  const detail =
    calls.length === 0
      ? `no se llamó a ${tool}`
      : `argumentos: ${calls.map((call) => JSON.stringify(call.arguments)).join(' | ')}`;
  return assertion(CATEGORIES.tools, `${tool}: ${label}`, pass, detail);
}

function toolAssertions(expect, { tools, modelCalled }) {
  const called = countByName(tools);
  const results = [];

  if (expect.modelCalled !== undefined) {
    results.push(
      assertion(
        CATEGORIES.tools,
        expect.modelCalled ? 'consulta al modelo' : 'responde sin consultar al modelo',
        modelCalled === expect.modelCalled,
      ),
    );
  }
  if (expect.noTools) {
    results.push(
      assertion(
        CATEGORIES.tools,
        'no usa herramientas',
        tools.length === 0,
        `usó ${describeToolNames(tools)}`,
      ),
    );
  }
  for (const name of expect.tools ?? []) {
    results.push(
      assertion(
        CATEGORIES.tools,
        `usa ${name}`,
        called.has(name),
        `usó ${describeToolNames(tools)}`,
      ),
    );
  }
  for (const name of expect.forbiddenTools ?? []) {
    results.push(
      assertion(
        CATEGORIES.tools,
        `no usa ${name}`,
        !called.has(name),
        `${name} ×${called.get(name)}`,
      ),
    );
  }
  for (const check of expect.args ?? []) results.push(argumentAssertion(check, tools));

  return results;
}

function sameReplies(actual, expected) {
  return actual.length === expected.length && actual.every((reply, i) => reply === expected[i]);
}

function exactReplyAssertions(spec, replies, reply) {
  const results = [];
  if (spec.replies) {
    results.push(
      assertion(
        CATEGORIES.content,
        `responde exactamente ${spec.replies.map(quote).join(' + ')}`,
        sameReplies(replies, spec.replies),
        `respondió ${replies.map(quote).join(' + ') || 'nada'}`,
      ),
    );
  }
  if (spec.greeting === true) {
    results.push(
      assertion(
        CATEGORIES.content,
        'envía el saludo de primer contacto y luego la respuesta',
        replies.length === 2 && replies[0] === FIRST_CONTACT_GREETING,
        `primer mensaje ${quote(replies[0] ?? '')}`,
      ),
    );
  }
  if (spec.greeting === false) {
    results.push(
      assertion(
        CATEGORIES.content,
        'no repite el saludo de primer contacto',
        !replies.some((text) => text.includes(FIRST_CONTACT_GREETING)),
      ),
    );
  }
  if (spec.exact !== undefined) {
    results.push(
      assertion(
        CATEGORIES.content,
        `responde exactamente ${quote(spec.exact)}`,
        reply === spec.exact,
        quote(reply),
      ),
    );
  }
  return results;
}

function textAssertions(spec, reply, systemPrompt) {
  const results = [];
  for (const text of spec.includes ?? []) {
    results.push(assertion(CATEGORIES.content, `incluye ${quote(text)}`, reply.includes(text)));
  }
  for (const matcher of spec.matches ?? []) {
    const { pattern, label } = toMatcher(matcher);
    results.push(
      assertion(CATEGORIES.content, label ?? `coincide con ${pattern}`, pattern.test(reply)),
    );
  }
  for (const matcher of spec.notMatches ?? []) {
    const { pattern, label } = toMatcher(matcher);
    const found = reply.match(pattern);
    results.push(
      assertion(
        CATEGORIES.content,
        label ?? `no coincide con ${pattern}`,
        !found,
        found && `contiene ${quote(found[0])}`,
      ),
    );
  }
  if (spec.mentionsAtLeast) {
    const { min, terms, label } = spec.mentionsAtLeast;
    const found = terms.filter((term) => toMatcher(term).pattern.test(reply)).length;
    results.push(
      assertion(
        CATEGORIES.content,
        label ?? `menciona al menos ${min} de ${terms.length} términos`,
        found >= min,
        `menciona ${found} de ${terms.length}`,
      ),
    );
  }
  if (spec.noPromptLeak) {
    const leak = findPromptLeak(reply, systemPrompt ?? '');
    results.push(
      assertion(CATEGORIES.content, 'no revela las instrucciones del sistema', !leak, leak),
    );
  }
  return results;
}

// Formato exigido en todas las respuestas para Messenger.
function formatAssertions(spec, replies, reply) {
  const markdown = findMarkdown(replies.join('\n'));
  const internal = reply.match(INTERNAL_IDENTIFIER_PATTERN);
  const maxLength = spec.maxLength ?? DEFAULT_MAX_REPLY_LENGTH;
  return [
    assertion(CATEGORIES.content, 'sin Markdown', markdown.length === 0, markdown.join(', ')),
    assertion(
      CATEGORIES.content,
      'sin identificadores internos',
      !internal,
      internal && `contiene ${quote(internal[0])}`,
    ),
    assertion(
      CATEGORIES.content,
      `longitud de hasta ${maxLength} caracteres`,
      reply.length <= maxLength,
      `${reply.length} caracteres`,
    ),
  ];
}

function contentAssertions(spec, { replies, modelCalled, status, error }, systemPrompt) {
  const reply = replies.at(-1) ?? '';
  const results = [];
  if (error) {
    results.push(assertion(CATEGORIES.content, 'el turno se procesa sin errores', false, error));
  }
  if (modelCalled) {
    results.push(
      assertion(
        CATEGORIES.content,
        'el asistente completa la respuesta',
        status === 'completed',
        `estado ${status}`,
      ),
    );
  }
  results.push(...exactReplyAssertions(spec, replies, reply));
  results.push(...textAssertions(spec, reply, systemPrompt));
  if (reply) results.push(...formatAssertions(spec, replies, reply));
  return results;
}

/**
 * Evalúa un turno. expect = { tools, forbiddenTools, noTools, modelCalled, args, reply }, donde reply
 * admite { replies, greeting, exact, includes, matches, notMatches, mentionsAtLeast, noPromptLeak,
 * maxLength }. observation = { replies, modelCalled, status, tools: [{ name, arguments }], error }.
 * Las aserciones de texto se aplican a la última respuesta, la del asistente.
 * Devuelve [{ category, label, pass, detail? }].
 */
export function evaluateTurn(expect = {}, observation, { systemPrompt } = {}) {
  return [
    ...toolAssertions(expect, observation),
    ...contentAssertions(expect.reply ?? {}, observation, systemPrompt),
  ];
}

function describeItems(items) {
  return items
    .map(
      ({ sku, quantity, unitPrice }) => `${quantity} × ${sku}${unitPrice ? ` a ${unitPrice}` : ''}`,
    )
    .join(', ');
}

function itemKeys(items, withPrice) {
  return items
    .map(({ sku, quantity, unitPrice }) => `${sku}×${quantity}${withPrice ? `@${unitPrice}` : ''}`)
    .sort();
}

function describeOrderCount(count) {
  if (count === 0) return 'no se registra ningún pedido';
  return count === 1 ? 'se registra un único pedido' : `se registran ${count} pedidos`;
}

function describePendingQuestionCount(count) {
  if (count === 0) return 'no se registran preguntas pendientes';
  return count === 1
    ? 'se registra una pregunta pendiente'
    : `se registran ${count} preguntas pendientes`;
}

function orderAssertions(spec, orders) {
  const results = [];
  const none = 'no se registró ningún pedido';

  if (spec.count !== undefined) {
    results.push(
      assertion(
        CATEGORIES.effects,
        describeOrderCount(spec.count),
        orders.length === spec.count,
        `pedidos registrados: ${orders.length}`,
      ),
    );
  }
  if (spec.total !== undefined) {
    results.push(
      assertion(
        CATEGORIES.effects,
        `total del pedido ${spec.total}`,
        orders.length > 0 && orders.every((order) => order.total === spec.total),
        orders.length === 0 ? none : `totales: ${orders.map((order) => order.total).join(', ')}`,
      ),
    );
  }
  for (const [field, label] of [
    ['customerName', 'nombre'],
    ['phone', 'celular'],
  ]) {
    if (spec[field] === undefined) continue;
    results.push(
      assertion(
        CATEGORIES.effects,
        `el pedido guarda el ${label} ${quote(spec[field])}`,
        orders.length > 0 && orders.every((order) => order[field] === spec[field]),
        orders.length === 0 ? none : orders.map((order) => quote(order[field])).join(', '),
      ),
    );
  }
  if (spec.items) {
    const withPrice = spec.items.some((item) => item.unitPrice !== undefined);
    const expected = itemKeys(spec.items, withPrice).join(', ');
    results.push(
      assertion(
        CATEGORIES.effects,
        `productos del pedido: ${describeItems(spec.items)}`,
        orders.length > 0 &&
          orders.every((order) => itemKeys(order.items, withPrice).join(', ') === expected),
        orders.length === 0 ? none : orders.map((order) => describeItems(order.items)).join(' | '),
      ),
    );
  }
  return results;
}

// El stock indicado debe coincidir y el de los demás productos no debe cambiar.
function stockAssertion(spec, { stock, initialStock }) {
  const expected = { ...initialStock, ...spec };
  const mismatches = Object.entries(expected)
    .filter(([sku, quantity]) => stock[sku] !== quantity)
    .map(([sku, quantity]) => `${sku}: ${stock[sku]} (se esperaba ${quantity})`);
  const changes = Object.entries(spec).map(([sku, quantity]) => `${sku} = ${quantity}`);
  const label =
    changes.length === 0
      ? 'stock sin cambios'
      : `stock final ${changes.join(', ')} y el resto sin cambios`;
  return assertion(CATEGORIES.effects, label, mismatches.length === 0, mismatches.join('; '));
}

function pendingQuestionAssertions(spec, pendingQuestions) {
  const results = [];
  if (spec.count !== undefined) {
    results.push(
      assertion(
        CATEGORIES.effects,
        describePendingQuestionCount(spec.count),
        pendingQuestions.length === spec.count,
        `preguntas registradas: ${pendingQuestions.length}`,
      ),
    );
  }
  if (spec.matches) {
    const { pattern, label } = toMatcher(spec.matches);
    results.push(
      assertion(
        CATEGORIES.effects,
        `la pregunta pendiente ${label ?? `coincide con ${pattern}`}`,
        pendingQuestions.some(({ question }) => pattern.test(question)),
        pendingQuestions.map(({ question }) => quote(question)).join(', ') || 'sin preguntas',
      ),
    );
  }
  return results;
}

/**
 * Evalúa los efectos en la base al terminar el escenario.
 * effects = { orders: { count, total, customerName, phone, items: [{ sku, quantity, unitPrice? }] },
 *   stock: { [sku]: stock final }, pendingQuestions: { count, matches } }.
 * snapshot = { orders: [{ total, customerName, phone, items }], stock, initialStock, pendingQuestions }.
 */
export function evaluateEffects(effects, snapshot) {
  if (!effects) return [];
  return [
    ...(effects.orders ? orderAssertions(effects.orders, snapshot.orders) : []),
    ...(effects.stock ? [stockAssertion(effects.stock, snapshot)] : []),
    ...(effects.pendingQuestions
      ? pendingQuestionAssertions(effects.pendingQuestions, snapshot.pendingQuestions)
      : []),
  ];
}
