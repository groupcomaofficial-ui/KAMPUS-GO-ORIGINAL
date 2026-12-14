-- ============================================================================
-- KampusGo PostgreSQL / Supabase Database Schema
-- Mencakup: Pengguna (Mahasiswa), Mitra, Dompet CPay, Transaksi, Order & Chat
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Tabel Pengguna (Mahasiswa & Admin)
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nim VARCHAR(30) UNIQUE NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    phone VARCHAR(20) NOT NULL,
    university VARCHAR(120) NOT NULL,
    faculty VARCHAR(100),
    role VARCHAR(20) NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'partner', 'admin')),
    ktm_url TEXT,
    is_ktm_verified BOOLEAN NOT NULL DEFAULT FALSE,
    default_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tabel Profil Mitra Mahasiswa
CREATE TABLE partners (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service_type VARCHAR(40) NOT NULL CHECK (
        service_type IN (
            'nebeng_ride', 'nebeng_car', 'food', 'jastip',
            'kost_laundry', 'guru_buku', 'kirim_paket', 'angkat_pindah'
        )
    ),
    business_or_vehicle_name VARCHAR(150) NOT NULL,
    plate_or_location VARCHAR(100),
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (
        verification_status IN ('pending', 'approved', 'rejected')
    ),
    is_online BOOLEAN NOT NULL DEFAULT FALSE,
    rating NUMERIC(3,2) DEFAULT 5.00,
    total_orders INT DEFAULT 0,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Dompet CPay
CREATE TABLE cpay_wallets (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
    points INT NOT NULL DEFAULT 0 CHECK (points >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabel Riwayat Transaksi CPay (Top Up, Bayar Order, Transfer, Withdraw Mitra)
CREATE TABLE cpay_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    wallet_user_id UUID NOT NULL REFERENCES cpay_wallets(user_id) ON DELETE CASCADE,
    tx_type VARCHAR(30) NOT NULL CHECK (
        tx_type IN ('topup', 'order_payment', 'transfer_in', 'transfer_out', 'partner_earning', 'withdraw')
    ),
    amount BIGINT NOT NULL,
    reference_id VARCHAR(80), -- ID Order atau ID Midtrans/Xendit
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'success' CHECK (status IN ('pending', 'success', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Tabel Pesanan Terpadu (12 Fitur KampusGo)
CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_code VARCHAR(20) UNIQUE NOT NULL,
    customer_id UUID NOT NULL REFERENCES users(id),
    partner_id UUID REFERENCES partners(id),
    feature_type VARCHAR(40) NOT NULL CHECK (
        feature_type IN (
            'nebeng_ride', 'nebeng_car', 'food', 'jastip',
            'kost_laundry', 'guru_buku', 'event_kampus', 'pasar_murah',
            'tagihan', 'kirim_paket', 'donasi', 'angkat_pindah'
        )
    ),
    pickup_location TEXT,
    dropoff_location TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb, -- Catatan item, ukuran paket, kursi, dll.
    total_price BIGINT NOT NULL DEFAULT 0,
    payment_method VARCHAR(20) NOT NULL DEFAULT 'cpay' CHECK (payment_method IN ('cpay', 'cod')),
    status VARCHAR(25) NOT NULL DEFAULT 'searching' CHECK (
        status IN ('searching', 'accepted', 'in_progress', 'completed', 'cancelled')
    ),
    scheduled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- 6. Tabel Pesan Chat (Customer <-> Mitra)
CREATE TABLE chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id),
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indeks untuk mempercepat query aplikasi
CREATE INDEX idx_partners_status ON partners(verification_status, service_type);
CREATE INDEX idx_orders_customer ON orders(customer_id, created_at DESC);
CREATE INDEX idx_orders_partner ON orders(partner_id, status);
CREATE INDEX idx_chat_order ON chat_messages(order_id, created_at ASC);
