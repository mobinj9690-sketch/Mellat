const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// اتصال به دیتابیس
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// ساخت جداول در دیتابیس (کاربران، محصولات، سفارشات، OTP)
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        phone VARCHAR(20) UNIQUE,
        name VARCHAR(255),
        pass VARCHAR(255)
      );
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255),
        cat VARCHAR(100),
        price INTEGER,
        stock INTEGER,
        image TEXT
      );
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        user_phone VARCHAR(20),
        name VARCHAR(255),
        total INTEGER,
        address TEXT,
        time VARCHAR(100),
        status INTEGER DEFAULT 1,
        date VARCHAR(50)
      );
      CREATE TABLE IF NOT EXISTS otps (
        phone VARCHAR(20) PRIMARY KEY,
        code VARCHAR(10)
      );
    `);
    console.log('✅ Tables ready');
  } catch (err) {
    console.error('❌ DB Error', err);
  }
}
initDB();

// --- API محصولات ---
app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM products');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API ارسال OTP ---
app.post('/api/send-otp', async (req, res) => {
  const { phone } = req.body;
  if(!phone) return res.status(400).json({ error: 'شماره موبایل الزامی است' });

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  
  try {
    // ذخیره کد در دیتابیس
    await pool.query(`
      INSERT INTO otps (phone, code) VALUES ($1, $2)
      ON CONFLICT (phone) DO UPDATE SET code = $2
    `, [phone, otp]);

    // در محیط واقعی اینجا کد پیامک می‌شود
    res.json({ success: true, otp: otp });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API ثبت‌نام ---
app.post('/api/register', async (req, res) => {
  const { phone, name, pass } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO users (phone, name, pass) VALUES ($1, $2, $3) RETURNING id, phone, name',
      [phone, name, pass]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'این شماره قبلاً ثبت‌نام کرده است' });
  }
});

// --- API ورود ---
app.post('/api/login', async (req, res) => {
  const { phone, pass } = req.body;
  try {
    const result = await pool.query(
      'SELECT id, phone, name FROM users WHERE phone = $1 AND pass = $2',
      [phone, pass]
    );
    if(result.rows.length === 0) return res.status(401).json({ error: 'شماره یا رمز اشتباه است' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API ثبت سفارش ---
app.post('/api/orders', async (req, res) => {
  const { user, name, total, address, time, items } = req.body;
  const date = new Date().toLocaleDateString('fa-IR');
  
  try {
    await pool.query(
      'INSERT INTO orders (user_phone, name, total, address, time, date) VALUES ($1, $2, $3, $4, $5, $6)',
      [user, name, total, address, time, date]
    );
    // (برای سادگی، اقلام سفارش را ذخیره نمی‌کنیم، در فاز بعدی می‌توانیم اضافه کنیم)
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API دریافت سفارشات کاربر ---
app.get('/api/orders', async (req, res) => {
  const { user } = req.query;
  try {
    const result = await pool.query(
      'SELECT * FROM orders WHERE user_phone = $1 ORDER BY id DESC',
      [user]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
