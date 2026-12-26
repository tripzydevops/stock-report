import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'help-media');

const STRATEGIES = [
  {
    id: 'strategy-momentum-breakout',
    badge: 'STRATEGY #01 · TREND & BREAKOUT',
    title: 'Momentum Breakout',
    subtitle: '20-Day High + Volume Surge + EMA200 Regime Filter',
    accent: '#3b82f6',
    rr: '2.1x Target Example',
    winRate: 'EMA200 Trend Filter',
    chapters: [
      { t: 0, heading: '1. Setup Context', text: 'Price consolidates above the rising EMA200 in a confirmed uptrend.' },
      { t: 10, heading: '2. Resistance Test', text: '20-day high resistance forms a clear ceiling as volatility tightens.' },
      { t: 22, heading: '3. Breakout + Volume', text: 'A strong green candle closes above the 20-day high on 1.8x+ average volume.' },
      { t: 34, heading: '4. Entry, Stop & Target', text: 'Entry at breakout close · Stop below recent swing low · Target at 2.1x risk.' },
      { t: 45, heading: '5. Trade Management', text: 'Trail stop with ATR or exit if price closes back inside the range.' },
    ],
    // Deterministic realistic OHLCV series: [open, high, low, close, vol]
    bars: [
      [100, 102, 99, 101.2, 42], [101.2, 103, 100.5, 102.4, 45], [102.4, 103.5, 101.0, 101.8, 38],
      [101.8, 104, 101.5, 103.5, 48], [103.5, 105.2, 102.8, 104.8, 50], [104.8, 105.5, 103.2, 103.9, 36],
      [103.9, 105.8, 103.5, 105.4, 44], [105.4, 106.2, 104.1, 104.9, 39], [104.9, 106.4, 104.5, 106.0, 46],
      [106.0, 106.5, 104.8, 105.2, 34], [105.2, 106.3, 104.7, 105.8, 35], [105.8, 106.5, 105.0, 105.6, 32],
      [105.6, 106.4, 105.1, 106.1, 37], [106.1, 106.6, 105.4, 106.2, 40],
      // Breakout candle (index 14)
      [106.3, 109.8, 106.0, 109.4, 96],
      // Follow-through
      [109.4, 111.5, 108.8, 110.9, 78], [110.9, 112.4, 109.9, 111.8, 65], [111.8, 113.8, 111.0, 113.2, 72],
      [113.2, 114.9, 112.4, 114.5, 68], [114.5, 116.4, 113.8, 115.9, 82],
    ],
    breakoutIdx: 14,
    entry: 109.4,
    stop: 105.0,
    target: 116.0,
    resistance: 106.6,
    showBB: false,
  },
  {
    id: 'strategy-trend-pullback',
    badge: 'STRATEGY #02 · SWING CONTINUATION',
    title: 'Trend Pullback',
    subtitle: 'Controlled Dip to Rising EMA20 / EMA50 Support',
    accent: '#10b981',
    rr: '2.3x Target Example',
    winRate: 'EMA20/50 Support',
    chapters: [
      { t: 0, heading: '1. Established Uptrend', text: 'Price prints higher highs and higher lows above EMA20 and EMA50.' },
      { t: 10, heading: '2. Healthy Pullback', text: 'Short-term profit-taking pulls price back to the rising EMA20 on lighter volume.' },
      { t: 22, heading: '3. Support Confirmation', text: 'A bullish reversal candle rejects the EMA20 zone, proving buyers stepped in.' },
      { t: 34, heading: '4. Entry, Stop & Target', text: 'Entry on reversal close · Tight stop below pullback low · Target at prior high + extension.' },
      { t: 45, heading: '5. Why It Works', text: 'Better entry price than chasing breakouts, giving tighter stops and higher R:R.' },
    ],
    bars: [
      [92, 94.5, 91.5, 94.0, 52], [94.0, 96.2, 93.6, 95.8, 58], [95.8, 98.0, 95.2, 97.5, 62],
      [97.5, 100.2, 97.0, 99.6, 68], [99.6, 102.4, 99.1, 101.8, 72], [101.8, 104.0, 101.2, 103.5, 76],
      [103.5, 105.2, 102.9, 104.6, 64],
      // Pullback on lower volume
      [104.6, 104.8, 102.4, 102.8, 42], [102.8, 103.2, 100.9, 101.3, 38], [101.3, 101.8, 99.6, 100.1, 35],
      [100.1, 100.6, 98.8, 99.4, 33],
      // Reversal bounce at EMA20 (index 11)
      [99.4, 102.6, 99.0, 102.2, 74],
      // Continuation
      [102.2, 104.4, 101.8, 104.0, 68], [104.0, 106.2, 103.5, 105.8, 72], [105.8, 107.8, 105.2, 107.1, 70],
      [107.1, 109.2, 106.5, 108.6, 79], [108.6, 110.4, 108.0, 109.8, 84],
    ],
    breakoutIdx: 11,
    entry: 102.2,
    stop: 98.6,
    target: 110.2,
    resistance: null,
    showBB: false,
  },
  {
    id: 'strategy-volatility-squeeze',
    badge: 'STRATEGY #03 · VOLATILITY EXPANSION',
    title: 'Volatility Squeeze',
    subtitle: 'Bollinger Band Compression -> Directional Expansion',
    accent: '#a855f7',
    rr: '2.0x Target Example',
    winRate: 'Bollinger Expansion',
    chapters: [
      { t: 0, heading: '1. Volatility Contraction', text: 'Bollinger Bands pinch tightly as daily ranges shrink to multi-week lows.' },
      { t: 10, heading: '2. Coiled Energy', text: 'Low volatility always precedes high volatility — institutional accumulation builds.' },
      { t: 22, heading: '3. Upper Band Breakout', text: 'Price closes cleanly above the upper Bollinger Band with expanding volume.' },
      { t: 34, heading: '4. Entry, Stop & Target', text: 'Entry on band expansion close · Stop at mid-band · Target at 2.0x volatility range.' },
      { t: 45, heading: '5. Key Filter', text: 'Only take long squeezes when the broader trend (EMA200) is supportive.' },
    ],
    bars: [
      [100, 103.5, 97.5, 101.0, 60], [101.0, 103.0, 98.5, 100.2, 52], [100.2, 102.2, 99.0, 100.8, 44],
      [100.8, 101.9, 99.6, 100.4, 36], [100.4, 101.5, 99.8, 100.9, 32], [100.9, 101.6, 100.1, 100.6, 28],
      [100.6, 101.3, 100.2, 100.9, 25], [100.9, 101.4, 100.4, 100.8, 24], [100.8, 101.3, 100.5, 101.0, 22],
      [101.0, 101.5, 100.6, 101.2, 26], [101.2, 101.6, 100.8, 101.3, 27],
      // Expansion breakout (index 11)
      [101.4, 105.2, 101.2, 104.8, 92],
      [104.8, 107.4, 104.2, 106.9, 86], [106.9, 109.1, 106.1, 108.5, 80], [108.5, 110.8, 107.9, 110.2, 78],
      [110.2, 112.4, 109.5, 111.8, 84],
    ],
    breakoutIdx: 11,
    entry: 104.8,
    stop: 101.0,
    target: 112.0,
    resistance: null,
    showBB: true,
  },
  {
    id: 'strategy-rsi2-mean-reversion',
    badge: 'STRATEGY #04 · MEAN REVERSION',
    title: 'Connors RSI-2 Snapback',
    subtitle: 'Short-Term Oversold Flush Inside a Long-Term Uptrend',
    accent: '#f59e0b',
    rr: '1.8x Target Example',
    winRate: 'RSI-2 < 10 Filter',
    chapters: [
      { t: 0, heading: '1. Long-Term Uptrend Filter', text: 'Stock must remain strictly above its EMA200 — never catch falling knives.' },
      { t: 10, heading: '2. Panic Selloff (RSI-2 < 10)', text: '3–4 consecutive red days push 2-period RSI into extreme oversold territory.' },
      { t: 22, heading: '3. Capitulation Reversal', text: 'Selling exhausts itself and price snaps back above the short-term low.' },
      { t: 34, heading: '4. Entry, Stop & Target', text: 'Entry at oversold reversal · Hard stop below flush low · Fast exit back at EMA5/EMA10.' },
      { t: 45, heading: '5. Discipline Rule', text: 'Mean reversion is a quick 2–5 day bounce — take profits into strength.' },
    ],
    bars: [
      [104, 105.5, 103.5, 105.0, 46], [105.0, 106.8, 104.6, 106.4, 50], [106.4, 107.5, 105.8, 107.0, 48],
      [107.0, 108.2, 106.4, 107.8, 52], [107.8, 108.5, 106.8, 107.2, 45],
      // Sharp 4-day oversold flush
      [107.2, 107.4, 104.6, 104.9, 64], [104.9, 105.2, 102.1, 102.4, 72],
      [102.4, 102.8, 99.4, 99.8, 85], [99.8, 100.3, 97.6, 98.2, 94],
      // Snapback entry (index 9)
      [98.2, 101.6, 97.9, 101.2, 88],
      // Quick bounce to mean
      [101.2, 103.8, 100.8, 103.4, 76], [103.4, 105.6, 102.9, 105.2, 70],
      [105.2, 106.9, 104.6, 106.4, 65], [106.4, 107.4, 105.8, 107.0, 58],
    ],
    breakoutIdx: 9,
    entry: 101.2,
    stop: 97.4,
    target: 106.8,
    resistance: null,
    showBB: false,
  },
  {
    id: 'guide-position-sizing',
    badge: 'RISK MANAGEMENT · MODULE #05',
    title: 'Position Sizing & Risk Calculator',
    subtitle: 'Exact Share Count From Capital, Risk % & Stop-Loss Distance',
    accent: '#06b6d4',
    rr: '1.5% Risk Example',
    winRate: 'Fixed Risk Sizing',
    chapters: [
      { t: 0, heading: '1. Why Sizing Matters', text: 'Even a 60% win-rate strategy fails if one oversized loss wipes out 5 winners.' },
      { t: 10, heading: '2. Set Capital & Risk %', text: 'Enter your portfolio capital (e.g. ₺100,000) and fixed risk per trade (1.5% = ₺1,500).' },
      { t: 22, heading: '3. Stop-Loss Distance', text: 'VektorFin measures exact per-share risk: Entry (₺100) minus Stop-Loss (₺95) = ₺5/share.' },
      { t: 34, heading: '4. Exact Share Count', text: '₺1,500 risk budget ÷ ₺5/share = 300 shares max. Hit stop = exactly -1.5% account impact.' },
      { t: 45, heading: '5. Consistent Compounding', text: 'Equal dollar risk on every setup lets your positive expectancy compound smoothly.' },
    ],
    bars: [
      [96, 97.5, 95.2, 97.0, 40], [97.0, 98.2, 96.4, 97.8, 44], [97.8, 99.0, 97.1, 98.5, 42],
      [98.5, 99.4, 97.9, 98.9, 46], [98.9, 99.8, 98.2, 99.5, 48],
      [99.5, 101.2, 99.0, 100.0, 72],
      [100.0, 102.5, 99.6, 102.1, 68], [102.1, 104.2, 101.5, 103.8, 70],
      [103.8, 106.4, 103.2, 105.9, 76], [105.9, 108.5, 105.1, 108.0, 80],
      [108.0, 110.8, 107.4, 110.2, 85],
    ],
    breakoutIdx: 5,
    entry: 100.0,
    stop: 95.0,
    target: 110.0,
    resistance: null,
    showBB: false,
  },
  {
    id: 'guide-market-regime',
    badge: 'CAPITAL PROTECTION · MODULE #06',
    title: 'Market Regime & Safe Mode',
    subtitle: 'Reading Correction Banners, EMA200 Regime & Turmoil Guard',
    accent: '#ef4444',
    rr: 'Drawdown Control',
    winRate: 'Regime-Aware Gating',
    chapters: [
      { t: 0, heading: '1. Index Regime Check', text: 'VektorFin tracks SPY and XU100 relative to their 200-day EMA and drawdown from peak.' },
      { t: 10, heading: '2. Correction Banner', text: 'When indices fall into correction mode, the top banner warns you before taking new risk.' },
      { t: 22, heading: '3. Safe Mode (Güvenli Mod)', text: 'Toggle Safe Mode to automatically hide fragile mean-reversion setups during turmoil.' },
      { t: 34, heading: '4. Cash & Defensive Rotation', text: 'In bear regimes, smaller position sizes and money-market cash preserve capital.' },
      { t: 45, heading: '5. Re-Entry Signal', text: 'When breadth recovers and index reclaims EMA200, full breakout sizing resumes.' },
    ],
    bars: [
      [112, 113.2, 110.8, 111.5, 50], [111.5, 112.0, 108.9, 109.2, 62], [109.2, 109.8, 106.4, 106.8, 74],
      [106.8, 107.4, 104.0, 104.5, 82], [104.5, 105.2, 102.2, 102.8, 88], [102.8, 103.5, 100.5, 101.0, 92],
      [101.0, 102.4, 99.8, 101.8, 70], [101.8, 103.8, 101.2, 103.4, 65],
      [103.4, 105.8, 103.0, 105.5, 72], [105.5, 108.2, 105.0, 107.8, 78],
      [107.8, 110.6, 107.2, 110.2, 84],
    ],
    breakoutIdx: 8,
    entry: 105.5,
    stop: 100.2,
    target: 112.5,
    resistance: 104.5,
    showBB: false,
  },
  {
    id: 'guide-intraday-orb',
    badge: 'INTRADAY RADAR · MODULE #07',
    title: '15m ORB & Intraday Surge Radar',
    subtitle: 'Opening Range Breakouts & ±4.5% Live Move Alerts',
    accent: '#8b5cf6',
    rr: '30m Live Sync',
    winRate: 'First Observed HH:MM',
    chapters: [
      { t: 0, heading: '1. First 15-Min Range', text: '15m ORB marks the high and low of the opening 15 minutes after the bell.' },
      { t: 10, heading: '2. Range Breakout', text: 'A clean push above the opening high signals strong institutional order flow.' },
      { t: 22, heading: '3. ±4.5% Intraday Radar', text: 'Every 30 minutes during BIST hours, VektorFin scans holdings & 50 core stocks for ±4.5% moves.' },
      { t: 34, heading: '4. First Observed Time', text: '7-day rolling snapshots record the exact 30-min slot ("İlk gözlem HH:MM") a surge began.' },
      { t: 45, heading: '5. Separate From EOD', text: 'Intraday alerts live in Daily Briefing so they never pollute EOD strategy statistics.' },
    ],
    bars: [
      [100, 101.4, 99.6, 101.0, 68], [101.0, 101.6, 100.4, 101.2, 54], [101.2, 101.7, 100.8, 101.5, 48],
      [101.5, 103.8, 101.4, 103.5, 86], [103.5, 105.2, 103.1, 104.9, 92],
      [104.9, 106.4, 104.5, 105.8, 78], [105.8, 107.2, 105.2, 106.9, 74],
      [106.9, 108.5, 106.4, 108.1, 82], [108.1, 109.2, 107.5, 108.8, 76],
    ],
    breakoutIdx: 3,
    entry: 103.5,
    stop: 100.4,
    target: 108.8,
    resistance: 101.7,
    showBB: false,
  },
  {
    id: 'guide-valuation-bands',
    badge: 'FUNDAMENTALS · MODULE #08',
    title: 'Valuation Bands & Multi-Year Financials',
    subtitle: '5-Year Split-Adjusted P/E, FCF 5/5 & BIST TMS-29/UFRS',
    accent: '#14b8a6',
    rr: '5Y Historical Context',
    winRate: 'Exact Filing Dates',
    chapters: [
      { t: 0, heading: '1. Stock Deep-Dive Page', text: 'Tap any ticker to open its dedicated Valuation Bands, Yield Bands, and Multi-Year Financials.' },
      { t: 10, heading: '2. 5-Year P/E Channel', text: 'Compare current P/E against the stock’s own 5-year median — split-adjusted for US equities.' },
      { t: 22, heading: '3. Cash Flow Quality', text: 'Check Positive FCF 5/5 and debt coverage to separate real compounders from value traps.' },
      { t: 34, heading: '4. BIST TMS-29 & UFRS', text: 'Over 430 BIST companies synced with strict inflation-accounting (XI_29) vs. bank (UFRS) guards.' },
      { t: 45, heading: '5. Combine Tech + Fund', text: 'Best edge: a clean technical breakout backed by healthy fundamentals and liquid volume.' },
    ],
    bars: [
      [98, 100.2, 97.4, 99.5, 42], [99.5, 101.5, 98.8, 101.0, 46], [101.0, 102.8, 100.2, 102.2, 48],
      [102.2, 104.0, 101.6, 103.5, 52], [103.5, 105.4, 102.8, 104.9, 55],
      [104.9, 107.2, 104.4, 106.8, 64], [106.8, 109.0, 106.2, 108.5, 68],
      [108.5, 111.2, 107.9, 110.6, 72], [110.6, 113.0, 109.8, 112.4, 75],
      [112.4, 114.8, 111.6, 114.2, 78],
    ],
    breakoutIdx: 5,
    entry: 106.8,
    stop: 102.0,
    target: 114.5,
    resistance: null,
    showBB: true,
  },
];

function buildStudioHtml(strategy) {
  const payload = JSON.stringify(strategy);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: radial-gradient(circle at 18% 12%, #13203b 0%, #070b14 60%, #050811 100%);
    color: #f8fafc;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    display: flex; flex-direction: column; padding: 44px 56px;
  }
  .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; }
  .badge {
    display: inline-block; font-size: 16px; font-weight: 800; letter-spacing: 0.12em;
    padding: 6px 14px; border-radius: 999px; margin-bottom: 10px;
    background: rgba(59,130,246,0.16); color: ${strategy.accent}; border: 1px solid ${strategy.accent}55;
  }
  h1 { font-size: 46px; font-weight: 900; letter-spacing: -0.02em; }
  .subtitle { font-size: 20px; color: #94a3b8; margin-top: 4px; }
  .brand { text-align: right; }
  .brand-name { font-size: 26px; font-weight: 900; letter-spacing: -0.02em; color: #f8fafc; }
  .brand-sub { font-size: 14px; color: #64748b; letter-spacing: 0.08em; text-transform: uppercase; }
  .pills { display: flex; gap: 12px; margin-top: 12px; justify-content: flex-end; }
  .pill {
    font-size: 15px; font-weight: 700; padding: 6px 14px; border-radius: 10px;
    background: rgba(15,23,42,0.9); border: 1px solid #1e293b; color: #cbd5e1;
  }
  .stage {
    flex: 1; display: grid; grid-template-columns: 1fr 420px; gap: 28px; min-height: 0;
  }
  .chart-card {
    background: rgba(10, 15, 28, 0.92); border: 1px solid #1e293b; border-radius: 24px;
    padding: 24px; display: flex; flex-direction: column; position: relative;
  }
  canvas { width: 100%; height: 100%; display: block; }
  .sidebar { display: flex; flex-direction: column; gap: 14px; }
  .chapter {
    padding: 18px 20px; border-radius: 18px;
    background: rgba(15, 23, 42, 0.55); border: 1px solid #1e293b;
    transition: all 0.4s ease; opacity: 0.45;
  }
  .chapter.active {
    opacity: 1; background: rgba(15, 23, 42, 0.96);
    border-color: ${strategy.accent}; box-shadow: 0 0 28px ${strategy.accent}25;
    transform: translateX(-4px);
  }
  .chapter h3 { font-size: 19px; font-weight: 800; margin-bottom: 6px; color: #f8fafc; }
  .chapter.active h3 { color: ${strategy.accent}; }
  .chapter p { font-size: 15px; line-height: 1.45; color: #cbd5e1; }
  .progress-bar {
    height: 6px; background: #1e293b; border-radius: 999px; margin-top: 22px; overflow: hidden;
  }
  .progress-fill { height: 100%; width: 0%; background: ${strategy.accent}; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="badge">${strategy.badge}</div>
      <h1>${strategy.title}</h1>
      <div class="subtitle">${strategy.subtitle}</div>
    </div>
    <div class="brand">
      <div class="brand-name">VektorFin Academy</div>
      <div class="brand-sub">Illustrative Example · Educational Only</div>
      <div class="pills">
        <div class="pill" style="border-color:rgba(245,158,11,0.45);color:#fbbf24;">Illustrative Chart</div>
        <div class="pill">${strategy.rr}</div>
        <div class="pill">${strategy.winRate}</div>
      </div>
    </div>
  </div>

  <div class="stage">
    <div class="chart-card">
      <canvas id="chart" width="1320" height="760"></canvas>
    </div>
    <div class="sidebar" id="chapters"></div>
  </div>

  <div class="progress-bar"><div class="progress-fill" id="progress"></div></div>

<script>
  const S = ${payload};
  const TOTAL_SEC = 52;
  const chaptersEl = document.getElementById('chapters');
  S.chapters.forEach((c, idx) => {
    const div = document.createElement('div');
    div.className = 'chapter';
    div.id = 'chap-' + idx;
    div.innerHTML = '<h3>' + c.heading + '</h3><p>' + c.text + '</p>';
    chaptersEl.appendChild(div);
  });

  const canvas = document.getElementById('chart');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;

  const prices = S.bars.flatMap(b => [b[1], b[2]]).concat([S.entry, S.stop, S.target]);
  const minP = Math.min(...prices) - 2.5;
  const maxP = Math.max(...prices) + 2.5;
  const padL = 72, padR = 130, padT = 36, padB = 140;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * chartH;
  const xOf = (i) => padL + ((i + 0.5) / S.bars.length) * chartW;

  // Compute simple EMA20 proxy
  const ema = [];
  let prevEma = S.bars[0][3] - 1.5;
  for (let i = 0; i < S.bars.length; i++) {
    prevEma = prevEma * 0.8 + S.bars[i][3] * 0.2;
    ema.push(prevEma);
  }

  function draw(elapsedSec) {
    ctx.clearRect(0, 0, W, H);

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '600 14px monospace';
    ctx.fillStyle = '#64748b';
    for (let g = 0; g <= 5; g++) {
      const p = minP + ((maxP - minP) * g) / 5;
      const y = yOf(p);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(p.toFixed(1), 14, y + 5);
    }

    // How many candles visible based on elapsedSec
    const visibleCount = Math.min(
      S.bars.length,
      Math.max(2, Math.floor((elapsedSec / 40) * S.bars.length) + 2)
    );

    // Optional Bollinger Bands
    if (S.showBB) {
      ctx.beginPath();
      for (let i = 0; i < visibleCount; i++) {
        const spread = i < S.breakoutIdx ? Math.max(0.7, 3.2 - i * 0.24) : 2.8 + (i - S.breakoutIdx) * 0.45;
        const x = xOf(i), y = yOf(ema[i] + spread);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < visibleCount; i++) {
        const spread = i < S.breakoutIdx ? Math.max(0.7, 3.2 - i * 0.24) : 2.8 + (i - S.breakoutIdx) * 0.45;
        const x = xOf(i), y = yOf(ema[i] - spread);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
      ctx.stroke();
    }

    // EMA20 line
    ctx.beginPath();
    for (let i = 0; i < visibleCount; i++) {
      const x = xOf(i), y = yOf(ema[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Resistance line if present
    if (S.resistance && elapsedSec >= 8) {
      const yR = yOf(S.resistance);
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(padL, yR); ctx.lineTo(W - padR, yR); ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 14px sans-serif';
      ctx.fillText('20D HIGH', W - padR + 10, yR + 5);
      ctx.restore();
    }

    // Risk / Reward shaded zones once breakout candle appears
    if (visibleCount > S.breakoutIdx) {
      const xStart = xOf(S.breakoutIdx) - 18;
      const yEntry = yOf(S.entry), yStop = yOf(S.stop), yTarget = yOf(S.target);

      ctx.fillStyle = 'rgba(16, 185, 129, 0.10)';
      ctx.fillRect(xStart, yTarget, W - padR - xStart, yEntry - yTarget);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.10)';
      ctx.fillRect(xStart, yEntry, W - padR - xStart, yStop - yEntry);

      const drawLevel = (val, label, color) => {
        const y = yOf(val);
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = color; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(xStart, y); ctx.lineTo(W - padR, y); ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(W - padR + 8, y - 13, 114, 26);
        ctx.fillStyle = '#050811';
        ctx.font = '800 13px monospace';
        ctx.fillText(label + ' ' + val.toFixed(1), W - padR + 14, y + 4);
        ctx.restore();
      };
      drawLevel(S.target, 'TGT', '#10b981');
      drawLevel(S.entry, 'ENT', '#3b82f6');
      drawLevel(S.stop, 'STP', '#f43f5e');
    }

    // Candlesticks + Volume bars
    const barW = Math.min(34, (chartW / S.bars.length) * 0.56);
    for (let i = 0; i < visibleCount; i++) {
      const [o, h, l, c, v] = S.bars[i];
      const x = xOf(i);
      const isUp = c >= o;
      const color = isUp ? '#10b981' : '#f43f5e';

      // Volume bar at bottom
      const volH = (v / 100) * 95;
      ctx.fillStyle = i === S.breakoutIdx ? 'rgba(59, 130, 246, 0.75)' : (isUp ? 'rgba(16,185,129,0.28)' : 'rgba(244,63,94,0.28)');
      ctx.fillRect(x - barW / 2, H - 30 - volH, barW, volH);

      // Wick
      ctx.strokeStyle = color; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x, yOf(h)); ctx.lineTo(x, yOf(l)); ctx.stroke();

      // Body
      const yTop = yOf(Math.max(o, c));
      const yBot = yOf(Math.min(o, c));
      ctx.fillStyle = color;
      ctx.fillRect(x - barW / 2, yTop, barW, Math.max(4, yBot - yTop));

      // Highlight breakout/entry candle
      if (i === S.breakoutIdx) {
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2.5;
        ctx.strokeRect(x - barW / 2 - 4, yOf(h) - 6, barW + 8, yOf(l) - yOf(h) + 12);
      }
    }

    // Active chapter highlight
    let activeIdx = 0;
    S.chapters.forEach((c, idx) => {
      if (elapsedSec >= c.t) activeIdx = idx;
    });
    S.chapters.forEach((_, idx) => {
      document.getElementById('chap-' + idx).className = idx === activeIdx ? 'chapter active' : 'chapter';
    });

    // Progress bar
    document.getElementById('progress').style.width = Math.min(100, (elapsedSec / TOTAL_SEC) * 100) + '%';
  }

  const start = performance.now();
  function tick(now) {
    const elapsed = (now - start) / 1000;
    draw(elapsed);
    if (elapsed < TOTAL_SEC + 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
</script>
</body>
</html>`;
}

async function recordStrategy(strategy) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tempVideoDir = path.join(OUT_DIR, `_tmp_${strategy.id}`);
  fs.mkdirSync(tempVideoDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: { dir: tempVideoDir, size: { width: 1920, height: 1080 } },
  });

  const page = await context.newPage();
  try {
    console.log(`[${strategy.id}] Recording 1080p strategy explainer (52s)...`);
    await page.setContent(buildStudioHtml(strategy), { waitUntil: 'load' });
    // Wait until ~38s when all levels + breakout candle are visible to capture crisp poster
    await page.waitForTimeout(38000);
    const posterPath = path.join(OUT_DIR, `${strategy.id}.png`);
    await page.screenshot({ path: posterPath, fullPage: false });
    console.log(`[${strategy.id}] Saved 1080p poster: ${posterPath}`);

    // Finish remaining 14s so full 52s walkthrough completes smoothly
    await page.waitForTimeout(14500);
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();

    if (video) {
      const rawPath = await video.path();
      const targetVideoPath = path.join(OUT_DIR, `${strategy.id}.webm`);
      if (fs.existsSync(targetVideoPath)) fs.unlinkSync(targetVideoPath);
      fs.renameSync(rawPath, targetVideoPath);
      console.log(`[${strategy.id}] Saved 1080p video: ${targetVideoPath}`);
    }
    fs.rmSync(tempVideoDir, { recursive: true, force: true });
  }
}

async function main() {
  const only = process.argv[2];
  for (const s of STRATEGIES) {
    if (only && s.id !== only) continue;
    await recordStrategy(s);
  }
}

main().catch((err) => {
  console.error('Strategy video recording failed:', err);
  process.exit(1);
});
