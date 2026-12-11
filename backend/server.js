const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();

// --- تنظیمات امنیتی و رفع خطای پروکسی گردو ---
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function upgradeDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, phone VARCHAR(20) UNIQUE, name VARCHAR(255), pass VARCHAR(255), role VARCHAR(20) DEFAULT 'customer');
      CREATE TABLE IF NOT EXISTS couriers (id SERIAL PRIMARY KEY, username VARCHAR(50) UNIQUE, pass VARCHAR(255), name VARCHAR(255));
      CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, name VARCHAR(255), cat VARCHAR(100), price INTEGER, stock INTEGER, image TEXT);
      CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, user_phone VARCHAR(20), name VARCHAR(255), total INTEGER, address TEXT, time VARCHAR(100), status INTEGER DEFAULT 1, date VARCHAR(50), courier VARCHAR(100));
      CREATE TABLE IF NOT EXISTS categories (id SERIAL PRIMARY KEY, name VARCHAR(100) UNIQUE);
      CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code VARCHAR(50) UNIQUE, percent INTEGER, min_buy INTEGER, active BOOLEAN DEFAULT true);
      CREATE TABLE IF NOT EXISTS settings (key VARCHAR(50) PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS otps (phone VARCHAR(20) PRIMARY KEY, code VARCHAR(10));
      CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, role VARCHAR(50), title VARCHAR(255), message TEXT, read BOOLEAN DEFAULT false, date VARCHAR(50));
    `);
    
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'customer';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier VARCHAR(100);`);

    const adminCheck = await pool.query("SELECT * FROM users WHERE phone = 'admin'");
    if (adminCheck.rows.length === 0) {
      const hashedPass = await bcrypt.hash('5329301', 10);
      await pool.query("INSERT INTO users (phone, name, pass, role) VALUES ('admin', 'مدیر کل', $1, 'admin')", [hashedPass]);
    }
    console.log('✅ Tables ready and verified');
  } catch (err) { console.error('❌ DB Error', err); }
}
upgradeDB();

// --- API تست ---
app.get('/api/test', (req, res) => res.json({ message: 'Backend is working perfectly!' }));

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

// --- API مشتریان ---
app.get('/api/customers', async (req, res) => {
  try { 
    const result = await pool.query("SELECT id, phone, name FROM users WHERE role = 'customer' ORDER BY id DESC"); 
    res.json(result.rows); 
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API ورود ---
app.post('/api/login', async (req, res) => {
  const { user, pass, role } = req.body;
  try {
    if (role === 'manager' && user === 'admin' && pass === '5329301') return res.json({ success: true, name: 'مدیر کل', role: 'manager' });
    if (role === 'developer' && user === 'mobinj' && pass === '91173330') return res.json({ success: true, name: 'توسعه‌دهنده', role: 'developer' });
    
    if (role === 'courier') {
      const result = await pool.query('SELECT * FROM couriers WHERE username = $1', [user]);
      if (result.rows.length > 0) {
        const courier = result.rows[0];
        const isMatch = await bcrypt.compare(pass, courier.pass);
        if (isMatch) return res.json({ success: true, name: courier.name, username: courier.username, role: 'courier' });
      }
      return res.status(401).json({ error: 'اطلاعات پیک اشتباه است' });
    }
    
    const result = await pool.query('SELECT * FROM users WHERE phone = $1', [user]);
    if (result.rows.length > 0) {
      const customer = result.rows[0];
      const isMatch = await bcrypt.compare(pass, customer.pass);
      if (isMatch) return res.json({ success: true, name: customer.name, phone: customer.phone, role: 'customer' });
    }
    return res.status(401).json({ error: 'شماره یا رمز اشتباه است' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API ثبت‌نام و OTP ---
app.post('/api/send-otp', async (req, res) => {
  const { phone } = req.body;
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  try {
    await pool.query(`INSERT INTO otps (phone, code) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET code = $2`, [phone, otp]);
    res.json({ success: true, otp: otp }); 
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/register', async (req, res) => {
  const { phone, name, pass } = req.body;
  try {
    const hashedPass = await bcrypt.hash(pass, 10);
    const checkUser = await pool.query('SELECT * FROM users WHERE phone = $1', [phone]);
    if (checkUser.rows.length > 0) {
      await pool.query('UPDATE users SET name = $1, pass = $2 WHERE phone = $3', [name, hashedPass, phone]);
    } else {
      await pool.query("INSERT INTO users (phone, name, pass, role) VALUES ($1, $2, $3, 'customer')", [phone, name, hashedPass]);
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'خطا در ثبت‌نام: ' + err.message }); }
});

// --- API سفارشات ---
app.post('/api/orders', async (req, res) => {
  const { user, name, total, address, time } = req.body;
  const date = new Date().toLocaleDateString('fa-IR');
  try {
    const result = await pool.query('INSERT INTO orders (user_phone, name, total, address, time, date) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [user, name, total, address, time, date]);
    const orderId = result.rows[0].id;
    
    await pool.query('INSERT INTO notifications (role, title, message, date) VALUES ($1, $2, $3, $4)', ['manager', 'سفارش جدید', `سفارش شماره ${orderId} توسط ${name} ثبت شد.`, date]);
    await pool.query('INSERT INTO notifications (role, title, message, date) VALUES ($1, $2, $3, $4)', ['courier', 'سفارش جدید', `سفارش شماره ${orderId} برای ارسال آماده است.`, date]);

    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/orders', async (req, res) => {
  const { user } = req.query;
  try {
    let result;
    if (user) result = await pool.query('SELECT * FROM orders WHERE user_phone = $1 ORDER BY id DESC', [user]);
    else result = await pool.query('SELECT * FROM orders ORDER BY id DESC');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API پیک‌ها ---
app.get('/api/couriers', async (req, res) => {
  try { const result = await pool.query('SELECT id, username, name FROM couriers'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/couriers', async (req, res) => {
  const { username, pass, name } = req.body;
  if(!username || !pass || !name) return res.status(400).json({ error: 'لطفاً تمام فیلدها را پر کنید.' });
  try {
    const hashedPass = await bcrypt.hash(pass, 10);
    await pool.query('INSERT INTO couriers (username, pass, name) VALUES ($1, $2, $3)', [username, hashedPass, name]);
    res.json({ success: true });
  } catch (err) { 
    if(err.code === '23505') return res.status(400).json({ error: 'این نام کاربری قبلاً استفاده شده است.' });
    res.status(500).json({ error: 'خطای دیتابیس: ' + err.message }); 
  }
});

app.put('/api/couriers/:id', async (req, res) => {
  const { username, pass, name } = req.body;
  try {
    if (pass && pass.trim() !== '') {
      const hashedPass = await bcrypt.hash(pass, 10);
      await pool.query('UPDATE couriers SET username = $1, name = $2, pass = $3 WHERE id = $4', [username, name, hashedPass, req.params.id]);
    } else {
      await pool.query('UPDATE couriers SET username = $1, name = $2 WHERE id = $3', [username, name, req.params.id]);
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/couriers/:id', async (req, res) => {
  try { await pool.query('DELETE FROM couriers WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// --- API اعلان‌ها ---
app.get('/api/notifications', async (req, res) => {
  const { role } = req.query;
  try {
    const result = await pool.query('SELECT * FROM notifications WHERE role = $1 ORDER BY id DESC', [role]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/notifications/read', async (req, res) => {
  const { role } = req.body;
  try {
    await pool.query('UPDATE notifications SET read = true WHERE role = $1', [role]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Server running on port ${PORT}`));
