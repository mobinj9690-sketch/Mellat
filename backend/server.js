const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// اتصال به دیتابیس (گردو به صورت خودکار این آدرس را در محیط ست می‌کند)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// تست اتصال و ساخت جدول محصولات
pool.query(`
  CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255),
    cat VARCHAR(100),
    price INTEGER,
    stock INTEGER,
    image TEXT
  )
`).then(() => console.log('✅ Table ready'))
  .catch(err => console.error('❌ DB Error', err));

// یک API ساده برای تست
app.get('/api/test', (req, res) => {
  res.json({ message: 'Backend is working!' });
});

// API دریافت محصولات
app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM products');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
