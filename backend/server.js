const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// ساخت جداول
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, phone VARCHAR(20) UNIQUE, name VARCHAR(255), pass VARCHAR(255));
      CREATE TABLE IF NOT EXISTS couriers (id SERIAL PRIMARY KEY, username VARCHAR(50) UNIQUE, pass VARCHAR(50), name VARCHAR(255));
      CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, name VARCHAR(255), cat VARCHAR(100), price INTEGER, stock INTEGER, image TEXT);
      CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, user_phone VARCHAR(20), name VARCHAR(255), total INTEGER, address TEXT, time VARCHAR(100), status INTEGER DEFAULT 1, date VARCHAR(50), courier VARCHAR(100));
      CREATE TABLE IF NOT EXISTS otps (phone VARCHAR(20) PRIMARY KEY, code VARCHAR(10));
      CREATE TABLE IF NOT EXISTS categories (id SERIAL PRIMARY KEY, name VARCHAR(100) UNIQUE);
      CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code VARCHAR(50) UNIQUE, percent INTEGER, min_buy INTEGER, active BOOLEAN DEFAULT true);
      CREATE TABLE IF NOT EXISTS settings (key VARCHAR(50) PRIMARY KEY, value TEXT);
    `);
    // افزودن مدیر و پیک پیش‌فرض
    await pool.query(`INSERT INTO couriers (username, pass, name) VALUES ('reza', '6458910', 'رضا') ON CONFLICT DO NOTHING`);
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

// --- API مشتریان ---
app.get('/api/customers', async (req, res) => {
  try { const result = await pool.query('SELECT id, phone, name FROM users ORDER BY id DESC'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API پیک‌ها ---
app.get('/api/couriers', async (req, res) => {
  try { const result = await pool.query('SELECT id, username, name FROM couriers'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/couriers', async (req, res) => {
  const { username, pass, name } = req.body;
  try {
    await pool.query('INSERT INTO couriers (username, pass, name) VALUES ($1, $2, $3)', [username, pass, name]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'نام کاربری تکراری است' }); }
});
app.put('/api/couriers/:id', async (req, res) => {
  const { username, pass, name } = req.body;
  try {
    await pool.query('UPDATE couriers SET username = $1, pass = $2, name = $3 WHERE id = $4', [username, pass, name, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/couriers/:id', async (req, res) => {
  try { await pool.query('DELETE FROM couriers WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API ورود مدیر/پیک ---
app.post('/api/admin-login', async (req, res) => {
  const { user, pass, role } = req.body;
  if (role === 'manager') {
    if (user === 'admin' && pass === '5329301') return res.json({ success: true, name: 'مدیر کل' });
    return res.status(401).json({ error: 'اطلاعات مدیر اشتباه است' });
  }
  if (role === 'developer') {
    if (user === 'mobinj' && pass === '91173330') return res.json({ success: true, name: 'توسعه‌دهنده' });
    return res.status(401).json({ error: 'اطلاعات توسعه‌دهنده اشتباه است' });
  }
  if (role === 'courier') {
    try {
      const result = await pool.query('SELECT * FROM couriers WHERE username = $1 AND pass = $2', [user, pass]);
      if (result.rows.length > 0) return res.json({ success: true, name: result.rows[0].name });
      return res.status(401).json({ error: 'اطلاعات پیک اشتباه است' });
    } catch(err) { return res.status(500).json({ error: err.message }); }
  }
});

// --- API سفارشات ---
app.get('/api/all-orders', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM orders ORDER BY id DESC'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/orders', async (req, res) => {
  const { user, name, total, address, time, items } = req.body;
  const date = new Date().toLocaleDateString('fa-IR');
  try {
    // تخصیص خودکار به یک پیک (مثلاً رضا)
    const courierRes = await pool.query('SELECT name FROM couriers LIMIT 1');
    const courierName = courierRes.rows.length > 0 ? courierRes.rows[0].name : 'نامشخص';
    
    await pool.query('INSERT INTO orders (user_phone, name, total, address, time, date, courier) VALUES ($1, $2, $3, $4, $5, $6, $7)', [user, name, total, address, time, date, courierName]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API تنظیمات ---
app.get('/api/settings', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM settings'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/settings', async (req, res) => {
  const { key, value } = req.body;
  try {
    await pool.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, value]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
