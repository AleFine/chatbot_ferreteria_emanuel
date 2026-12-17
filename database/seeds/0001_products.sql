-- Catálogo inicial; al repetirse actualiza los productos existentes por sku.
-- search_terms recoge sinónimos y usos con los que los clientes piden cada producto.
INSERT INTO products (sku, name, description, search_terms, unit, price, stock, is_active)
VALUES
  ('CEM-PORTLAND-I-42KG', 'Cemento Portland Tipo I (Bolsa 42.5 kg)', 'Cemento de alta resistencia ideal para estructuras, muros y pisos.', 'cemento, bolsa de cemento, cemento gris, concreto, mezcla, vaciar techo, losa, columnas, zapatas, cimientos, contrapiso, tarrajeo, asentar ladrillos, construcción', 'bolsa', 28.50, 10, TRUE),
  ('FIE-CORRUGADO-1-2-9M', 'Fierro Corrugado 1/2" x 9 m', 'Varilla de acero corrugado para refuerzo de concreto en obras de construcción.', 'fierro de media, varilla de media, fierro de media pulgada, fierro de 1/2, varilla de acero, fierro de construcción, acero de refuerzo, armadura, columnas, vigas, zapatas, techo aligerado', 'unidad', 32.00, 10, TRUE),
  ('CLA-ACERO-2-1KG', 'Clavo de acero 2" (caja x 1 kg)', 'Clavos galvanizados para carpintería y estructuras livianas.', 'clavos, clavo de dos pulgadas, clavos de 2 pulgadas, clavos para madera, clavar tablas, encofrado, carpintería, cajonería, kilo de clavos', 'caja', 9.90, 10, TRUE),
  ('PIN-LATEX-BLANCA-1GL', 'Pintura Látex Blanca 1 galón', 'Pintura de acabado mate para interiores, de fácil aplicación y secado rápido.', 'pintura blanca, pintura para pared, pintura al agua, látex, galón de pintura, pintar la casa, pintar paredes, pintar el cuarto, pintura mate, interiores', 'galón', 45.00, 5, TRUE),
  ('BRO-SINTETICA-2', 'Brocha de 2" de cerda sintética', 'Brocha económica y duradera, ideal para pintura en muros y superficies lisas.', 'brocha, brochita, pincel grande, brocha de dos pulgadas, para pintar, pintar paredes, pintar puertas, barnizar, retoques de pintura', 'unidad', 8.50, 5, TRUE),
  ('TAL-PERCUTOR-710W', 'Taladro Percutor 1/2" 710W (marca Truper)', 'Taladro eléctrico de doble función (perforar y percutir) con mango auxiliar.', 'taladro, taladro eléctrico, rotomartillo, perforadora, hacer huecos en la pared, perforar concreto, perforar madera, colgar cuadros, poner tarugos, instalar repisas', 'unidad', 189.00, 3, TRUE),
  ('CIN-METRICA-5M', 'Cinta Métrica de 5 metros', 'Cinta de acero retráctil con gancho imantado y carcasa ergonómica.', 'wincha, huincha, metro, flexómetro, cinta para medir, algo para medir, medir paredes, medir distancias, tomar medidas', 'unidad', 17.00, 8, TRUE),
  ('LLA-STILLSON-14', 'Llave Stillson 14" (ajustable)', 'Llave ajustable para tuberías metálicas, de cuerpo robusto y dientes templados.', 'llave de tubo, llave para tubos, llave stilson, llave de gasfitero, llave inglesa, llave ajustable, gasfitería, ajustar tuberías, aflojar tubos, cañerías', 'unidad', 46.00, 1, TRUE),
  ('GUA-NITRILO-PAR', 'Guantes de Seguridad de Nitrilo (par)', 'Guantes resistentes a cortes y productos químicos, ideales para trabajos industriales.', 'guantes, guantes de trabajo, guantes de protección, guantes de seguridad, proteger las manos, manipular químicos, seguridad industrial, equipo de protección', 'par', 11.50, 1, TRUE),
  ('FOC-LED-12W-E27', 'Foco LED 12W rosca E27 (luz fría)', 'Foco LED de bajo consumo y larga duración, equivalente a 100W incandescente.', 'foco, foco ahorrador, foquito, foco led, bombilla, lámpara, luz blanca, luz fría, iluminación, ahorrar luz, rosca normal', 'unidad', 7.90, 4, TRUE)
AS seed
ON DUPLICATE KEY UPDATE
  name = seed.name,
  description = seed.description,
  search_terms = seed.search_terms,
  unit = seed.unit,
  price = seed.price,
  stock = seed.stock,
  is_active = seed.is_active;
