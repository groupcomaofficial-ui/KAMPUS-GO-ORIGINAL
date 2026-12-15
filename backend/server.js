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

// 1. Dompet CPay
app.get('/api/wallet/:userId', async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT user_id, balance, points, updated_at FROM cpay_wallets WHERE user_id = $1',
      [req.params.userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Dompet CPay tidak ditemukan' });
    res.json(rows[0]);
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
    const walletRes = await db.query(
      'UPDATE cpay_wallets SET balance = balance + $1, updated_at = NOW() WHERE user_id = $2 RETURNING *',
      [amount, userId]
    );
    await db.query(
      'INSERT INTO cpay_transactions (wallet_user_id, tx_type, amount, description, status) VALUES ($1, $2, $3, $4, $5)',
      [userId, 'topup', amount, 'Top Up CPay', 'success']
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
    const { rows } = await db.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 50');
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
    if (paymentMethod === 'cpay' && totalPrice > 0) {
      const w = await db.query(
        'UPDATE cpay_wallets SET balance = balance - $1, points = points + $2 WHERE user_id = $3 AND balance >= $1 RETURNING *',
        [totalPrice, Math.max(10, Math.floor(totalPrice / 500)), customerId]
      );
      if (!w.rows.length) {
        await db.query('ROLLBACK');
        return res.status(400).json({ error: 'Saldo CPay tidak mencukupi' });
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

const PORT = process.env.PORT || 4000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`KampusGo Backend API berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
