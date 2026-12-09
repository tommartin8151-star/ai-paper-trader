const STORAGE_KEY = 'ai_paper_trader_v1';

const I18N = {
  en: {
    simBanner: 'Simulated Paper Trading Only · Virtual USDT · No Real Money or Exchange Deposits',
    lastPrice: 'Last Simulated Price',
    change24h: '24h Change',
    high24h: '24h High',
    low24h: '24h Low',
    vol24h: '24h Volume',
    rsiLabel: 'Simulated Indicator',
    chartTitle: 'Live Simulated Price Chart',
    manualOrder: 'Quick Paper Trade (Virtual USDT)',
    amountLabel: 'Amount (vUSDT)',
    buyBtn: 'BUY / LONG (Paper)',
    sellBtn: 'SELL / SHORT (Paper)',
    botTitle: 'Auto-Trading Simulation Bot',
    botSub: 'Automatically trades Virtual USDT based on RSI & Momentum',
    strategyLabel: 'Strategy',
    botSizeLabel: 'Order Size (vUSDT)',
    botLogsTitle: 'AI Bot Activity Log',
    totalEquity: 'Virtual Equity',
    realizedPnl: 'Realized PnL (Profit/Loss)',
    unrealizedPnl: 'Floating PnL',
    winRate: 'Win Rate',
    openPositions: 'Open Paper Positions',
    closedHistory: 'Closed Trades (Profit / Loss)',
    availUsdt: 'Available Virtual USDT',
    totalVDep: 'Total Virtual Deposited',
    netProfit: 'Net Trading PnL',
    vDepositTitle: 'Virtual USDT Deposit (Practice Only)',
    addVUsdt: 'Add Virtual USDT',
    vWithdrawTitle: 'Virtual USDT Withdraw (Simulated)',
    wdVUsdt: 'Simulate Withdraw',
    resetAcc: 'Reset Virtual Account ($1,000)',
    walLedger: 'Virtual Wallet History'
  },
  bn: {
    simBanner: 'শুধুমাত্র সিমুলেটেড পেপার ট্রেডিং · ভার্চুয়াল USDT · কোনো আসল টাকা বা ডিপোজিট নয়',
    lastPrice: 'বর্তমান সিমুলেটেড দাম',
    change24h: '২৪ ঘণ্টায় পরিবর্তন',
    high24h: '২৪ ঘণ্টার সর্বোচ্চ',
    low24h: '২৪ ঘণ্টার সর্বনিম্ন',
    vol24h: '২৪ ঘণ্টার ভলিউম',
    rsiLabel: 'সিমুলেটেড ইন্ডিকেটর',
    chartTitle: 'লাইভ সিমুলেটেড প্রাইস চার্ট',
    manualOrder: 'দ্রুত পেপার ট্রেড (ভার্চুয়াল USDT)',
    amountLabel: 'পরিমাণ (vUSDT)',
    buyBtn: 'BUY / LONG (পেপার)',
    sellBtn: 'SELL / SHORT (পেপার)',
    botTitle: 'অটো-ট্রেডিং সিমুলেশন বট',
    botSub: 'RSI এবং মোমেন্টাম অনুযায়ী অটোমেটিক ভার্চুয়াল ট্রেড করে',
    strategyLabel: 'কৌশল (Strategy)',
    botSizeLabel: 'প্রতি ট্রেডের পরিমাণ (vUSDT)',
    botLogsTitle: 'AI বটের কাজের ইতিহাস',
    totalEquity: 'মোট ভার্চুয়াল ব্যালেন্স',
    realizedPnl: 'মোট লাভ / লস (PnL)',
    unrealizedPnl: 'চলমান লাভ / লস',
    winRate: 'জয়ের হার (Win Rate)',
    openPositions: 'চলমান ট্রেড (Open)',
    closedHistory: 'বন্ধ হওয়া ট্রেড (লাভ/লস)',
    availUsdt: 'ব্যবহারযোগ্য ভার্চুয়াল USDT',
    totalVDep: 'মোট ভার্চুয়াল ডিপোজিট',
    netProfit: 'নিট ট্রেডিং লাভ/লস',
    vDepositTitle: 'ভার্চুয়াল USDT ডিপোজিট (প্র্যাকটিস)',
    addVUsdt: 'ভার্চুয়াল USDT যোগ করুন',
    vWithdrawTitle: 'ভার্চুয়াল USDT উইথড্র (সিমুলেটেড)',
    wdVUsdt: 'সিমুলেট উইথড্র',
    resetAcc: 'অ্যাকাউন্ট রিসেট করুন ($১,০০০)',
    walLedger: 'ভার্চুয়াল ওয়ালেট ইতিহাস'
  }
};

function defaultState() {
  return {
    usdt: 1000,
    totalDeposited: 1000,
    realizedPnl: 0,
    openPositions: [],
    closedTrades: [],
    walletHistory: [
      { id: 'w1', type: 'VIRTUAL_INIT', amount: 1000, note: 'Initial Virtual USDT credit', time: new Date().toLocaleTimeString() }
    ],
    botRunning: false,
    botConfig: { strategy: 'rsi', amount: 250, tp: 0.8, sl: 0.6 },
    botLogs: ['[System] AI Paper Trading Bot ready. Toggle START BOT to test auto-trading.'],
    lang: 'en'
  };
}

let state = loadState();
let activeView = 'terminal';
let activeCoin = 'BTC';
let tickCounter = 0;

const markets = {
  BTC: { price: 95681.99, open: 95400, high: 97668.58, low: 94466.83, vol: 69537, history: [] },
  ETH: { price: 3375.40, open: 3340, high: 3425.10, low: 3295.00, vol: 41280, history: [] },
  SOL: { price: 214.80, open: 211.50, high: 221.40, low: 207.20, vol: 93110, history: [] }
};

function initMarketHistory() {
  Object.keys(markets).forEach((sym) => {
    const m = markets[sym];
    let p = m.price * 0.996;
    m.history = [];
    for (let i = 0; i < 40; i++) {
      p = p * (1 + (Math.random() - 0.49) * 0.003);
      m.history.push(Number(p.toFixed(2)));
    }
    m.price = m.history[m.history.length - 1];
  });
}
initMarketHistory();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...defaultState(), ...JSON.parse(raw) } : defaultState();
  } catch {
    return defaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function fmtUsd(v) {
  return '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPnl(v) {
  const n = Number(v || 0);
  const sign = n > 0 ? '+' : '';
  return `${sign}$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function showToast(msg, type = 'success') {
  const box = document.getElementById('toast-box');
  const el = document.createElement('div');
  el.className = `${type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'} text-white px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold pointer-events-auto`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function setLang(lang) {
  state.lang = lang;
  saveState();
  const dict = I18N[lang] || I18N.en;
  document.getElementById('sim-banner').textContent = dict.simBanner;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });
  document.getElementById('lang-en').className = `px-2 py-1 rounded-md ${lang === 'en' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`;
  document.getElementById('lang-bn').className = `px-2 py-1 rounded-md ${lang === 'bn' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`;
}

function switchView(view) {
  activeView = view;
  ['terminal', 'bot', 'pnl', 'wallet'].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle('hidden', v !== view);
  });
  document.querySelectorAll('.v-tab').forEach((btn) => {
    const isAct = btn.dataset.view === view;
    if (btn.closest('header')) {
      btn.className = `v-tab px-4 py-1.5 rounded-lg text-xs font-semibold ${isAct ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`;
    } else {
      btn.className = `v-tab flex flex-col items-center justify-center text-[11px] font-semibold ${isAct ? 'text-emerald-400' : 'text-slate-400'}`;
    }
  });
  renderAll();
}

function changeCoin() {
  activeCoin = document.getElementById('coin-select').value;
  renderTerminal();
}

function calcRSI(prices) {
  if (prices.length < 15) return 50;
  let gains = 0, losses = 0;
  for (let i = prices.length - 14; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  if (losses === 0) return 99;
  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function stepMarket() {
  Object.keys(markets).forEach((sym) => {
    const m = markets[sym];
    const pct = (Math.random() - 0.495) * 0.0045;
    m.price = Number((m.price * (1 + pct)).toFixed(2));
    if (m.price > m.high) m.high = m.price;
    if (m.price < m.low) m.low = m.price;
    m.vol += Math.floor(Math.random() * 25);
    m.history.push(m.price);
    if (m.history.length > 45) m.history.shift();
  });
}

function getPosPnl(pos) {
  const cur = markets[pos.coin]?.price || pos.entryPrice;
  const rawPct = ((cur - pos.entryPrice) / pos.entryPrice) * 100;
  const dirPct = pos.side === 'BUY' ? rawPct : -rawPct;
  const pnl = Number((pos.amount * (dirPct / 100)).toFixed(2));
  return { cur, dirPct, pnl };
}

function openPaperTrade(side, customAmt, customTp, customSl, isBot = false) {
  const amt = Number(customAmt ?? document.getElementById('trade-amount').value);
  const tp = Number(customTp ?? document.getElementById('trade-tp').value);
  const sl = Number(customSl ?? document.getElementById('trade-sl').value);

  if (!Number.isFinite(amt) || amt < 10) return showToast('Minimum trade is $10 vUSDT.', 'error');
  if (state.usdt < amt) {
    if (!isBot) showToast('Insufficient Virtual USDT! Add more in Virtual Wallet.', 'error');
    return false;
  }

  const entryPrice = markets[activeCoin].price;
  state.usdt = Number((state.usdt - amt).toFixed(2));
  state.openPositions.unshift({
    id: 'P' + Date.now() + Math.floor(Math.random() * 999),
    coin: activeCoin,
    side,
    amount: amt,
    entryPrice,
    tpPct: tp,
    slPct: sl,
    isBot,
    openedAt: new Date().toLocaleTimeString()
  });

  if (isBot) {
    addBotLog(`[BOT] Opened ${side} ${activeCoin} ($${amt}) @ ${fmtUsd(entryPrice)} | TP:${tp}% SL:${sl}%`);
  } else {
    showToast(`${side} ${activeCoin} opened @ ${fmtUsd(entryPrice)}`);
  }
  saveState();
  renderAll();
  return true;
}

function closePosition(id, reason = 'Manual Close') {
  const idx = state.openPositions.findIndex((p) => p.id === id);
  if (idx === -1) return;
  const pos = state.openPositions[idx];
  const { cur, pnl } = getPosPnl(pos);

  state.openPositions.splice(idx, 1);
  const returned = Math.max(0, Number((pos.amount + pnl).toFixed(2)));
  state.usdt = Number((state.usdt + returned).toFixed(2));
  state.realizedPnl = Number((state.realizedPnl + pnl).toFixed(2));

  state.closedTrades.unshift({
    id: pos.id,
    coin: pos.coin,
    side: pos.side,
    amount: pos.amount,
    entryPrice: pos.entryPrice,
    exitPrice: cur,
    pnl,
    reason,
    isBot: pos.isBot,
    closedAt: new Date().toLocaleTimeString()
  });
  if (state.closedTrades.length > 60) state.closedTrades.pop();

  if (pos.isBot) {
    addBotLog(`[BOT] Closed ${pos.side} ${pos.coin} (${reason}) | PnL: ${fmtPnl(pnl)}`);
  } else {
    showToast(`Closed ${pos.coin}: ${fmtPnl(pnl)}`, pnl >= 0 ? 'success' : 'error');
  }
  saveState();
}

function checkAutoTpSl() {
  const toClose = [];
  for (const pos of state.openPositions) {
    const { dirPct } = getPosPnl(pos);
    if (dirPct >= pos.tpPct) toClose.push({ id: pos.id, reason: 'Take Profit' });
    else if (dirPct <= -pos.slPct) toClose.push({ id: pos.id, reason: 'Stop Loss' });
  }
  toClose.forEach((item) => closePosition(item.id, item.reason));
}

function runBotTick() {
  if (!state.botRunning) return;
  const botOpenCount = state.openPositions.filter((p) => p.isBot).length;
  if (botOpenCount >= 2) return;

  const m = markets[activeCoin];
  const rsi = calcRSI(m.history);
  const cfg = state.botConfig;

  let signal = null;
  if (cfg.strategy === 'rsi') {
    if (rsi < 42) signal = 'BUY';
    else if (rsi > 58) signal = 'SELL';
  } else {
    const len = m.history.length;
    if (len >= 3) {
      if (m.history[len - 1] > m.history[len - 3]) signal = 'BUY';
      else if (m.history[len - 1] < m.history[len - 3]) signal = 'SELL';
    }
  }

  if (signal) {
    openPaperTrade(signal, cfg.amount, cfg.tp, cfg.sl, true);
  }
}

function addBotLog(line) {
  state.botLogs.unshift(`${new Date().toLocaleTimeString()} ${line}`);
  if (state.botLogs.length > 40) state.botLogs.pop();
  saveState();
}

function toggleBot() {
  state.botRunning = !state.botRunning;
  addBotLog(state.botRunning ? '[System] Auto-Trading Bot STARTED.' : '[System] Auto-Trading Bot STOPPED.');
  saveState();
  renderBot();
  showToast(state.botRunning ? 'AI Bot Started!' : 'AI Bot Stopped.');
}

function saveBotSettings() {
  state.botConfig = {
    strategy: document.getElementById('bot-strategy').value,
    amount: Math.max(10, Number(document.getElementById('bot-amount').value || 250)),
    tp: Math.max(0.2, Number(document.getElementById('bot-tp').value || 0.8)),
    sl: Math.max(0.2, Number(document.getElementById('bot-sl').value || 0.6))
  };
  saveState();
}

function quickDeposit(amt) {
  document.getElementById('vdep-amount').value = amt;
}

function handleVirtualDeposit(e) {
  e.preventDefault();
  const amt = Number(document.getElementById('vdep-amount').value);
  if (!Number.isFinite(amt) || amt < 10) return;
  state.usdt = Number((state.usdt + amt).toFixed(2));
  state.totalDeposited = Number((state.totalDeposited + amt).toFixed(2));
  state.walletHistory.unshift({
    id: 'd' + Date.now(),
    type: 'VIRTUAL_DEPOSIT',
    amount: amt,
    note: 'Simulated Virtual USDT top-up',
    time: new Date().toLocaleTimeString()
  });
  e.target.reset();
  saveState();
  renderAll();
  showToast(`+${fmtUsd(amt)} Virtual USDT added!`);
}

function handleVirtualWithdraw(e) {
  e.preventDefault();
  const amt = Number(document.getElementById('vwd-amount').value);
  if (!Number.isFinite(amt) || amt < 10) return;
  if (state.usdt < amt) return showToast('Insufficient Virtual USDT balance.', 'error');
  state.usdt = Number((state.usdt - amt).toFixed(2));
  state.walletHistory.unshift({
    id: 'w' + Date.now(),
    type: 'VIRTUAL_WITHDRAW',
    amount: amt,
    note: 'Simulated Virtual USDT withdrawal',
    time: new Date().toLocaleTimeString()
  });
  e.target.reset();
  saveState();
  renderAll();
  showToast(`Simulated withdrawal of ${fmtUsd(amt)} completed.`);
}

function resetDemoAccount() {
  const keepLang = state.lang;
  state = defaultState();
  state.lang = keepLang;
  saveState();
  renderAll();
  showToast('Virtual account reset to $1,000.00 vUSDT.');
}

// ==================== RENDERERS ====================

function renderTerminal() {
  const m = markets[activeCoin];
  const chg = ((m.price - m.open) / m.open) * 100;
  const rsi = calcRSI(m.history);

  document.getElementById('term-ohlc').textContent = `${activeCoin}/vUSDT · SIMULATED`;
  document.getElementById('term-price').textContent = fmtUsd(m.price);

  const chgEl = document.getElementById('term-change');
  chgEl.textContent = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
  chgEl.className = `text-xl sm:text-2xl font-extrabold mt-1 ${chg >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;

  document.getElementById('term-high').textContent = fmtUsd(m.high);
  document.getElementById('term-low').textContent = fmtUsd(m.low);
  document.getElementById('term-vol').textContent = m.vol.toLocaleString();
  document.getElementById('term-rsi').textContent = `RSI ${rsi}`;

  // Draw clean SVG line chart
  const svg = document.getElementById('price-chart-svg');
  const pts = m.history;
  const min = Math.min(...pts) * 0.9995;
  const max = Math.max(...pts) * 1.0005;
  const span = max - min || 1;
  const coords = pts.map((p, i) => {
    const x = (i / (pts.length - 1)) * 580 + 10;
    const y = 165 - ((p - min) / span) * 145;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const stroke = chg >= 0 ? '#10b981' : '#f43f5e';
  const last = coords[coords.length - 1].split(',');
  svg.innerHTML = `
    <polyline fill="none" stroke="${stroke}" stroke-width="2.5" points="${coords.join(' ')}" />
    <circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="${stroke}" />
  `;
}

function renderBot() {
  const pill = document.getElementById('bot-status-pill');
  const btn = document.getElementById('bot-toggle-btn');
  if (state.botRunning) {
    pill.textContent = 'Bot: RUNNING';
    pill.className = 'text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400';
    btn.textContent = 'STOP BOT';
    btn.className = 'px-5 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-xs shrink-0';
  } else {
    pill.textContent = 'Bot: OFF';
    pill.className = 'text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-800 text-slate-400';
    btn.textContent = 'START BOT';
    btn.className = 'px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs shrink-0';
  }

  document.getElementById('bot-strategy').value = state.botConfig.strategy;
  document.getElementById('bot-amount').value = state.botConfig.amount;
  document.getElementById('bot-tp').value = state.botConfig.tp;
  document.getElementById('bot-sl').value = state.botConfig.sl;

  document.getElementById('bot-logs').innerHTML = state.botLogs
    .map((l) => `<p class="py-1 border-b border-slate-800/70">${l}</p>`)
    .join('');
}

function renderPnl() {
  let lockedMargin = 0;
  let floatingPnl = 0;
  state.openPositions.forEach((p) => {
    lockedMargin += p.amount;
    floatingPnl += getPosPnl(p).pnl;
  });

  const equity = state.usdt + lockedMargin + floatingPnl;
  const wins = state.closedTrades.filter((t) => t.pnl > 0).length;
  const winRate = state.closedTrades.length ? Math.round((wins / state.closedTrades.length) * 100) : 0;

  document.getElementById('pnl-equity').textContent = fmtUsd(equity);
  const rEl = document.getElementById('pnl-realized');
  rEl.textContent = fmtPnl(state.realizedPnl);
  rEl.className = `text-lg font-extrabold mt-1 ${state.realizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;

  const uEl = document.getElementById('pnl-unrealized');
  uEl.textContent = fmtPnl(floatingPnl);
  uEl.className = `text-lg font-extrabold mt-1 ${floatingPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;
  document.getElementById('pnl-winrate').textContent = `${winRate}%`;

  const openEl = document.getElementById('open-positions-list');
  openEl.innerHTML = state.openPositions.length
    ? state.openPositions
        .map((p) => {
          const { cur, pnl } = getPosPnl(p);
          return `
          <div class="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs">
            <div>
              <p class="font-bold text-white">${p.side} ${p.coin} ($${p.amount}) ${p.isBot ? '<span class="text-cyan-400">[BOT]</span>' : ''}</p>
              <p class="text-slate-400">Entry: ${fmtUsd(p.entryPrice)} → Now: ${fmtUsd(cur)}</p>
            </div>
            <div class="flex items-center gap-2">
              <span class="font-bold ${pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtPnl(pnl)}</span>
              <button onclick="closePosition('${p.id}')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold">Close</button>
            </div>
          </div>`;
        })
        .join('')
    : '<p class="text-xs text-slate-400">No open positions.</p>';

  const closedEl = document.getElementById('closed-trades-list');
  closedEl.innerHTML = state.closedTrades.length
    ? state.closedTrades
        .map(
          (t) => `
          <div class="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs">
            <div>
              <p class="font-bold text-white">${t.side} ${t.coin} ($${t.amount}) · <span class="text-slate-400">${t.reason}</span></p>
              <p class="text-slate-400">${fmtUsd(t.entryPrice)} → ${fmtUsd(t.exitPrice)} · ${t.closedAt}</p>
            </div>
            <span class="font-bold ${t.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtPnl(t.pnl)}</span>
          </div>`
        )
        .join('')
    : '<p class="text-xs text-slate-400">No closed trades yet.</p>';
}

function renderWallet() {
  document.getElementById('wal-usdt').textContent = fmtUsd(state.usdt);
  document.getElementById('wal-deposited').textContent = fmtUsd(state.totalDeposited);
  const pEl = document.getElementById('wal-pnl');
  pEl.textContent = fmtPnl(state.realizedPnl);
  pEl.className = `text-2xl font-extrabold mt-1 ${state.realizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;

  document.getElementById('wallet-history-list').innerHTML = state.walletHistory
    .map(
      (h) => `
      <div class="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
        <div>
          <p class="font-semibold text-white">${h.note}</p>
          <p class="text-slate-500">${h.type} · ${h.time}</p>
        </div>
        <span class="font-bold ${h.type === 'VIRTUAL_WITHDRAW' ? 'text-rose-400' : 'text-emerald-400'}">
          ${h.type === 'VIRTUAL_WITHDRAW' ? '-' : '+'}${fmtUsd(h.amount)}
        </span>
      </div>`
    )
    .join('');
}

function renderAll() {
  document.getElementById('header-usdt-text').textContent = fmtUsd(state.usdt);
  renderTerminal();
  renderBot();
  renderPnl();
  renderWallet();
}

setLang(state.lang || 'en');
renderAll();

setInterval(() => {
  tickCounter++;
  stepMarket();
  checkAutoTpSl();
  if (tickCounter % 2 === 0) runBotTick();
  renderAll();
}, 2000);
