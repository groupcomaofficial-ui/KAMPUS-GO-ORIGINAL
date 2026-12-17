const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'KampusGo API', timestamp: new Date().toISOString() });
});


// 0. Autentikasi Pengguna (Email, Nomor HP, Google) & Tambah Pengguna oleh Admin
function hashPwd(pwd) {
  return crypto.createHash('sha256').update('xampus_salt_' + String(pwd || '')).digest('hex');
}

async function ensureAccountsTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS app_accounts (
      id SERIAL PRIMARY KEY,
      user_id VARCHAR(100) UNIQUE NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      email VARCHAR(160) UNIQUE,
      phone VARCHAR(40),
      password_hash VARCHAR(255),
      nim VARCHAR(64) DEFAULT '-',
      university VARCHAR(160) DEFAULT 'Kampus',
      provider VARCHAR(32) DEFAULT 'local',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

app.post('/api/auth/register', async (req, res) => {
  const { fullName, email, phone, password, nim, univ } = req.body || {};
  if (!fullName || (!email && !phone) || !password) {
    return res.status(400).json({ error: 'Nama, email/nomor HP, dan password wajib diisi.' });
  }
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const cleanPhone = phone ? String(phone).trim() : null;
  const userId = crypto.randomUUID ? crypto.randomUUID() : ('usr-' + Date.now());
  try {
    await ensureAccountsTable();
    await db.query('BEGIN');
    const existing = cleanEmail
      ? await db.query('SELECT id FROM app_accounts WHERE email = $1', [cleanEmail])
      : await db.query('SELECT id FROM app_accounts WHERE phone = $1', [cleanPhone]);
    if (existing.rows.length) {
      await db.query('ROLLBACK');
      return res.status(409).json({ error: 'Akun dengan email/nomor HP tersebut sudah terdaftar.' });
    }
    await db.query(
      `INSERT INTO users (id, full_name, nim, university, phone)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING`,
      [userId, fullName.trim(), nim || '-', univ || 'Kampus', cleanPhone || '-']
    );
    await db.query(
      `INSERT INTO cpay_wallets (user_id, balance, points)
       VALUES ($1, 0, 0) ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );
    await db.query(
      `INSERT INTO app_accounts (user_id, full_name, email, phone, password_hash, nim, university, provider)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'local')`,
      [userId, fullName.trim(), cleanEmail, cleanPhone, hashPwd(password), nim || '-', univ || 'Kampus']
    );
    await db.query('COMMIT');
    res.status(201).json({
      user: { id: userId, name: fullName.trim(), email: cleanEmail, phone: cleanPhone, nim: nim || '-', univ: univ || 'Kampus', provider: 'local' },
      wallet: { balance: 0, points: 0 }
    });
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email/nomor HP dan password wajib diisi.' });
  }
  const key = String(identifier).trim().toLowerCase();
  try {
    await ensureAccountsTable();
    const { rows } = await db.query(
      `SELECT a.*, COALESCE(w.balance, 0) AS balance, COALESCE(w.points, 0) AS points
       FROM app_accounts a LEFT JOIN cpay_wallets w ON a.user_id = w.user_id
       WHERE LOWER(COALESCE(a.email,'')) = $1 OR COALESCE(a.phone,'') = $2`,
      [key, String(identifier).trim()]
    );
    if (!rows.length || rows[0].password_hash !== hashPwd(password)) {
      return res.status(401).json({ error: 'Email/nomor HP atau password salah.' });
    }
    const u = rows[0];
    res.json({
      user: { id: u.user_id, name: u.full_name, email: u.email, phone: u.phone, nim: u.nim, univ: u.university, provider: u.provider },
      wallet: { balance: Number(u.balance), points: Number(u.points) }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/google', async (req, res) => {
  const { email, fullName } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Email akun Google wajib diisi.' });
  const cleanEmail = String(email).trim().toLowerCase();
  const displayName = (fullName && String(fullName).trim()) || cleanEmail.split('@')[0];
  try {
    await ensureAccountsTable();
    const found = await db.query(
      `SELECT a.*, COALESCE(w.balance, 0) AS balance, COALESCE(w.points, 0) AS points
       FROM app_accounts a LEFT JOIN cpay_wallets w ON a.user_id = w.user_id
       WHERE LOWER(a.email) = $1`,
      [cleanEmail]
    );
    if (found.rows.length) {
      const u = found.rows[0];
      return res.json({
        user: { id: u.user_id, name: u.full_name, email: u.email, phone: u.phone, nim: u.nim, univ: u.university, provider: 'google' },
        wallet: { balance: Number(u.balance), points: Number(u.points) }
      });
    }
    const userId = crypto.randomUUID ? crypto.randomUUID() : ('usr-g-' + Date.now());
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO users (id, full_name, nim, university, phone)
       VALUES ($1, $2, '-', 'Kampus', '-') ON CONFLICT (id) DO NOTHING`,
      [userId, displayName]
    );
    await db.query(
      `INSERT INTO cpay_wallets (user_id, balance, points) VALUES ($1, 0, 0) ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );
    await db.query(
      `INSERT INTO app_accounts (user_id, full_name, email, phone, password_hash, nim, university, provider)
       VALUES ($1, $2, $3, '-', '', '-', 'Kampus', 'google')`,
      [userId, displayName, cleanEmail]
    );
    await db.query('COMMIT');
    res.status(201).json({
      user: { id: userId, name: displayName, email: cleanEmail, phone: '-', nim: '-', univ: 'Kampus', provider: 'google' },
      wallet: { balance: 0, points: 0 }
    });
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/users', async (req, res) => {
  const { name, email, phone, password, nim, univ, initialBalance } = req.body || {};
  if (!name || (!email && !phone)) {
    return res.status(400).json({ error: 'Nama dan email/nomor HP wajib diisi.' });
  }
  const userId = crypto.randomUUID ? crypto.randomUUID() : ('usr-adm-' + Date.now());
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const cleanPhone = phone ? String(phone).trim() : '-';
  const initBal = Math.max(0, Number(initialBalance || 0));
  try {
    await ensureAccountsTable();
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO users (id, full_name, nim, university, phone)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, name.trim(), nim || '-', univ || 'Kampus', cleanPhone]
    );
    await db.query(
      `INSERT INTO cpay_wallets (user_id, balance, points) VALUES ($1, $2, 0)`,
      [userId, initBal]
    );
    await db.query(
      `INSERT INTO app_accounts (user_id, full_name, email, phone, password_hash, nim, university, provider)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'admin')`,
      [userId, name.trim(), cleanEmail, cleanPhone, hashPwd(password || 'xampus123'), nim || '-', univ || 'Kampus']
    );
    await db.query('COMMIT');
    res.status(201).json({
      user: { id: userId, name: name.trim(), email: cleanEmail, phone: cleanPhone, nim: nim || '-', univ: univ || 'Kampus', status: 'Aktif', biodataLocked: true },
      wallet: { user_id: userId, balance: initBal, points: 0 }
    });
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// 1. Dompet XPay
async function ensureUserWallet(userId) {
  await db.query(
    `INSERT INTO users (id, full_name, nim, university, phone)
     VALUES ($1, 'Pengguna Xampus', 'NEW', 'Kampus', '-')
     ON CONFLICT (id) DO NOTHING`,
    [userId]
  );
  await db.query(
    `INSERT INTO cpay_wallets (user_id, balance, points)
     VALUES ($1, 0, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
}

app.get('/api/wallet/:userId', async (req, res) => {
  try {
    await ensureUserWallet(req.params.userId);
    const { rows } = await db.query(
      'SELECT user_id, balance, points, updated_at FROM cpay_wallets WHERE user_id = $1',
      [req.params.userId]
    );
    res.json(rows[0] || { user_id: req.params.userId, balance: 0, points: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/wallet/topup', async (req, res) => {
  const { userId, amount } = req.body;
  if (!userId || !amount || amount <= 0) {
    return res.status(400).json({ error: 'Data top up tidak valid' });
  }
  try {
    await db.query('BEGIN');
    await ensureUserWallet(userId);
    const walletRes = await db.query(
      'UPDATE cpay_wallets SET balance = balance + $1, updated_at = NOW() WHERE user_id = $2 RETURNING *',
      [amount, userId]
    );
    await db.query(
      'INSERT INTO cpay_transactions (wallet_user_id, tx_type, amount, description, status) VALUES ($1, $2, $3, $4, $5)',
      [userId, 'topup', amount, 'Top Up XPay', 'success']
    );
    await db.query('COMMIT');
    res.json(walletRes.rows[0]);
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// 2. Pesanan (12 Fitur KampusGo)
app.get('/api/orders', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT o.*, u.full_name AS customer_name, u.nim AS customer_nim
       FROM orders o LEFT JOIN users u ON o.customer_id = u.id
       ORDER BY o.created_at DESC LIMIT 100`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  const { customerId, featureType, pickupLocation, dropoffLocation, details, totalPrice, paymentMethod } = req.body;
  const orderCode = 'ORD-' + Math.floor(1000 + Math.random() * 9000);
  try {
    await db.query('BEGIN');
    if ((paymentMethod === 'cpay' || paymentMethod === 'xpay') && totalPrice > 0) {
      const w = await db.query(
        'UPDATE cpay_wallets SET balance = balance - $1, points = points + $2 WHERE user_id = $3 AND balance >= $1 RETURNING *',
        [totalPrice, 10, customerId]
      );
      if (!w.rows.length) {
        await db.query('ROLLBACK');
        return res.status(400).json({ error: 'Saldo XPay tidak mencukupi' });
      }
      await db.query(
        'INSERT INTO cpay_transactions (wallet_user_id, tx_type, amount, reference_id, description) VALUES ($1, $2, $3, $4, $5)',
        [customerId, 'order_payment', totalPrice, orderCode, `Pembayaran ${featureType}`]
      );
    }
    const { rows } = await db.query(
      `INSERT INTO orders (order_code, customer_id, feature_type, pickup_location, dropoff_location, details, total_price, payment_method)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [orderCode, customerId, featureType, pickupLocation, dropoffLocation, details || {}, totalPrice || 0, paymentMethod || 'cpay']
    );
    await db.query('COMMIT');
    res.status(201).json(rows[0]);
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// 3. Kemitraan Mahasiswa & Verifikasi Admin
app.get('/api/partners', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT p.*, u.full_name, u.nim, u.university, u.phone
       FROM partners p JOIN users u ON p.user_id = u.id
       ORDER BY p.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/partners/register', async (req, res) => {
  const { userId, serviceType, businessOrVehicleName, plateOrLocation } = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO partners (user_id, service_type, business_or_vehicle_name, plate_or_location)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [userId, serviceType, businessOrVehicleName, plateOrLocation]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/partners/:id/verify', async (req, res) => {
  const { status } = req.body; // 'approved' | 'rejected'
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status verifikasi tidak valid' });
  }
  try {
    const { rows } = await db.query(
      `UPDATE partners SET verification_status = $1, verified_at = NOW() WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Chat Online Realtime antar Pengguna
async function ensureChatTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id SERIAL PRIMARY KEY,
      room_id VARCHAR(120) NOT NULL,
      room_name VARCHAR(160),
      sender_id VARCHAR(100),
      sender_name VARCHAR(160) NOT NULL,
      message_text TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

app.get('/api/chats', async (req, res) => {
  try {
    await ensureChatTable();
    const { rows } = await db.query(
      'SELECT * FROM chat_messages ORDER BY created_at ASC LIMIT 200'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/chats/messages', async (req, res) => {
  const { roomId, roomName, senderId, senderName, text } = req.body;
  if (!roomId || !senderName || !text) {
    return res.status(400).json({ error: 'Data pesan tidak lengkap' });
  }
  try {
    await ensureChatTable();
    const { rows } = await db.query(
      `INSERT INTO chat_messages (room_id, room_name, sender_id, sender_name, message_text)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [roomId, roomName || senderName, senderId || '', senderName, text]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Admin Realtime Control (Orders, Wallets, Users, Settings)
app.patch('/api/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!['in_progress', 'completed', 'cancelled', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Status tidak valid' });
  }
  try {
    const { rows } = await db.query(
      'UPDATE orders SET status = $1 WHERE id::text = $2 OR order_code = $2 RETURNING *',
      [status, req.params.id]
    );
    res.json(rows[0] || { ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/orders/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM orders WHERE id::text = $1 OR order_code = $1', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/wallets', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT w.user_id, w.balance, w.points, w.updated_at, u.full_name, u.nim, u.university, u.phone
       FROM cpay_wallets w LEFT JOIN users u ON w.user_id = u.id
       ORDER BY w.updated_at DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/wallet/adjust', async (req, res) => {
  const { userId, delta, note } = req.body;
  if (!userId || !delta) return res.status(400).json({ error: 'Data tidak valid' });
  try {
    await db.query('BEGIN');
    await ensureUserWallet(userId);
    const { rows } = await db.query(
      'UPDATE cpay_wallets SET balance = GREATEST(0, balance + $1), updated_at = NOW() WHERE user_id = $2 RETURNING *',
      [Number(delta), userId]
    );
    await db.query(
      'INSERT INTO cpay_transactions (wallet_user_id, tx_type, amount, description, status) VALUES ($1, $2, $3, $4, $5)',
      [userId, Number(delta) >= 0 ? 'admin_credit' : 'admin_debit', Math.abs(Number(delta)), note || 'Penyesuaian Saldo Admin', 'success']
    );
    await db.query('COMMIT');
    res.json(rows[0] || { ok: true });
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/users/:id', async (req, res) => {
  const { name, nim, univ, faculty, phone } = req.body;
  try {
    const { rows } = await db.query(
      `UPDATE users SET full_name = COALESCE($1, full_name), nim = COALESCE($2, nim),
       university = COALESCE($3, university), phone = COALESCE($4, phone)
       WHERE id::text = $5 RETURNING *`,
      [name, nim, univ, phone, req.params.id]
    );
    res.json(rows[0] || { ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function ensureSettingsTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key VARCHAR(64) PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

app.get('/api/admin/settings', async (req, res) => {
  try {
    await ensureSettingsTable();
    const { rows } = await db.query("SELECT value FROM app_settings WHERE key = 'global'");
    res.json(rows[0]?.value || { promoText: 'Hai ! Sobat Xampus, Jelajahi kami yuk !', announcementText: 'Xampus Top Solusi • Promo Nebeng & Kantin Aktif!', rideRatePerKm: 2500, carRatePerKm: 4500, turnFee: 250 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/settings', async (req, res) => {
  try {
    await ensureSettingsTable();
    await db.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('global', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [req.body]
    );
    res.json(req.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 4000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`KampusGo Backend API berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
