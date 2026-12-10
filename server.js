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
const SUPPORT_WHATSAPP = process.env.SUPPORT_WHATSAPP || '';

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

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    usdt_balance REAL NOT NULL DEFAULT 1000,
    total_deposited REAL NOT NULL DEFAULT 1000,
    realized_pnl REAL NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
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
    type TEXT NOT NULL CHECK(type IN ('VIRTUAL_INIT', 'VIRTUAL_DEPOSIT', 'VIRTUAL_WITHDRAW', 'VIRTUAL_RESET')),
    amount REAL NOT NULL,
    note TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

app.use(express.json());
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 }
  })
);
app.use(express.static(path.join(__dirname, 'public')));

// ==================== LIVE MARKET ENGINE (Real prices + Safe Fallback) ====================

const marketState = {
  BTC: { price: 95680.0, changePct: 0.42, high: 97200.0, low: 94100.0, vol: 45200, candles: [], live: false },
  ETH: { price: 3375.0, changePct: 0.65, high: 3440.0, low: 3290.0, vol: 28900, candles: [], live: false },
  SOL: { price: 214.5, changePct: 1.15, high: 222.0, low: 206.8, vol: 84100, candles: [], live: false }
};

function seedFallbackCandles() {
  Object.keys(marketState).forEach((sym) => {
    const m = marketState[sym];
    if (m.candles.length) return;
    let p = m.price * 0.996;
    for (let i = 0; i < 40; i++) {
      const o = p;
      const c = Number((o * (1 + (Math.random() - 0.49) * 0.0025)).toFixed(2));
      const h = Number((Math.max(o, c) * (1 + Math.random() * 0.001)).toFixed(2));
      const l = Number((Math.min(o, c) * (1 - Math.random() * 0.001)).toFixed(2));
      m.candles.push({ open: o, high: h, low: l, close: c });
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

    // Fetch 1-minute candles for all 3 coins
    await Promise.all(
      ['BTC', 'ETH', 'SOL'].map(async (sym) => {
        const cRes = await fetch(
          `https://min-api.cryptocompare.com/data/v2/histominute?fsym=${sym}&tsym=USD&limit=40`,
          { signal: AbortSignal.timeout(5000) }
        );
        const cJson = await cRes.json();
        const list = cJson?.Data?.Data;
        if (Array.isArray(list) && list.length > 10) {
          marketState[sym].candles = list.map((c) => ({
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close)
          }));
          marketState[sym].price = marketState[sym].candles[marketState[sym].candles.length - 1].close;
        }
      })
    );
  } catch {
    // Fallback tick if upstream rate-limits or times out
    for (const sym of ['BTC', 'ETH', 'SOL']) {
      const m = marketState[sym];
      const o = m.price;
      const c = Number((o * (1 + (Math.random() - 0.495) * 0.002)).toFixed(2));
      const h = Number((Math.max(o, c) * (1 + Math.random() * 0.0008)).toFixed(2));
      const l = Number((Math.min(o, c) * (1 - Math.random() * 0.0008)).toFixed(2));
      m.price = c;
      m.candles.push({ open: o, high: h, low: l, close: c });
      if (m.candles.length > 45) m.candles.shift();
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

// ==================== AUTH & CONFIG ====================

function requireUser(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in first.' });
  const user = db.prepare('SELECT id, name, email, usdt_balance, total_deposited, realized_pnl, created_at FROM users WHERE id = ?').get(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Session expired.' });
  req.user = user;
  next();
}

app.get('/api/config', (req, res) => {
  res.json({
    supportWhatsappDigits: formatBdWhatsapp(SUPPORT_WHATSAPP)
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

// ==================== MARKET & TRADING ====================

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
    walletLogs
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

// ==================== VIRTUAL WALLET ====================

app.post('/api/wallet/deposit', requireUser, (req, res) => {
  const amt = Number(req.body.amount);
  if (!Number.isFinite(amt) || amt < 10 || amt > 50000) {
    return res.status(400).json({ error: 'Virtual deposit must be $10 to $50,000.' });
  }
  runTx(() => {
    db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance + ?, 2), total_deposited = ROUND(total_deposited + ?, 2) WHERE id = ?')
      .run(amt, amt, req.user.id);
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_DEPOSIT', ?, 'Simulated Virtual USDT deposit')").run(req.user.id, amt);
  });
  res.json({ message: `+$${amt} Virtual USDT added!` });
});

app.post('/api/wallet/withdraw', requireUser, (req, res) => {
  const amt = Number(req.body.amount);
  if (!Number.isFinite(amt) || amt < 10 || amt > 50000) {
    return res.status(400).json({ error: 'Virtual withdraw must be $10 to $50,000.' });
  }
  try {
    runTx(() => {
      const upd = db.prepare('UPDATE users SET usdt_balance = ROUND(usdt_balance - ?, 2) WHERE id = ? AND usdt_balance >= ?')
        .run(amt, req.user.id, amt);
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
    db.prepare("DELETE FROM trades WHERE user_id = ?").run(req.user.id);
    db.prepare("UPDATE users SET usdt_balance = 1000, total_deposited = 1000, realized_pnl = 0 WHERE id = ?").run(req.user.id);
    db.prepare("INSERT INTO wallet_logs (user_id, type, amount, note) VALUES (?, 'VIRTUAL_RESET', 1000, 'Virtual account reset to $1,000')").run(req.user.id);
  });
  res.json({ message: 'Virtual account reset to $1,000.00 vUSDT!' });
});

app.listen(PORT, () => {
  console.log(`AI Paper Trader running on port ${PORT}`);
});
