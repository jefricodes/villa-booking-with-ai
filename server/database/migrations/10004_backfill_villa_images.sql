-- Backfill default galleries for databases where 10000_seed_villa_images.sql
-- inserted only the first image per villa (the later statements were guarded
-- by an existence check that became true after the first insert).
-- Idempotent: each image is inserted only when its URL is missing for that villa.
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-1.jpg', 'Kolam renang privat Villa Kamboja', 0 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/kamboja-1.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-2.jpg', 'Kamar tidur utama Villa Kamboja', 1 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/kamboja-2.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/kamboja-3.jpg', 'Area bersantai Villa Kamboja', 2 FROM villas WHERE slug = 'kamboja' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/kamboja-3.jpg');

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-1.jpg', 'Fasad Villa Melati', 0 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/melati-1.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-2.jpg', 'Ruang keluarga Villa Melati', 1 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/melati-2.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/melati-3.jpg', 'Dapur terbuka Villa Melati', 2 FROM villas WHERE slug = 'melati' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/melati-3.jpg');

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-1.jpg', 'Kolam renang Villa Cendana', 0 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/cendana-1.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-2.jpg', 'Kamar tidur Villa Cendana', 1 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/cendana-2.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/cendana-3.jpg', 'Ruang tamu Villa Cendana', 2 FROM villas WHERE slug = 'cendana' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/cendana-3.jpg');

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-1.jpg', 'Area luar Villa Anggrek', 0 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/anggrek-1.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-2.jpg', 'Kamar utama Villa Anggrek', 1 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/anggrek-2.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/anggrek-3.jpg', 'Sudut santai Villa Anggrek', 2 FROM villas WHERE slug = 'anggrek' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/anggrek-3.jpg');

INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-1.jpg', 'Paviliun Villa Teratai', 0 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/teratai-1.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-2.jpg', 'Kamar tidur Villa Teratai', 1 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/teratai-2.jpg');
INSERT INTO villa_images (villa_id, url, alt, sort_order)
SELECT id, '/images/villas/teratai-3.jpg', 'Kolam renang utama Villa Teratai', 2 FROM villas WHERE slug = 'teratai' AND NOT EXISTS (SELECT 1 FROM villa_images WHERE villa_id = villas.id AND url = '/images/villas/teratai-3.jpg');
