-- Sinónimos y usos con los que los clientes nombran cada producto; enriquecen la búsqueda semántica.
ALTER TABLE products
  ADD COLUMN search_terms VARCHAR(1000) NOT NULL DEFAULT '' AFTER description;
