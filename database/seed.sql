-- Data Awal (Seed) untuk Pengujian KampusGo
INSERT INTO users (id, nim, full_name, email, phone, university, faculty, role, is_ktm_verified, default_address)
VALUES
  ('11111111-1111-1111-1111-111111111111', '2306218940', 'Andi Wijaya', 'andi@ui.ac.id', '081211112222', 'Universitas Indonesia', 'Teknik Informatika', 'student', TRUE, 'Kost Melati Jl. Sawo No. 12'),
  ('22222222-2222-2222-2222-222222222222', '2306110099', 'Raka Pratama', 'raka@ui.ac.id', '081322223333', 'Universitas Indonesia', 'Teknik', 'partner', TRUE, 'Kukusan Depok')
ON CONFLICT (nim) DO NOTHING;

INSERT INTO cpay_wallets (user_id, balance, points)
VALUES
  ('11111111-1111-1111-1111-111111111111', 150000, 1240),
  ('22222222-2222-2222-2222-222222222222', 85000, 520)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO partners (user_id, service_type, business_or_vehicle_name, plate_or_location, verification_status, is_online)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'nebeng_ride', 'Honda Beat', 'B 4125 UI', 'approved', TRUE);
