const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const sqlite = require('node:sqlite');
const crypto = require('crypto');
const path = require('path');

const SqliteDB = sqlite.Database || sqlite.DatabaseSync;
const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@aipapertrader.demo').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@1234';
const ADMIN_6DIGIT_CODE = process.env.ADMIN_6DIGIT_CODE || '482916';
const RESET_CODE_TTL_MS = 15 * 60 * 1000;

const db = new SqliteDB(path.join(__dirname, 'paper_trader.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function runTx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function isUniqueError(err) {
  return err && (err.errcode === 2067 || (typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed')));
}

function formatBdWhatsapp(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('01') && digits.length === 11) digits = '88' + digits;
  return digits;
}

const sha256 = (str) => crypto.createHash('sha256').update(String(str)).digest('hex');

function safeCompare(aVal, bVal) {
  const a = Buffer.from(String(aVal || ''));
  const b = Buffer.from(String(bVal || ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    usdt_balance REAL NOT NULL DEFAULT 1000,
    total_deposited REAL NOT NULL DEFAULT 1000,
    realized_pnl REAL NOT NULL DEFAULT 0,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    code_hash TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at_ms INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    coin TEXT NOT NULL CHECK(coin IN ('BTC', 'ETH', 'SOL')),
    side TEXT NOT NULL CHECK(side IN ('BUY', 'SELL')),
    amount REAL NOT NULL CHECK(amount > 0),
    leverage INTEGER NOT NULL DEFAULT 1,
    entry_price REAL NOT NULL,
    exit_price REAL,
    tp_pct REAL NOT NULL,
    sl_pct REAL NOT NULL,
    pnl REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CLOSED')),
    reason TEXT DEFAULT '',
    is_bot INTEGER NOT NULL DEFAULT 0,
    opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    closed_at DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS wallet_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('VIRTUAL_INIT', 'VIRTUAL_DEPOSIT', 'VIRTUAL_WITHDRAW', 'VIRTUAL_RESET', 'ADMIN_VIRTUAL_GRANT')),
    amount REAL NOT NULL,
    note TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

// Safe migration if upgrading from older users table without is_admin
try {
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (!cols.some((c) => c.name === 'is_admin')) {
    db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;');
  }
} catch {}

function seedDatabase() {
  const adminExists = db.prepare('SELECT id FROM users WHERE is_admin = 1').get();
  if (!adminExists) {
    const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
    db.prepare('INSERT OR IGNORE INTO users (name, email, password_hash, usdt_balance, total_deposited, is_admin) VALUES (?, ?, ?, 0, 0, 1)')
      .run('System Admin', ADMIN_EMAIL, hash);
  }
  const setDefault = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  setDefault.run('support_whatsapp', process.env.SUPPORT_WHATSAPP || '');
  setDefault.run('notice_enabled', '0');
  setDefault.run('notice_title', 'Practice Notice');
  setDefault.run('notice_body', 'Simulated Paper Trading Only — Practice with Virtual USDT.');
}
seedDatabase();

app.use(express.json());
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 }
  })
);

// Built-in PWA assets so no extra files needed
app.get('/icon.svg', (req, res) => {
  res.type('image/svg+xml').send(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#059669"/><text x="256" y="340" text-anchor="middle" font-family="Arial,sans-serif" font-size="270" font-weight="800" fill="#ffffff">A</text></svg>`
  );
});

app.get('/manifest.json', (req, res) => {
  res.json({
    name: 'AI Paper Trader',
    short_name: 'Paper Trader',
    start_url: '/',
    display: 'standalone',
    background_color: '#070d19',
    theme_color: '#059669',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }]
  });
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript').send(
    `self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method==='GET')e.respondWith(fetch(e.request));});`
  );
});

app.use(express.static(path.join(__dirname, 'public')));

// ==================== LIVE MARKET ENGINE ====================

const marketState = {
  BTC: { price: 95680.0, changePct: 0.42, high: 97200.0, low: 94100.0, vol: 45200, candles: [], live: false },
  ETH: { price: 3375.0, changePct: 0.65, high: 3440.0, low: 3290.0, vol: 28900, candles: [], live: false },
  SOL: { price: 214.5, changePct: 1.15, high: 222.0, low: 206.8, vol: 84100, candles: [], live: false }
};

function seedFallbackCandles() {
  const baseTime = Math.floor(Date.now() / 1000) - 40 * 60;
  Object.keys(marketState).forEach((sym) => {
    const m = marketState[sym];
    if (m.candles.length) return;
    let p = m.price * 0.996;
    for (let i = 0; i < 40; i++) {
      const o = p;
      const c = Number((o * (1 + (Math.random() - 0.49) * 0.0025)).toFixed(2));
      const h = Number((Math.max(o, c) * (1 + Math.random() * 0.001)).toFixed(2));
      const l = Number((Math.min(o, c) * (1 - Math.random() * 0.001)).toFixed(2));
      m.candles.push({ time: baseTime + i * 60, open: o, high: h, low: l, close: c });
      p = c;
    }
    m.price = p;
  });
}
seedFallbackCandles();

async function refreshLiveMarket() {
  try {
    const tickerRes = await fetch(
      'https://min-api.cryptocompare.com/data/pricemultifull?fsyms=BTC,ETH,SOL&tsyms=USD',
      { signal: AbortSignal.timeout(5000) }
    );
    const tickerJson = await tickerRes.json();
    const raw = tickerJson?.RAW;
    if (!raw) throw new Error('No market data');

    for (const sym of ['BTC', 'ETH', 'SOL']) {
      if (raw[sym]?.USD) {
        const d = raw[sym].USD;
        marketState[sym].price = Number(d.PRICE || marketState[sym].price);
        marketState[sym].changePct = Number(d.CHANGEPCT24HOUR || 0);
        marketState[sym].high = Number(d.HIGH24HOUR || marketState[sym].high);
        marketState[sym].low = Number(d.LOW24HOUR || marketState[sym].low);
        marketState[sym].vol = Math.round(Number(d.VOLUME24HOUR || marketState[sym].vol));
        marketState[sym].live = true;
      }
    }

    await Promise.all(
      ['BTC', 'ETH', 'SOL'].map(async (sym) => {
        const cRes = await fetch(
          `https://min-api.cryptocompare.com/data/v2/histominute?fsym=${sym}&tsym=USD&limit=50`,
          { signal: AbortSignal.timeout(5000) }
        );
        const cJson = await cRes.json();
        const list = cJson?.Data?.Data;
        if (Array.isArray(list) && list.length > 10) {
          const seen = new Set();
          const cleaned = [];
          for (const c of list) {
            const t = Math.floor(Number(c.time));
            if (!seen.has(t)) {
              seen.add(t);
              cleaned.push({ time: t, open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close) });
            }
          }
          cleaned.sort((a, b) => a.time - b.time);
          marketState[sym].candles = cleaned;
          marketState[sym].price = cleaned[cleaned.length - 1].close;
        }
      })
    );
  } catch {
    for (const sym of ['BTC', 'ETH', 'SOL']) {
      const m = marketState[sym];
      const o = m.price;
      const c = Number((o * (1 + (Math.random() - 0.495) * 0.002)).toFixed(2));
      const h = Number((Math.max(o, c) * (1 + Math.random() * 0.0008)).toFixed(2));
      const l = Number((Math.min(o, c) * (1 - Math.random() * 0.0008)).toFixed(2));
      const lastTime = m.candles.length ? m.candles[m.candles.length - 1].time : Math.floor(Date.now() / 1000);
      const nextTime = Math.max(Math.floor(Date.now() / 1000), lastTime + 60);
      m.price = c;
      m.candles.push({ time: nextTime, open: o, high: h, low: l, close: c });
      if (m.candles.length > 55) m.candles.shift();
    }
  }
}

function calcTradePnl(trade) {
  const curPrice = marketState[trade.coin]?.price || trade.entry_price;
  const rawPct = ((curPrice - trade.entry_price) / trade.entry_price) * 100;
  const dirPct = trade.side === 'BUY' ? rawPct : -rawPct;
  const levPct = dirPct * Number(trade.leverage || 1);
  const pnl = Number((trade.amount * (levPct / 100)).toFixed(2));
  return { curPrice, levPct, pnl };
}

function evaluateOpenTradesTpSl() {
  const openTrades = db.prepare("SELECT * FROM trades WHERE status = 'OPEN'").all();
  for (const t of openTrades) {
    const { curPrice, levPct, pnl } = calcTradePnl(t);
    let reason = '';
    if (levPct >= Number(t.tp_pct)) reason = 'Take Profit';
    else if (levPct <= -Number(t.sl_pct)) reason = 'Stop Loss';
    else if (levPct <= -95) reason = 'Liquidation';

    if (reason) {
      try {
        runTx(() => {
          const upd = db.prepare("UPDATE trades SET status = 'CLOSED', exit_price = ?, pnl = ?, reason = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'OPEN'")
            .run(curPrice, pnl, reason, t.id);
          if (Number(upd.changes) !== 1) return;
          const returned = Math.max(0, Number((t.amount + pnl).toFixed(2)));
          db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance + ?, 2), realized_pnl = ROUND(realized_pnl + ?, 2) WHERE id = ?')
            .run(returned, pnl, t.user_id);
        });
      } catch {}
    }
  }
}

refreshLiveMarket();
setInterval(async () => {
  await refreshLiveMarket();
  evaluateOpenTradesTpSl();
}, 6000);

// ==================== MIDDLEWARE ====================

function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value || '';
}

function requireUser(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in first.' });
  const user = db.prepare('SELECT id, name, email, usdt_balance, total_deposited, realized_pnl, is_admin, created_at FROM users WHERE id = ?').get(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Session expired.' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.adminCandidateId || req.session.adminVerified !== true) {
    return res.status(403).json({ error: 'Admin login and 6-digit verification required.' });
  }
  const admin = db.prepare('SELECT id, name, email FROM users WHERE id = ? AND is_admin = 1').get(req.session.adminCandidateId);
  if (!admin) return res.status(403).json({ error: 'Unauthorized.' });
  req.admin = admin;
  next();
}

// ==================== PUBLIC & AUTH ====================

app.get('/api/config', (req, res) => {
  res.json({
    supportWhatsappDigits: formatBdWhatsapp(getSetting('support_whatsapp'))
  });
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'All fields are required.' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

  const cleanName = String(name).trim();
  const cleanEmail = String(email).trim().toLowerCase();
  const hash = bcrypt.hashSync(String(password), 10);

  try {
    const uid = runTx(() => {
      const info = db.prepare('INSERT INTO users (name, email, password_hash, usdt_balance, total_deposited) VALUES (?, ?, ?, 1000, 1000)')
        .run(cleanName, cleanEmail, hash);
      const id = Number(info.lastInsertRowid);
      db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_INIT', 1000, 'Starting Virtual USDT balance')").run(id);
      return id;
    });
    req.session.userId = uid;
    res.status(201).json({ message: 'Account created with $1,000 Virtual USDT!' });
  } catch (err) {
    if (isUniqueError(err)) return res.status(409).json({ error: 'Email already registered.' });
    res.status(500).json({ error: 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  req.session.userId = Number(u.id);
  res.json({ message: 'Welcome back!' });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.userId = null;
  res.json({ message: 'Logged out.' });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Email is required.' });

  const waDigits = formatBdWhatsapp(getSetting('support_whatsapp'));
  const waMsg = `Hello Support, I forgot my AI Paper Trader password for ${email}. Please send a 6-digit reset code.`;
  const whatsappUrl = waDigits ? `https://wa.me/${waDigits}?text=${encodeURIComponent(waMsg)}` : '';

  const u = db.prepare('SELECT id, is_admin FROM users WHERE email = ?').get(email);
  if (u && !u.is_admin) {
    db.prepare('INSERT INTO password_resets (user_id, email, status) VALUES (?, ?, \'PENDING\')').run(u.id, email);
  }

  res.json({
    whatsappUrl,
    message: 'If your email exists, a reset request was created. Contact Support for your 6-digit code.'
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();
  const newPassword = String(req.body.newPassword || '');

  if (!email || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter valid email and 6-digit code.' });
  if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });

  try {
    runTx(() => {
      const r = db.prepare("SELECT * FROM password_resets WHERE email = ? AND status = 'CODE_SENT' ORDER BY id DESC LIMIT 1").get(email);
      if (!r) throw new Error('NO_CODE');
      if (Date.now() > Number(r.expires_at_ms)) {
        db.prepare("UPDATE password_resets SET status = 'EXPIRED' WHERE id = ?").run(r.id);
        throw new Error('EXPIRED');
      }
      if (Number(r.attempts) >= 5) {
        db.prepare("UPDATE password_resets SET status = 'LOCKED' WHERE id = ?").run(r.id);
        throw new Error('LOCKED');
      }
      if (!safeCompare(sha256(code), r.code_hash)) {
        const next = Number(r.attempts) + 1;
        db.prepare('UPDATE password_resets SET attempts = ?, status = ? WHERE id = ?')
          .run(next, next >= 5 ? 'LOCKED' : 'CODE_SENT', r.id);
        throw new Error('WRONG_CODE');
      }
      const hash = bcrypt.hashSync(newPassword, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, r.user_id);
      db.prepare("UPDATE password_resets SET status = 'USED' WHERE id = ?").run(r.id);
    });
    res.json({ message: 'Password updated! You can now sign in.' });
  } catch (err) {
    if (err.message === 'WRONG_CODE') return res.status(400).json({ error: 'Incorrect 6-digit reset code.' });
    if (err.message === 'EXPIRED') return res.status(400).json({ error: 'Reset code expired.' });
    if (err.message === 'LOCKED') return res.status(429).json({ error: 'Too many wrong attempts.' });
    if (err.message === 'NO_CODE') return res.status(400).json({ error: 'No active reset code found.' });
    res.status(500).json({ error: 'Could not reset password.' });
  }
});

// ==================== MARKET, TRADES, VIRTUAL WALLET ====================

app.get('/api/market', (req, res) => {
  res.json({ markets: marketState });
});

app.get('/api/me', requireUser, (req, res) => {
  const openTrades = db.prepare("SELECT * FROM trades WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC").all(req.user.id);
  const closedTrades = db.prepare("SELECT * FROM trades WHERE user_id = ? AND status = 'CLOSED' ORDER BY id DESC LIMIT 50").all(req.user.id);
  const walletLogs = db.prepare('SELECT * FROM wallet_logs WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id);

  res.json({
    user: req.user,
    openTrades,
    closedTrades,
    walletLogs,
    notice: {
      enabled: getSetting('notice_enabled') === '1',
      title: getSetting('notice_title'),
      body: getSetting('notice_body')
    }
  });
});

app.post('/api/trades/open', requireUser, (req, res) => {
  const { coin, side, amount, leverage, tpPct, slPct, isBot } = req.body;
  if (!['BTC', 'ETH', 'SOL'].includes(coin)) return res.status(400).json({ error: 'Invalid coin.' });
  if (!['BUY', 'SELL'].includes(side)) return res.status(400).json({ error: 'Invalid side.' });

  const numAmt = Number(amount);
  const numLev = Math.min(10, Math.max(1, Math.round(Number(leverage || 1))));
  const numTp = Math.min(100, Math.max(0.2, Number(tpPct || 1.5)));
  const numSl = Math.min(90, Math.max(0.2, Number(slPct || 1.0)));

  if (!Number.isFinite(numAmt) || numAmt < 10 || numAmt > 50000) {
    return res.status(400).json({ error: 'Amount must be between $10 and $50,000 Virtual USDT.' });
  }

  const entryPrice = marketState[coin].price;
  try {
    const tradeId = runTx(() => {
      const upd = db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance - ?, 2) WHERE id = ? AND usdt_balance >= ?')
        .run(numAmt, req.user.id, numAmt);
      if (Number(upd.changes) !== 1) throw new Error('INSUFFICIENT_VUSDT');

      const info = db.prepare(`
        INSERT INTO trades (user_id, coin, side, amount, leverage, entry_price, tp_pct, sl_pct, status, is_bot)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
      `).run(req.user.id, coin, side, numAmt, numLev, entryPrice, numTp, numSl, isBot ? 1 : 0);
      return Number(info.lastInsertRowid);
    });
    res.status(201).json({ tradeId, entryPrice, message: `${side} ${coin} (${numLev}x) opened @ $${entryPrice}` });
  } catch (err) {
    if (err.message === 'INSUFFICIENT_VUSDT') return res.status(400).json({ error: 'Insufficient Virtual USDT.' });
    res.status(500).json({ error: 'Could not open trade.' });
  }
});

app.post('/api/trades/:id/close', requireUser, (req, res) => {
  const tradeId = Number(req.params.id);
  try {
    let closedPnl = 0;
    runTx(() => {
      const t = db.prepare("SELECT * FROM trades WHERE id = ? AND user_id = ? AND status = 'OPEN'").get(tradeId, req.user.id);
      if (!t) throw new Error('NOT_OPEN');
      const { curPrice, pnl } = calcTradePnl(t);
      closedPnl = pnl;

      const upd = db.prepare("UPDATE trades SET status = 'CLOSED', exit_price = ?, pnl = ?, reason = 'Manual Close', closed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'OPEN'")
        .run(curPrice, pnl, tradeId);
      if (Number(upd.changes) !== 1) throw new Error('NOT_OPEN');

      const returned = Math.max(0, Number((t.amount + pnl).toFixed(2)));
      db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance + ?, 2), realized_pnl = ROUND(realized_pnl + ?, 2) WHERE id = ?')
        .run(returned, pnl, req.user.id);
    });
    res.json({ pnl: closedPnl, message: `Position closed: ${closedPnl >= 0 ? '+' : ''}$${closedPnl} vUSDT` });
  } catch (err) {
    if (err.message === 'NOT_OPEN') return res.status(409).json({ error: 'Trade already closed.' });
    res.status(500).json({ error: 'Could not close position.' });
  }
});

app.post('/api/wallet/deposit', requireUser, (req, res) => {
  const amt = Number(req.body.amount);
  if (!Number.isFinite(amt) || amt < 10 || amt > 50000) return res.status(400).json({ error: 'Virtual top-up must be $10 to $50,000.' });
  runTx(() => {
    db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance + ?, 2), total_deposited = ROUND(total_deposited + ?, 2) WHERE id = ?')
      .run(amt, amt, req.user.id);
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_DEPOSIT', ?, 'Virtual USDT practice top-up')").run(req.user.id, amt);
  });
  res.json({ message: `+$${amt} Virtual USDT added!` });
});

app.post('/api/wallet/withdraw', requireUser, (req, res) => {
  const amt = Number(req.body.amount);
  if (!Number.isFinite(amt) || amt < 10 || amt > 50000) return res.status(400).json({ error: 'Simulated withdraw must be $10 to $50,000.' });
  try {
    runTx(() => {
      const upd = db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance - ?, 2) WHERE id = ? AND usdt_balance >= ?').run(amt, req.user.id, amt);
      if (Number(upd.changes) !== 1) throw new Error('INSUFFICIENT');
      db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_WITHDRAW', ?, 'Simulated Virtual USDT withdrawal')").run(req.user.id, amt);
    });
    res.json({ message: `Simulated withdrawal of $${amt} vUSDT completed.` });
  } catch {
    res.status(400).json({ error: 'Insufficient Virtual USDT balance.' });
  }
});

app.post('/api/wallet/reset', requireUser, (req, res) => {
  runTx(() => {
    db.prepare('DELETE FROM trades WHERE user_id = ?').run(req.user.id);
    db.prepare('UPDATE users SET usdt_balance = 1000, total_deposited = 1000, realized_pnl = 0 WHERE id = ?').run(req.user.id);
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_RESET', 1000, 'Virtual account reset to $1,000')").run(req.user.id);
  });
  res.json({ message: 'Virtual account reset to $1,000.00 vUSDT!' });
});

// ==================== ADMIN ROUTES (No payment numbers / TRC20) ====================

app.get('/api/admin/status', (req, res) => {
  res.json({ hasCandidate: Boolean(req.session.adminCandidateId), verified: Boolean(req.session.adminVerified) });
});

app.post('/api/admin/login', (req, res) => {
  const { email, password } = req.body;
  const admin = db.prepare('SELECT * FROM users WHERE email = ? AND is_admin = 1').get(String(email || '').trim().toLowerCase());
  if (!admin || !bcrypt.compareSync(String(password || ''), admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid admin credentials.' });
  }
  req.session.adminCandidateId = Number(admin.id);
  req.session.adminVerified = false;
  res.json({ message: 'Enter the 6-digit admin verification code.' });
});

app.post('/api/admin/verify-code', (req, res) => {
  if (!req.session.adminCandidateId) return res.status(401).json({ error: 'Complete step 1 login first.' });
  const code = String(req.body.code || '').trim();
  if (!/^\d{6}$/.test(code) || !safeCompare(code, ADMIN_6DIGIT_CODE)) {
    return res.status(403).json({ error: 'Incorrect 6-digit verification code.' });
  }
  req.session.adminVerified = true;
  res.json({ message: 'Admin session verified.' });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.adminCandidateId = null;
  req.session.adminVerified = false;
  res.json({ message: 'Admin locked.' });
});

app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
  const users = db.prepare('SELECT id, name, email, usdt_balance, total_deposited, realized_pnl, created_at FROM users WHERE is_admin = 0 ORDER BY id DESC LIMIT 100').all();
  const resets = db.prepare('SELECT id, email, status, created_at FROM password_resets ORDER BY id DESC LIMIT 50').all();
  const totalOpen = db.prepare("SELECT COUNT(*) AS c FROM trades WHERE status = 'OPEN'").get().c;

  res.json({
    counts: { total_users: users.length, open_trades: totalOpen, pending_resets: resets.filter((r) => r.status === 'PENDING').length },
    users,
    passwordResets: resets,
    settings: {
      support_whatsapp: getSetting('support_whatsapp'),
      notice_enabled: getSetting('notice_enabled') === '1',
      notice_title: getSetting('notice_title'),
      notice_body: getSetting('notice_body')
    }
  });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const { support_whatsapp, notice_enabled, notice_title, notice_body } = req.body;
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  runTx(() => {
    upsert.run('support_whatsapp', String(support_whatsapp || '').trim());
    upsert.run('notice_enabled', notice_enabled ? '1' : '0');
    upsert.run('notice_title', String(notice_title || 'Practice Notice').trim().slice(0, 100));
    upsert.run('notice_body', String(notice_body || '').trim().slice(0, 1000));
  });
  res.json({ message: 'Support WhatsApp & Notice saved!' });
});

app.post('/api/admin/users/:id/grant-virtual', requireAdmin, (req, res) => {
  const uid = Number(req.params.id);
  const amt = Number(req.body.amount);
  if (!Number.isFinite(amt) || amt < 10 || amt > 50000) return res.status(400).json({ error: 'Virtual credit must be $10 to $50,000.' });

  runTx(() => {
    const upd = db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance + ?, 2), total_deposited = ROUND(total_deposited + ?, 2) WHERE id = ? AND is_admin = 0').run(amt, amt, uid);
    if (Number(upd.changes) !== 1) throw new Error('NOT_FOUND');
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'ADMIN_VIRTUAL_GRANT', ?, 'Admin granted Virtual Practice USDT')").run(uid, amt);
  });
  res.json({ message: `+$${amt} Virtual USDT granted!` });
});

app.post('/api/admin/users/:id/reset-virtual', requireAdmin, (req, res) => {
  const uid = Number(req.params.id);
  runTx(() => {
    db.prepare('DELETE FROM trades WHERE user_id = ?').run(uid);
    db.prepare('UPDATE users SET usdt_balance = 1000, total_deposited = 1000, realized_pnl = 0 WHERE id = ? AND is_admin = 0').run(uid);
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_RESET', 1000, 'Admin reset Virtual account to $1,000')").run(uid);
  });
  res.json({ message: 'User virtual account reset to $1,000.' });
});

app.post('/api/admin/password-resets/:id/generate-code', requireAdmin, (req, res) => {
  const rid = Number(req.params.id);
  const code = crypto.randomInt(100000, 1000000).toString();
  const exp = Date.now() + RESET_CODE_TTL_MS;
  const upd = db.prepare("UPDATE password_resets SET status = 'CODE_SENT', code_hash = ?, attempts = 0, expires_at_ms = ? WHERE id = ? AND status IN ('PENDING', 'CODE_SENT')")
    .run(sha256(code), exp, rid);
  if (Number(upd.changes) !== 1) return res.status(409).json({ error: 'Reset request already used or not found.' });
  res.json({ code, message: `Reset code generated: ${code}` });
});

app.post('/api/admin/password-resets/:id/reject', requireAdmin, (req, res) => {
  db.prepare("UPDATE password_resets SET status = 'REJECTED' WHERE id = ?").run(Number(req.params.id));
  res.json({ message: 'Reset request rejected.' });
});

app.listen(PORT, () => {
  console.log(`AI Paper Trader running on port ${PORT}`);
});
