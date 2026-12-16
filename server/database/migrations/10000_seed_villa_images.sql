-- Default gallery for each villa. Runs after 9999_seed_villas.sql.
-- FIX: only seed when the villa has no gallery yet, so re-running this file
-- cannot duplicate photos.
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-1.jpg', 'Kolam renang privat Villa Kamboja', 0 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-2.jpg', 'Kamar tidur utama Villa Kamboja', 1 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-3.jpg', 'Area bersantai Villa Kamboja', 2 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-1.jpg', 'Fasad Villa Melati', 0 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-2.jpg', 'Ruang keluarga Villa Melati', 1 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-3.jpg', 'Dapur terbuka Villa Melati', 2 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-1.jpg', 'Kolam renang Villa Cendana', 0 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-2.jpg', 'Kamar tidur Villa Cendana', 1 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-3.jpg', 'Ruang tamu Villa Cendana', 2 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-1.jpg', 'Area luar Villa Anggrek', 0 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-2.jpg', 'Kamar utama Villa Anggrek', 1 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-3.jpg', 'Sudut santai Villa Anggrek', 2 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-1.jpg', 'Paviliun Villa Teratai', 0 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-2.jpg', 'Kamar tidur Villa Teratai', 1 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-3.jpg', 'Kolam renang utama Villa Teratai', 2 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id);
