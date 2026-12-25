require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { query } = require('../src/config/db');

const authRoutes = require('../src/routes/auth');
const usersRoutes = require('../src/routes/users');
const visitsRoutes = require('../src/routes/visits');
const uploadsRoutes = require('../src/routes/uploads');
const reportsRoutes = require('../src/routes/reports');
const stateRoutes = require('../src/routes/state');
const salesRoutes = require('../src/routes/sales');
const expensesRoutes = require('../src/routes/expenses');
const servicesRoutes = require('../src/routes/services');
const settingsRoutes = require('../src/routes/settings');
const referenceRoutes = require('../src/routes/reference');

const app = express();

// Trust Vercel/Reverse-Proxy X-Forwarded-For for accurate rate limiting
app.set('trust proxy', 1);

app.use(helmet());

const envOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const defaultProdOrigins = [
  'https://pharmacare-frontend-gray.vercel.app',
  'https://pharmacare-ab4b6.web.app',
  'https://pharmacare-ab4b6.firebaseapp.com'
];

const isProductionEnv = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const allowedOrigins = envOrigins.length > 0 ? envOrigins : (isProductionEnv ? defaultProdOrigins : []);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.length === 0 && !isProductionEnv) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('CORS origin denied'));
    },
    credentials: true
  })
);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.originalUrl === '/api/health',
  message: { error: 'Too many API requests. Please slow down and try again.' }
});
app.use('/api/', apiLimiter);

app.use(express.json({ limit: '5mb' }));

// Health is exempt from the rate limiter, so cache the DB probe briefly:
// a flood of health checks must not monopolise the single-connection pool.
let healthCache = { at: 0, ok: false, serverTime: null };
app.get('/api/health', async (_req, res) => {
  const now = Date.now();
  if (now - healthCache.at < 10000) {
    if (!healthCache.ok) {
      return res.status(500).json({ ok: false, error: 'Database connection check failed.' });
    }
    return res.json({ ok: true, service: 'pharmacare-backend', serverTime: healthCache.serverTime });
  }
  try {
    const dbRes = await query('SELECT NOW() AS server_time');
    healthCache = { at: now, ok: true, serverTime: dbRes.rows[0]?.server_time || new Date().toISOString() };
    return res.json({
      ok: true,
      service: 'pharmacare-backend',
      serverTime: healthCache.serverTime
    });
  } catch (err) {
    healthCache = { at: now, ok: false, serverTime: null };
    return res.status(500).json({ ok: false, error: 'Database connection check failed.' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/visits', visitsRoutes);
app.use('/api/uploads', uploadsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/state', stateRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/services', servicesRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/reference', referenceRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

app.use((err, _req, res, _next) => {
  if (err && err.message === 'CORS origin denied') {
    return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  console.error('[PharmaCare Backend] Unhandled error:', err && err.message ? err.message : err);
  return res.status(err && err.status ? err.status : 500).json({ error: 'Internal server error.' });
});

// Local development server (when run directly with `node api/index.js`)
if (require.main === module) {
  const port = Number(process.env.PORT) || 4000;
  app.listen(port, () => {
    console.log(`[PharmaCare Backend] Running on http://localhost:${port}`);
  });
}

module.exports = app;
