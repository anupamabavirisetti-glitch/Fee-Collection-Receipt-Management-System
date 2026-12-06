require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
let pool;

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'development-only-change-me',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const requireAuth = (req, res, next) => req.session.user ? next() : res.status(401).json({error:'Please log in.'});
const requireAdmin = (req, res, next) => req.session.user?.role === 'admin' ? next() : res.status(403).json({error:'Admin access required.'});

async function initialize() {
  // Create the database separately by running database.sql in phpMyAdmin/MySQL Workbench.
  pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'fee_management',
    waitForConnections: true, connectionLimit: 10, decimalNumbers: true
  });
  await pool.query('SELECT 1');
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM users');
  if (rows[0].n === 0) {
    const adminHash = await bcrypt.hash('Admin@123', 10);
    const cashierHash = await bcrypt.hash('Cashier@123', 10);
    await pool.query(
      'INSERT INTO users (username,password_hash,role) VALUES (?,?,?),(?,?,?)',
      ['admin',adminHash,'admin','cashier',cashierHash,'cashier']
    );
  }
}

app.post('/api/login', asyncRoute(async (req,res) => {
  const {username,password} = req.body;
  const [rows] = await pool.query('SELECT * FROM users WHERE username=?', [username]);
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
    return res.status(401).json({error:'Invalid username or password.'});
  }
  req.session.user = {id:rows[0].id, username:rows[0].username, role:rows[0].role};
  res.json({user:req.session.user});
}));
app.post('/api/logout', (req,res) => req.session.destroy(() => res.json({ok:true})));
app.get('/api/me', (req,res) => res.json({user:req.session.user || null}));

app.get('/api/dashboard', requireAuth, asyncRoute(async (req,res) => {
  const [[students]] = await pool.query('SELECT COUNT(*) AS count FROM students');
  const [[collected]] = await pool.query('SELECT COALESCE(SUM(amount),0) AS amount FROM payments');
  const [[pending]] = await pool.query('SELECT COALESCE(SUM(total_amount-paid_amount),0) AS amount FROM student_fees');
  const [[transactions]] = await pool.query('SELECT COUNT(*) AS count FROM payments');
  const [recent] = await pool.query(`SELECT p.receipt_no,p.amount,p.payment_mode,p.paid_at,s.name,s.admission_no
    FROM payments p JOIN student_fees sf ON p.student_fee_id=sf.id
    JOIN students s ON sf.student_id=s.id ORDER BY p.id DESC LIMIT 8`);
  res.json({students:students.count,collected:collected.amount,pending:pending.amount,transactions:transactions.count,recent});
}));

app.get('/api/students', requireAuth, asyncRoute(async (req,res) => {
  const q = `%${req.query.q || ''}%`;
  const [rows] = await pool.query(
    'SELECT * FROM students WHERE name LIKE ? OR admission_no LIKE ? ORDER BY id DESC LIMIT 200',[q,q]);
  res.json(rows);
}));
app.post('/api/students', requireAuth, requireAdmin, asyncRoute(async (req,res) => {
  const {admission_no,name,course,year_level,phone,email} = req.body;
  if (!admission_no || !name || !course || !year_level) return res.status(400).json({error:'Fill all required student fields.'});
  await pool.query('INSERT INTO students(admission_no,name,course,year_level,phone,email) VALUES(?,?,?,?,?,?)',
    [admission_no,name,course,year_level,phone || null,email || null]);
  res.json({ok:true});
}));
app.put('/api/students/:id', requireAuth, requireAdmin, asyncRoute(async (req,res) => {
  const {name,course,year_level,phone,email} = req.body;
  await pool.query('UPDATE students SET name=?,course=?,year_level=?,phone=?,email=? WHERE id=?',
    [name,course,year_level,phone || null,email || null,req.params.id]);
  res.json({ok:true});
}));
app.delete('/api/students/:id', requireAuth, requireAdmin, asyncRoute(async (req,res) => {
  await pool.query('DELETE FROM students WHERE id=?',[req.params.id]); res.json({ok:true});
}));

app.get('/api/fees', requireAuth, asyncRoute(async (req,res) => {
  const [rows] = await pool.query('SELECT * FROM fee_structures ORDER BY id DESC'); res.json(rows);
}));
app.post('/api/fees', requireAuth, requireAdmin, asyncRoute(async (req,res) => {
  const {fee_name,course,academic_year,amount} = req.body;
  if (!fee_name || !course || !academic_year || !(Number(amount)>0)) return res.status(400).json({error:'Enter valid fee details.'});
  await pool.query('INSERT INTO fee_structures(fee_name,course,academic_year,amount) VALUES(?,?,?,?)',
    [fee_name,course,academic_year,Number(amount)]);
  res.json({ok:true});
}));
app.post('/api/assign-fee', requireAuth, requireAdmin, asyncRoute(async (req,res) => {
  const {student_id,fee_structure_id} = req.body;
  const [[fee]] = await pool.query('SELECT amount FROM fee_structures WHERE id=?',[fee_structure_id]);
  if (!fee) return res.status(404).json({error:'Fee structure not found.'});
  await pool.query('INSERT INTO student_fees(student_id,fee_structure_id,total_amount) VALUES(?,?,?)',
    [student_id,fee_structure_id,fee.amount]);
  res.json({ok:true});
}));
app.get('/api/student-fees', requireAuth, asyncRoute(async (req,res) => {
  const [rows] = await pool.query(`SELECT sf.id,s.name,s.admission_no,fs.fee_name,sf.total_amount,sf.paid_amount,
    (sf.total_amount-sf.paid_amount) AS balance FROM student_fees sf
    JOIN students s ON sf.student_id=s.id JOIN fee_structures fs ON sf.fee_structure_id=fs.id
    ORDER BY sf.id DESC`);
  res.json(rows);
}));
app.post('/api/payments', requireAuth, asyncRoute(async (req,res) => {
  const {student_fee_id,amount,payment_mode,reference_no} = req.body;
  const value = Number(amount);
  if (!student_fee_id || !(value>0) || !['Cash','UPI','Card','Cheque'].includes(payment_mode))
    return res.status(400).json({error:'Enter a valid payment.'});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[fee]] = await conn.query('SELECT * FROM student_fees WHERE id=? FOR UPDATE',[student_fee_id]);
    if (!fee) throw new Error('Fee record not found.');
    const balance = Number(fee.total_amount)-Number(fee.paid_amount);
    if (value > balance + 0.001) throw new Error(`Payment exceeds pending balance of ₹${balance.toFixed(2)}.`);
    const receipt = `FCR-${Date.now()}-${Math.floor(Math.random()*900+100)}`;
    const [result] = await conn.query(
      'INSERT INTO payments(receipt_no,student_fee_id,amount,payment_mode,reference_no,received_by) VALUES(?,?,?,?,?,?)',
      [receipt,student_fee_id,value,payment_mode,reference_no || null,req.session.user.id]);
    await conn.query('UPDATE student_fees SET paid_amount=paid_amount+? WHERE id=?',[value,student_fee_id]);
    await conn.commit();
    res.json({ok:true,id:result.insertId,receipt_no:receipt});
  } catch(e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}));
app.get('/api/payments', requireAuth, asyncRoute(async (req,res) => {
  const [rows] = await pool.query(`SELECT p.*,s.name,s.admission_no,fs.fee_name FROM payments p
    JOIN student_fees sf ON p.student_fee_id=sf.id JOIN students s ON sf.student_id=s.id
    JOIN fee_structures fs ON sf.fee_structure_id=fs.id ORDER BY p.id DESC LIMIT 300`);
  res.json(rows);
}));
app.get('/api/reports', requireAuth, asyncRoute(async (req,res) => {
  const [monthly] = await pool.query(`SELECT DATE_FORMAT(paid_at,'%Y-%m') AS month,SUM(amount) AS total
    FROM payments GROUP BY DATE_FORMAT(paid_at,'%Y-%m') ORDER BY month DESC LIMIT 12`);
  const [modes] = await pool.query('SELECT payment_mode, SUM(amount) AS total, COUNT(*) AS count FROM payments GROUP BY payment_mode');
  res.json({monthly,modes});
}));
app.get('/api/receipt/:id', requireAuth, asyncRoute(async (req,res) => {
  const [[row]] = await pool.query(`SELECT p.*,s.name,s.admission_no,s.course,fs.fee_name,
    sf.total_amount,sf.paid_amount,(sf.total_amount-sf.paid_amount) AS balance
    FROM payments p JOIN student_fees sf ON p.student_fee_id=sf.id
    JOIN students s ON sf.student_id=s.id JOIN fee_structures fs ON sf.fee_structure_id=fs.id
    WHERE p.id=?`,[req.params.id]);
  if (!row) return res.status(404).json({error:'Receipt not found.'});
  res.json(row);
}));

app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next) => {
  console.error(err);
  res.status(500).json({error: err.code === 'ER_DUP_ENTRY' ? 'That admission number or value already exists.' : (err.message || 'Server error.')});
});

initialize().then(() => app.listen(PORT, () => console.log(`Fee Management System running at http://localhost:${PORT}`)))
  .catch(err => { console.error('Database connection failed. Run database.sql and check .env settings.'); console.error(err.message); process.exit(1); });
