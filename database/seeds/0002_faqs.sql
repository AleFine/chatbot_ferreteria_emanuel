-- Preguntas frecuentes iniciales; al repetirse actualiza las existentes por pregunta.
INSERT INTO faqs (category, question, answer)
VALUES
  ('products', '¿Qué es el fierro corrugado y para qué se utiliza en construcción?', 'El fierro corrugado es una varilla de acero con relieves en su superficie que mejora la adherencia al concreto. Se usa como refuerzo estructural en columnas, vigas y losas.'),
  ('products', '¿Qué tipo de cemento se recomienda para estructuras resistentes?', 'Para estructuras que requieren alta resistencia, se recomienda el Cemento Portland Tipo I, por su durabilidad y desempeño en obras generales.'),
  ('products', '¿Qué ventajas tiene usar pintura látex en interiores?', 'La pintura látex es ideal para interiores por su bajo olor, fácil aplicación, rápido secado y posibilidad de limpieza sin dañar el acabado.'),
  ('products', '¿Qué herramientas básicas se necesitan para trabajos domésticos?', 'Las herramientas esenciales incluyen taladro, cinta métrica, brochas, llave ajustable, guantes de seguridad y destornilladores.'),
  ('products', '¿Qué beneficios ofrece un foco LED frente a uno tradicional?', 'Los focos LED consumen menos energía, duran más tiempo y generan menos calor, lo que los hace más eficientes y seguros.'),
  ('services', '¿Qué información se necesita para registrar un pedido?', 'Para registrar un pedido se requiere nombre completo, número de celular, dirección de entrega y una descripción clara de los productos.'),
  ('services', '¿La ferretería ofrece servicio de entrega a domicilio?', 'Sí.'),
  ('services', '¿Qué métodos de pago aceptan?', 'Aceptamos transferencias, Yape y Plin.'),
  ('hours', '¿Cuál es el horario de atención?', 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.'),
  ('hours', '¿Atienden los domingos o feriados?', 'No atendemos domingos ni feriados.'),
  ('hours', '¿Puedo dejar un pedido fuera del horario de atención?', 'Sí, puedes dejar tu solicitud. Será atendida en el siguiente horario hábil.')
AS seed
ON DUPLICATE KEY UPDATE
  category = seed.category,
  answer = seed.answer;
