-- Seed the five villa units. Safe to re-run: existing slugs are ignored.
INSERT OR IGNORE INTO villas (slug, name, tagline, description, price_per_night, capacity, bedrooms, active) VALUES
('kamboja', 'Villa Kamboja', 'Hideaway tropis untuk berdua', 'Villa satu kamar tidur dengan kolam pribadi, cocok untuk pasangan yang ingin bersantai jauh dari keramaian.', 850000, 2, 1, 1),
('melati', 'Villa Melati', 'Ruang hangat untuk keluarga kecil', 'Dua kamar tidur, dapur terbuka, dan teras menghadap taman tropis. Ideal untuk keluarga hingga 4 orang.', 1250000, 4, 2, 1),
('cendana', 'Villa Cendana', 'Ketenteraman di tengah pepohonan', 'Villa dua kamar tidur dengan sentuhan kayu alami, kolam renang privat, dan area bersantai outdoor.', 1450000, 4, 2, 1),
('anggrek', 'Villa Anggrek', 'Luas untuk berkumpul bersama', 'Tiga kamar tidur dengan ruang keluarga besar, cocok untuk grup kecil atau keluarga hingga 6 orang.', 1850000, 6, 3, 1),
('teratai', 'Villa Teratai', 'Villa premium tepi kolam', 'Villa tiga kamar tidur paling luas dengan kolam renang besar, paviliun santai, dan pemandangan hijau.', 2100000, 6, 3, 1);
