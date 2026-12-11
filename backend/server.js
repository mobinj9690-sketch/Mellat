const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' })); // افزایش محدودیت برای عکس

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// ساخت جداول
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, phone VARCHAR(20) UNIQUE, name VARCHAR(255), pass VARCHAR(255));
      CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, name VARCHAR(255), cat VARCHAR(100), price INTEGER, stock INTEGER, image TEXT);
      CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, user_phone VARCHAR(20), name VARCHAR(255), total INTEGER, address TEXT, time VARCHAR(100), status INTEGER DEFAULT 1, date VARCHAR(50), courier VARCHAR(100));
      CREATE TABLE IF NOT EXISTS otps (phone VARCHAR(20) PRIMARY KEY, code VARCHAR(10));
      CREATE TABLE IF NOT EXISTS categories (id SERIAL PRIMARY KEY, name VARCHAR(100) UNIQUE);
      CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code VARCHAR(50) UNIQUE, percent INTEGER, min_buy INTEGER, active BOOLEAN DEFAULT true);
    `);
    // دسته‌بندی‌های پیش‌فرض
    await pool.query(`INSERT INTO categories (name) VALUES ('میوه و سبزی'), ('لبنیات'), ('نان و غلات'), ('نوشیدنی'), ('تنقلات') ON CONFLICT DO NOTHING`);
    console.log('✅ Tables ready');
  } catch (err) { console.error('❌ DB Error', err); }
}
initDB();

// --- API محصولات ---
app.get('/api/products', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM products'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/products', async (req, res) => {
  const { name, cat, price, stock, image } = req.body;
  try {
    await pool.query('INSERT INTO products (name, cat, price, stock, image) VALUES ($1, $2, $3, $4, $5)', [name, cat, price, stock, image]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/products/:id', async (req, res) => {
  try { await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API دسته‌بندی‌ها ---
app.get('/api/categories', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM categories'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/categories', async (req, res) => {
  try { await pool.query('INSERT INTO categories (name) VALUES ($1)', [req.body.name]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/categories/:id', async (req, res) => {
  try { await pool.query('DELETE FROM categories WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API کدهای تخفیف ---
app.get('/api/coupons', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM coupons'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/coupons', async (req, res) => {
  const { code, percent, min_buy } = req.body;
  try {
    await pool.query('INSERT INTO coupons (code, percent, min_buy) VALUES ($1, $2, $3)', [code, percent, min_buy]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/coupons/:id', async (req, res) => {
  try { await pool.query('DELETE FROM coupons WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API سفارشات (دریافت همه برای مدیر) ---
app.get('/api/all-orders', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM orders ORDER BY id DESC'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API تغییر وضعیت سفارش (برای مدیر و پیک) ---
app.put('/api/orders/:id/status', async (req, res) => {
  const { status, courier } = req.body;
  try {
    if(courier) {
      await pool.query('UPDATE orders SET status = $1, courier = $2 WHERE id = $3', [status, courier, req.params.id]);
    } else {
      await pool.query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id]);
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API سایر بخش‌ها (OTP، لاگین، ثبت سفارش) ---
app.post('/api/send-otp', async (req, res) => {
  const { phone } = req.body;
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  try {
    await pool.query(`INSERT INTO otps (phone, code) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET code = $2`, [phone, otp]);
    res.json({ success: true, otp });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/register', async (req, res) => {
  const { phone, name, pass } = req.body;
  try {
    const result = await pool.query('INSERT INTO users (phone, name, pass) VALUES ($1, $2, $3) RETURNING id, phone, name', [phone, name, pass]);
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'این شماره قبلاً ثبت‌نام کرده است' }); }
});

app.post('/api/login', async (req, res) => {
  const { phone, pass } = req.body;
  try {
    const result = await pool.query('SELECT id, phone, name FROM users WHERE phone = $1 AND pass = $2', [phone, pass]);
    if(result.rows.length === 0) return res.status(401).json({ error: 'شماره یا رمز اشتباه است' });
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/orders', async (req, res) => {
  const { user, name, total, address, time, items } = req.body;
  const date = new Date().toLocaleDateString('fa-IR');
  try {
    await pool.query('INSERT INTO orders (user_phone, name, total, address, time, date) VALUES ($1, $2, $3, $4, $5, $6)', [user, name, total, address, time, date]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/orders', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM orders WHERE user_phone = $1 ORDER BY id DESC', [req.query.user]); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
