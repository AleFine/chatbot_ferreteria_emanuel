// Consultas como las escribiría un cliente; expected es la pregunta de la FAQ o el SKU esperado,
// y null indica que ningún resultado debería superar el umbral.
export const FAQ_CASES = [
  { query: '¿abren el domingo?', expected: '¿Atienden los domingos o feriados?' },
  { query: '¿atienden en feriado?', expected: '¿Atienden los domingos o feriados?' },
  { query: '¿a qué hora abren?', expected: '¿Cuál es el horario de atención?' },
  { query: '¿hasta qué hora atienden los sábados?', expected: '¿Cuál es el horario de atención?' },
  {
    query: '¿hacen envíos a domicilio?',
    expected: '¿La ferretería ofrece servicio de entrega a domicilio?',
  },
  {
    query: '¿me lo pueden llevar a mi casa?',
    expected: '¿La ferretería ofrece servicio de entrega a domicilio?',
  },
  { query: '¿aceptan yape?', expected: '¿Qué métodos de pago aceptan?' },
  { query: '¿puedo pagar con plin o transferencia?', expected: '¿Qué métodos de pago aceptan?' },
  {
    query: '¿qué datos necesitan para hacer mi pedido?',
    expected: '¿Qué información se necesita para registrar un pedido?',
  },
  {
    query: '¿puedo dejar mi pedido en la noche?',
    expected: '¿Puedo dejar un pedido fuera del horario de atención?',
  },
  {
    query: '¿para qué sirve el fierro corrugado?',
    expected: '¿Qué es el fierro corrugado y para qué se utiliza en construcción?',
  },
  {
    query: '¿qué cemento me recomiendas para una losa?',
    expected: '¿Qué tipo de cemento se recomienda para estructuras resistentes?',
  },
  {
    query: '¿la pintura látex sirve para dentro de la casa?',
    expected: '¿Qué ventajas tiene usar pintura látex en interiores?',
  },
  {
    query: '¿qué herramientas debo tener para arreglos en la casa?',
    expected: '¿Qué herramientas básicas se necesitan para trabajos domésticos?',
  },
  {
    query: '¿los focos led de verdad ahorran luz?',
    expected: '¿Qué beneficios ofrece un foco LED frente a uno tradicional?',
  },
  { query: '¿venden pollo a la brasa?', expected: null },
];

export const PRODUCT_CASES = [
  { query: 'necesito fierro de media', expected: 'FIE-CORRUGADO-1-2-9M' },
  { query: 'varilla de media', expected: 'FIE-CORRUGADO-1-2-9M' },
  { query: 'un foco ahorrador', expected: 'FOC-LED-12W-E27' },
  { query: 'algo para medir', expected: 'CIN-METRICA-5M' },
  { query: 'una wincha de 5 metros', expected: 'CIN-METRICA-5M' },
  { query: 'una bolsa de cemento', expected: 'CEM-PORTLAND-I-42KG' },
  { query: 'pintura blanca para la pared', expected: 'PIN-LATEX-BLANCA-1GL' },
  { query: 'brocha para pintar', expected: 'BRO-SINTETICA-2' },
  { query: 'algo para hacer huecos en la pared', expected: 'TAL-PERCUTOR-710W' },
  { query: 'llave para tubos', expected: 'LLA-STILLSON-14' },
  { query: 'guantes para trabajar', expected: 'GUA-NITRILO-PAR' },
  { query: 'clavos para madera', expected: 'CLA-ACERO-2-1KG' },
  { query: 'pegamento para tubo', expected: null },
  { query: 'una laptop', expected: null },
];
