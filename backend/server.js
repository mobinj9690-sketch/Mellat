const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const helmet = require('helmet');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function upgradeDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, phone VARCHAR(20) UNIQUE, name VARCHAR(255), pass VARCHAR(255), role VARCHAR(20) DEFAULT 'customer');
      CREATE TABLE IF NOT EXISTS couriers (id SERIAL PRIMARY KEY, username VARCHAR(255) UNIQUE, pass VARCHAR(255), name VARCHAR(255));
      CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, name VARCHAR(255), cat VARCHAR(100), price INTEGER, stock INTEGER, image TEXT);
      CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, user_phone VARCHAR(20), name VARCHAR(255), total INTEGER, address TEXT, time VARCHAR(100), status INTEGER DEFAULT 1, date VARCHAR(50), courier VARCHAR(100));
      CREATE TABLE IF NOT EXISTS categories (id SERIAL PRIMARY KEY, name VARCHAR(100) UNIQUE);
      CREATE TABLE IF NOT EXISTS coupons (id SERIAL PRIMARY KEY, code VARCHAR(50) UNIQUE, percent INTEGER, min_buy INTEGER, active BOOLEAN DEFAULT true);
      CREATE TABLE IF NOT EXISTS settings (key VARCHAR(50) PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS otps (phone VARCHAR(20) PRIMARY KEY, code VARCHAR(10));
      CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, role VARCHAR(50), title VARCHAR(255), message TEXT, read BOOLEAN DEFAULT false, date VARCHAR(50), order_id INTEGER);
    `);
    
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'customer';`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier VARCHAR(100);`);
    await pool.query(`ALTER TABLE couriers ALTER COLUMN username TYPE VARCHAR(255);`);
    await pool.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode VARCHAR(50);`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL;`);
    await pool.query(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon TEXT;`);

    // محصولات: حذف منطقی بارکد (نگه‌داشتن ستون برای سازگاری) + افزودن توضیحات
    await pool.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT;`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS banners (
        id SERIAL PRIMARY KEY,
        image TEXT,
        active BOOLEAN DEFAULT true,
        sort_order INTEGER DEFAULT 0
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS addresses (
        id SERIAL PRIMARY KEY,
        user_phone VARCHAR(20),
        title VARCHAR(100),
        province VARCHAR(100),
        city VARCHAR(100),
        full_address TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS order_items (
        id SERIAL PRIMARY KEY,
        order_id INTEGER,
        product_name VARCHAR(255),
        qty INTEGER,
        price INTEGER
      );
    `);

    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(50);`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount INTEGER DEFAULT 0;`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(100);`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;`);
    await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS order_id INTEGER;`);

    const adminCheck = await pool.query("SELECT * FROM users WHERE phone = 'admin'");
    if (adminCheck.rows.length === 0) {
      await pool.query("INSERT INTO users (phone, name, pass, role, username) VALUES ('admin', 'مدیر کل', '5329301', 'admin', 'admin')");
    }
    console.log('✅ Tables ready and upgraded');
  } catch (err) { console.error('❌ DB Error', err); }
}
upgradeDB();

app.get('/api/test', (req, res) => res.json({ message: 'Backend is working perfectly!' }));

// ================== محصولات ==================
app.get('/api/products', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM products ORDER BY id DESC'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/products', async (req, res) => {
  const { name, cat, price, stock, image, description } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO products (name, cat, price, stock, image, description) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [name, cat, price, stock, image, description || null]
    );
    res.json({ success: true, id: result.rows[0].id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/products/:id', async (req, res) => {
  const { name, cat, price, stock, image, description } = req.body;
  try {
    await pool.query(
      'UPDATE products SET name=$1, cat=$2, price=$3, stock=$4, image=COALESCE($5, image), description=$6 WHERE id=$7',
      [name, cat, price, stock, image || null, description || null, req.params.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/products/:id', async (req, res) => {
  try { await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== دسته‌بندی‌ها ==================
app.get('/api/categories', async (req, res) => {
  try { const result = await pool.query('SELECT * FROM categories ORDER BY id ASC'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/categories', async (req, res) => {
  const { name, icon } = req.body;
  if (!name) return res.status(400).json({ error: 'نام دسته الزامی است' });
  try {
    await pool.query('INSERT INTO categories (name, icon) VALUES ($1, $2)', [name, icon || null]);
    res.json({ success: true });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'این نام دسته قبلاً وجود دارد' });
    res.status(500).json({ error: err.message });
  }
});
app.put('/api/categories/:id', async (req, res) => {
  const { name, icon } = req.body;
  try {
    await pool.query('UPDATE categories SET name = $1, icon = $2 WHERE id = $3', [name, icon || null, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/categories/:id', async (req, res) => {
  try { await pool.query('DELETE FROM categories WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== بنرها ==================
app.get('/api/banners', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM banners WHERE active = true ORDER BY sort_order ASC, id ASC');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.get('/api/banners/all', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM banners ORDER BY sort_order ASC, id ASC');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/banners', async (req, res) => {
  const { image, sort_order } = req.body;
  try {
    await pool.query('INSERT INTO banners (image, sort_order) VALUES ($1,$2)', [image || null, sort_order || 0]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/banners/:id', async (req, res) => {
  const { image, active, sort_order } = req.body;
  try {
    await pool.query('UPDATE banners SET image=$1, active=$2, sort_order=$3 WHERE id=$4',
      [image, active, sort_order || 0, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/banners/:id', async (req, res) => {
  try { await pool.query('DELETE FROM banners WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== مشتری‌ها ==================
app.get('/api/customers', async (req, res) => {
  try { 
    const result = await pool.query("SELECT id, phone, username, name, pass FROM users WHERE role = 'customer' ORDER BY id DESC"); 
    res.json(result.rows); 
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/customers/:phone/details', async (req, res) => {
  const phone = req.params.phone;
  try {
    const user = await pool.query("SELECT id, phone, username, name, pass FROM users WHERE phone = $1", [phone]);
    if (user.rows.length === 0) return res.status(404).json({ error: 'مشتری یافت نشد' });
    const addresses = await pool.query('SELECT * FROM addresses WHERE user_phone = $1 ORDER BY id DESC', [phone]);
    const orders = await pool.query('SELECT * FROM orders WHERE user_phone = $1 ORDER BY id DESC', [phone]);
    const orderIds = orders.rows.map(o => o.id);
    let items = [];
    if (orderIds.length > 0) {
      const placeholders = orderIds.map((_, i) => `$${i + 1}`).join(',');
      const itemsRes = await pool.query(`SELECT * FROM order_items WHERE order_id IN (${placeholders})`, orderIds);
      items = itemsRes.rows;
    }
    res.json({ user: user.rows[0], addresses: addresses.rows, orders: orders.rows, items });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== ورود / ثبت‌نام ==================
app.post('/api/login', async (req, res) => {
  const { user, pass, role } = req.body;
  try {
    if (role === 'manager' && user === 'admin' && pass === '5329301') return res.json({ success: true, name: 'مدیر کل', role: 'manager' });
    
    if (role === 'courier') {
      const result = await pool.query('SELECT * FROM couriers WHERE username = $1 AND pass = $2', [user, pass]);
      if (result.rows.length > 0) {
        return res.json({ success: true, name: result.rows[0].name, username: result.rows[0].username, role: 'courier' });
      }
      return res.status(401).json({ error: 'اطلاعات پیک اشتباه است' });
    }
    
    const result = await pool.query('SELECT * FROM users WHERE username = $1 AND pass = $2', [user, pass]);
    if (result.rows.length > 0) {
      const u = result.rows[0];
      return res.json({ success: true, name: u.name, phone: u.phone, username: u.username, role: 'customer' });
    }
    return res.status(401).json({ error: 'نام کاربری یا رمز اشتباه است' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/send-otp', async (req, res) => {
  const { phone } = req.body;
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  try {
    await pool.query(`INSERT INTO otps (phone, code) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET code = $2`, [phone, otp]);
    res.json({ success: true, otp: otp }); 
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/register', async (req, res) => {
  const { phone, name, pass, username } = req.body;
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,}$/.test(username || '')) {
    return res.status(400).json({ error: 'نام کاربری باید انگلیسی باشد و حداقل ۳ کاراکتر داشته باشد.' });
  }
  if (!/^(?=.*[A-Za-z]{3,})(?=.*\d).{4,}$/.test(pass || '')) {
    return res.status(400).json({ error: 'رمز عبور باید حداقل ۳ حرف انگلیسی و یک عدد داشته باشد.' });
  }
  try {
    const dup = await pool.query('SELECT id FROM users WHERE username = $1 OR phone = $2', [username, phone]);
    if (dup.rows.length > 0) return res.status(400).json({ error: 'نام کاربری یا شماره موبایل قبلاً ثبت شده است.' });
    await pool.query("INSERT INTO users (phone, name, pass, role, username) VALUES ($1,$2,$3,'customer',$4)",
      [phone, name, pass, username]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'خطا در ثبت‌نام: ' + err.message }); }
});

app.put('/api/profile/:phone', async (req, res) => {
  const { name, username, pass } = req.body;
  try {
    const updates = [];
    const values = [];
    let idx = 1;
    if (name) { updates.push(`name = $${idx++}`); values.push(name); }
    if (username) {
      const dup = await pool.query('SELECT id FROM users WHERE username = $1 AND phone <> $2', [username, req.params.phone]);
      if (dup.rows.length > 0) return res.status(400).json({ error: 'این نام کاربری قبلاً استفاده شده است.' });
      updates.push(`username = $${idx++}`); values.push(username);
    }
    if (pass) { updates.push(`pass = $${idx++}`); values.push(pass); }
    if (!updates.length) return res.json({ success: true });
    values.push(req.params.phone);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE phone = $${idx}`, values);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== بازیابی رمز ==================
function generateRandomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let p = '';
  for (let i = 0; i < 8; i++) p += chars[Math.floor(Math.random() * chars.length)];
  return p;
}
app.post('/api/forgot/send-otp', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'شماره موبایل الزامی است' });
  try {
    const user = await pool.query('SELECT id FROM users WHERE phone = $1', [phone]);
    if (user.rows.length === 0) return res.status(404).json({ error: 'کاربری با این شماره یافت نشد' });
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    await pool.query(`INSERT INTO otps (phone, code) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET code = $2`, [phone, otp]);
    res.json({ success: true, otp });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/forgot/reset', async (req, res) => {
  const { phone, otp } = req.body;
  if (!phone || !otp) return res.status(400).json({ error: 'اطلاعات ناقص است' });
  try {
    const otpRes = await pool.query('SELECT * FROM otps WHERE phone = $1 AND code = $2', [phone, otp]);
    if (otpRes.rows.length === 0) return res.status(400).json({ error: 'کد تایید نادرست است' });
    const newPassword = generateRandomPassword();
    await pool.query('UPDATE users SET pass = $1 WHERE phone = $2', [newPassword, phone]);
    await pool.query('DELETE FROM otps WHERE phone = $1', [phone]);
    res.json({ success: true, username: phone, password: newPassword });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== آدرس‌ها ==================
app.get('/api/addresses', async (req, res) => {
  const { phone } = req.query;
  if (!phone) return res.status(400).json({ error: 'شماره کاربر الزامی است' });
  try {
    const result = await pool.query('SELECT * FROM addresses WHERE user_phone = $1 ORDER BY id DESC', [phone]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/addresses', async (req, res) => {
  const { phone, title, province, city, full_address } = req.body;
  if (!phone || !province || !city || !full_address) return res.status(400).json({ error: 'اطلاعات ناقص' });
  try {
    await pool.query('INSERT INTO addresses (user_phone, title, province, city, full_address) VALUES ($1,$2,$3,$4,$5)',
      [phone, title || 'خانه', province, city, full_address]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/addresses/:id', async (req, res) => {
  const { title, province, city, full_address } = req.body;
  try {
    await pool.query('UPDATE addresses SET title=$1, province=$2, city=$3, full_address=$4 WHERE id=$5',
      [title, province, city, full_address, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/addresses/:id', async (req, res) => {
  try { await pool.query('DELETE FROM addresses WHERE id = $1', [req.params.id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== کد تخفیف ==================
app.post('/api/coupons/validate', async (req, res) => {
  const { code, amount } = req.body;
  if (!code) return res.status(400).json({ error: 'کد تخفیف را وارد کنید' });
  try {
    const result = await pool.query('SELECT * FROM coupons WHERE code = $1 AND active = true', [code]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'کد تخفیف نامعتبر یا غیرفعال است' });
    const c = result.rows[0];
    if (amount < (c.min_buy || 0)) {
      return res.status(400).json({ error: `حداقل خرید برای این کد ${c.min_buy} تومان است` });
    }
    res.json({ success: true, percent: c.percent, discount: Math.floor(amount * c.percent / 100) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== سفارشات ==================
app.post('/api/orders', async (req, res) => {
  const { user, name, total, address, time, items, coupon_code, discount } = req.body;
  const date = new Date().toLocaleDateString('fa-IR');
  try {
    const result = await pool.query(
      'INSERT INTO orders (user_phone, name, total, address, time, date, coupon_code, discount, courier) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [user, name, total, address, time, date, coupon_code || null, discount || 0, 'ALL']
    );
    const orderId = result.rows[0].id;
    if (Array.isArray(items)) {
      for (const it of items) {
        await pool.query('INSERT INTO order_items (order_id, product_name, qty, price) VALUES ($1,$2,$3,$4)',
          [orderId, it.name, it.qty, it.price]);
      }
    }
    await pool.query('INSERT INTO notifications (role, title, message, date, order_id) VALUES ($1,$2,$3,$4,$5)',
      ['manager', 'سفارش جدید', `سفارش شماره ${orderId} توسط ${name} ثبت شد.`, date, orderId]);
    await pool.query('INSERT INTO notifications (role, title, message, date, order_id) VALUES ($1,$2,$3,$4,$5)',
      ['courier', 'سفارش جدید', `سفارش شماره ${orderId} آماده ارسال است.`, date, orderId]);
    res.json({ success: true, id: orderId });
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

app.get('/api/orders/:id/details', async (req, res) => {
  try {
    const order = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    if (order.rows.length === 0) return res.status(404).json({ error: 'سفارش یافت نشد' });
    const items = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [req.params.id]);
    const user = await pool.query('SELECT name, phone, username FROM users WHERE phone = $1', [order.rows[0].user_phone]);
    res.json({ order: order.rows[0], items: items.rows, user: user.rows[0] || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== پیک‌ها ==================
app.get('/api/couriers', async (req, res) => {
  try { const result = await pool.query('SELECT id, username, name FROM couriers'); res.json(result.rows); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/couriers', async (req, res) => {
  const { username, pass, name } = req.body;
  if(!username || !pass || !name) return res.status(400).json({ error: 'لطفاً تمام فیلدها را پر کنید.' });
  try {
    await pool.query('INSERT INTO couriers (username, pass, name) VALUES ($1, $2, $3)', [username, pass, name]);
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
      await pool.query('UPDATE couriers SET username = $1, name = $2, pass = $3 WHERE id = $4', [username, name, pass, req.params.id]);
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

// ================== اعلان‌ها ==================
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

// ================== کدهای تخفیف ==================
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
app.put('/api/coupons/:id/toggle', async (req, res) => {
  try {
    await pool.query('UPDATE coupons SET active = NOT active WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/coupons/:id', async (req, res) => {
  try { await pool.query('DELETE FROM coupons WHERE id = $1', [req.params.id]); res.json({ success: true }); } 
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ================== تنظیمات ==================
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
