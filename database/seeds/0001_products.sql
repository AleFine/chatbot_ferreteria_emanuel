-- Catálogo inicial; al repetirse actualiza los productos existentes por sku.
INSERT INTO products (sku, name, description, unit, price, stock, is_active)
VALUES
  ('CEM-PORTLAND-I-42KG', 'Cemento Portland Tipo I (Bolsa 42.5 kg)', 'Cemento de alta resistencia ideal para estructuras, muros y pisos.', 'bolsa', 28.50, 10, TRUE),
  ('FIE-CORRUGADO-1-2-9M', 'Fierro Corrugado 1/2" x 9 m', 'Varilla de acero corrugado para refuerzo de concreto en obras de construcción.', 'unidad', 32.00, 10, TRUE),
  ('CLA-ACERO-2-1KG', 'Clavo de acero 2" (caja x 1 kg)', 'Clavos galvanizados para carpintería y estructuras livianas.', 'caja', 9.90, 10, TRUE),
  ('PIN-LATEX-BLANCA-1GL', 'Pintura Látex Blanca 1 galón', 'Pintura de acabado mate para interiores, de fácil aplicación y secado rápido.', 'galón', 45.00, 5, TRUE),
  ('BRO-SINTETICA-2', 'Brocha de 2" de cerda sintética', 'Brocha económica y duradera, ideal para pintura en muros y superficies lisas.', 'unidad', 8.50, 5, TRUE),
  ('TAL-PERCUTOR-710W', 'Taladro Percutor 1/2" 710W (marca Truper)', 'Taladro eléctrico de doble función (perforar y percutir) con mango auxiliar.', 'unidad', 189.00, 3, TRUE),
  ('CIN-METRICA-5M', 'Cinta Métrica de 5 metros', 'Cinta de acero retráctil con gancho imantado y carcasa ergonómica.', 'unidad', 17.00, 8, TRUE),
  ('LLA-STILLSON-14', 'Llave Stillson 14" (ajustable)', 'Llave ajustable para tuberías metálicas, de cuerpo robusto y dientes templados.', 'unidad', 46.00, 1, TRUE),
  ('GUA-NITRILO-PAR', 'Guantes de Seguridad de Nitrilo (par)', 'Guantes resistentes a cortes y productos químicos, ideales para trabajos industriales.', 'par', 11.50, 1, TRUE),
  ('FOC-LED-12W-E27', 'Foco LED 12W rosca E27 (luz fría)', 'Foco LED de bajo consumo y larga duración, equivalente a 100W incandescente.', 'unidad', 7.90, 4, TRUE)
AS seed
ON DUPLICATE KEY UPDATE
  name = seed.name,
  description = seed.description,
  unit = seed.unit,
  price = seed.price,
  stock = seed.stock,
  is_active = seed.is_active;
