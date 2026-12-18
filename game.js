(() => {
'use strict';
const W = 480, H = 800;
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
let scale = 1, ox = 0, oy = 0, dpr = 1;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.floor(innerWidth * dpr);
  cv.height = Math.floor(innerHeight * dpr);
  scale = Math.min(cv.width / W, cv.height / H);
  ox = (cv.width - W * scale) / 2;
  oy = (cv.height - H * scale) / 2;
}
addEventListener('resize', resize);
resize();

/* ---------- helpers ---------- */
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function store(k, v) { try { const d = sdkReady && SDK().data; if (v === undefined) return (d && d.getItem(k)) || localStorage.getItem(k); try { d && d.setItem(k, v); } catch (e) {} localStorage.setItem(k, v); } catch (e) {} return null; }

/* ---------- CrazyGames SDK (safe if missing / adblock) ---------- */
let sdkReady = false, adBusy = false, sdkMute = false, master = null, canRevive = true, reviveFail = false, touch = false;
const SDK = () => window.CrazyGames && window.CrazyGames.SDK;
function cg(fn) { try { if (sdkReady && SDK().game) fn(SDK().game); } catch (e) {} }
function applyVol() { if (master) master.gain.value = (muted || sdkMute || adBusy) ? 0 : 1; }
try {
  if (SDK()) SDK().init().then(() => {
    sdkReady = true;
    cg(g => { g.loadingStart(); g.loadingStop(); });
    try { const b = parseInt(SDK().data.getItem('jjp_best') || '0', 10); if (b > best) best = b; } catch (e) {}
    try { loadSave(); } catch (e) {}
    try { sdkMute = !!SDK().game.settings.muteAudio; SDK().game.addSettingsChangeListener(st => { sdkMute = !!st.muteAudio; applyVol(); }); applyVol(); } catch (e) {}
  }).catch(() => {});
} catch (e) {}
function adCall(type, ok, fail) {
  if (!sdkReady || adBusy) { fail && fail(); return; }
  try {
    SDK().ad.requestAd(type, {
      adStarted: () => { adBusy = true; applyVol(); },
      adFinished: () => { adBusy = false; applyVol(); ok && ok(); },
      adError: () => { adBusy = false; applyVol(); fail && fail(); }
    });
  } catch (e) { adBusy = false; applyVol(); fail && fail(); }
}
document.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- audio ---------- */
let actx = null;
let muted = store('jjp_muted') === '1';
function initAudio() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.connect(actx.destination); applyVol(); } catch (e) {}
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(f1, f2, dur, type, vol) {
  if (!actx || muted) return;
  const t = actx.currentTime;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(f1, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master || actx.destination);
  o.start(t); o.stop(t + dur);
}
const sfx = {
  jump: () => tone(300, 620, 0.12, 'square', 0.06),
  spring: () => tone(200, 1000, 0.28, 'sawtooth', 0.09),
  coin: () => { tone(880, 1320, 0.1, 'triangle', 0.12); setTimeout(() => tone(1320, 1760, 0.12, 'triangle', 0.1), 70); },
  stomp: () => tone(420, 90, 0.2, 'square', 0.1),
  crumble: () => tone(160, 50, 0.25, 'sawtooth', 0.07),
  die: () => tone(440, 50, 0.8, 'sawtooth', 0.13),
  power: () => tone(250, 1400, 0.5, 'triangle', 0.12),
  slam: () => tone(700, 90, 0.18, 'square', 0.1),
  start: () => { tone(400, 800, 0.15, 'square', 0.07); }
};
const buzz = ms => { try { if (touch && !muted && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
for (const [k, ms] of [['die', 60], ['stomp', 20], ['spring', 15], ['slam', 25]]) { const f = sfx[k]; sfx[k] = () => { f(); buzz(ms); }; }
const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function toggleMute() {
  muted = !muted;
  store('jjp_muted', muted ? '1' : '0'); applyVol();
}

/* ---------- game state ---------- */
let state = 'menu'; // menu | play | pause | dying | over
let P, plats, items, enemies, parts, pops;
let camY, maxH, coinCount, bonus, combo, shake, topY, prevType, dyingT, overT;
let goo, panic, panicT, slam, banner, bannerT, lastBiome, dmsg, lastTap = 0, nextMile = 1000;
const BIOMES = ['', 'SUNSET FIZZ', 'COSMIC CANDY: LOW GRAVITY!', 'VOID JELLY'];
let best = parseInt(store('jjp_best') || '0', 10) || 0;
let newBest = false;
let tm = 0, last = 0;
const startY = H - 150;
const keys = { left: false, right: false };
const ptr = { active: false, x: W / 2 };

/* ---------- shop / save data ---------- */
const SKINS = [
  { id: 'pink',   name: 'Bubblegum', c1: '#ffc2f4', c2: '#ff4fc3', st: '#b02a8c', cost: 0 },
  { id: 'mint',   name: 'Minty',     c1: '#c9ffe3', c2: '#2fd68a', st: '#14814f', cost: 100 },
  { id: 'sky',    name: 'Blueberry', c1: '#c4ecff', c2: '#3aa8ff', st: '#1d5fa8', cost: 150 },
  { id: 'lemon',  name: 'Lemon',     c1: '#fff7b0', c2: '#ffc21f', st: '#b07a00', cost: 200 },
  { id: 'grape',  name: 'Grape',     c1: '#e3c4ff', c2: '#9b4dff', st: '#5a1fa8', cost: 250 },
  { id: 'lava',   name: 'Lava',      c1: '#ffd0a0', c2: '#ff5a1f', st: '#a82a00', cost: 350 },
  { id: 'rainbow', name: 'Rainbow',  rainbow: true, cost: 600 }
];
const UPS = [
  { id: 'shield', name: 'Jelly Shield',   desc: 'Saves you from one death. Max 3.', max: 3, costs: [120, 120, 120] },
  { id: 'prop',   name: 'Long Propeller', desc: 'Propeller lasts +1.5s per level.', max: 3, costs: [150, 300, 500] },
  { id: 'mag',    name: 'Coin Magnet',    desc: 'Pulls nearby coins to you.',       max: 3, costs: [200, 400, 700] },
  { id: 'pan',    name: 'Panic Charger',  desc: 'Panic meter fills faster.',        max: 3, costs: [150, 300, 500] }
];
const MAG = [0, 70, 110, 150];
let wallet = 0, owned = ['pink'], skinId = 'pink', UP = { shield: 0, prop: 0, mag: 0, pan: 0 };
let shopTab = 0, shopFrom = 'menu', shopMsg = '', shopMsgT = 0;
const skinById = id => SKINS.find(k => k.id === id) || SKINS[0];
const curSkin = () => skinById(skinId);
const propMax = () => 4 + UP.prop * 1.5;
function skinCols(k) {
  if (k.rainbow) { const h = (tm * 3) % 360; return ['hsl(' + h + ',100%,86%)', 'hsl(' + h + ',95%,58%)', 'hsl(' + h + ',60%,30%)']; }
  return [k.c1, k.c2, k.st];
}
function saveGame() {
  store('jjp_wallet', String(wallet));
  store('jjp_skins', owned.join(','));
  store('jjp_skin', skinId);
  store('jjp_up', JSON.stringify(UP));
}
function loadSave() {
  wallet = Math.max(wallet, parseInt(store('jjp_wallet') || '0', 10) || 0);
  for (const id of (store('jjp_skins') || '').split(',')) if (SKINS.some(k => k.id === id) && !owned.includes(id)) owned.push(id);
  const sk = store('jjp_skin'); if (sk && owned.includes(sk)) skinId = sk;
  let u = {}; try { u = JSON.parse(store('jjp_up') || '{}') || {}; } catch (e) {}
  for (const k in UP) UP[k] = Math.max(UP[k], clamp(parseInt(u[k], 10) || 0, 0, 3));
}
loadSave();

const stars = Array.from({ length: 70 }, () => ({ x: rnd(0, W), y: rnd(0, H), s: rnd(0.8, 2.4), p: rnd(0, 6) }));
const clouds = Array.from({ length: 7 }, (_, i) => ({ x: rnd(0, W), y: i * 140 + rnd(0, 80), s: rnd(0.7, 1.4) }));

function score() { return Math.floor(maxH / 8) + coinCount * 10 + bonus; }
function diff() { return clamp(maxH / 20000, 0, 1); }

function reset() {
  P = { x: W / 2, y: startY, vx: 0, vy: -12.5, w: 42, h: 42, sq: 0, face: 1, prop: 0, dead: false, spin: 0 };
  plats = []; items = []; enemies = []; parts = []; pops = [];
  camY = 0; maxH = 0; coinCount = 0; bonus = 0; combo = 0; shake = 0;
  prevType = 0; dyingT = 0; overT = 0; newBest = false; canRevive = true; reviveFail = false; nextMile = 1000;
  goo = startY + 700; panic = 0; panicT = 0; slam = false; banner = ''; bannerT = 0; lastBiome = -1; dmsg = 'SPLAT!';
  plats.push({ x: W / 2 - 55, y: H - 100, w: 110, h: 16, type: 0, vx: 0, broken: false, fvy: 0, rot: 0, spring: false });
  topY = H - 100;
  gen();
}

function gen() {
  while (topY > camY - 320) {
    const d = diff();
    const gap = rnd(55, 85 + d * 65);
    topY -= gap;
    let type = 0;
    const r = Math.random();
    if (prevType !== 1 && maxH > 600 && r < 0.18 + d * 0.15) type = 1;        // crumble
    else if (maxH > 1200 && r < 0.45 + d * 0.15) type = 2;                    // moving
    else if (maxH > 900 && r > 0.88) type = 3;                                // jelly pad
    prevType = type;
    const w = rnd(72, 98) - d * 18;
    const p = { x: rnd(0, W - w), y: topY, w, h: 16, type, vx: 0, broken: false, fvy: 0, rot: 0, spring: false };
    if (type === 2) p.vx = (Math.random() < 0.5 ? -1 : 1) * (1.1 + d * 1.6);
    if (type === 0 && Math.random() < 0.1) p.spring = true;
    plats.push(p);
    if (Math.random() < 0.35) items.push({ kind: 'coin', x: p.x + p.w / 2 + rnd(-20, 20), y: p.y - rnd(40, 70), got: false, ph: rnd(0, 6) });
    if (Math.random() < 0.025 && maxH > 400) items.push({ kind: 'prop', x: p.x + p.w / 2, y: p.y - 40, got: false, ph: 0 });
    if (maxH > 2500 && Math.random() < 0.05 + d * 0.07) {
      enemies.push({ x: rnd(60, W - 60), y: topY - rnd(25, 45), yy: 0, vx: (Math.random() < 0.5 ? -1 : 1) * rnd(0.6, 1.6 + d), ph: rnd(0, 6), alive: true });
    }
  }
}

function addPanic(n) {
  if (panicT > 0) return;
  panic = Math.min(100, panic + n * (1 + 0.25 * UP.pan));
  if (panic >= 100) { panicT = 360; shake = 8; sfx.power(); pop(P.x, P.y - 50, 'PANIC MODE!', '#ffd23f'); burst(P.x, P.y, '#ffd23f', 24, 6); }
}
function doSlam() {
  if (state !== 'play' || slam || P.prop > 0 || P.vy < -4) return;
  slam = true; P.vy = 20; sfx.slam();
}
function burst(x, y, color, n, spd) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), s = rnd(0.3, 1) * spd;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: rnd(25, 50), max: 50, color, size: rnd(2.5, 6) });
  }
}
function pop(x, y, text, color) { pops.push({ x, y, text, color: color || '#fff', life: 60 }); }

function start() {
  initAudio();
  reset();
  state = 'play';
  sfx.start();
  cg(g => g.gameplayStart());
}
function pause() { if (state === 'play') { saveGame(); state = 'pause'; try { actx && actx.suspend(); } catch (e) {} cg(g => g.gameplayStop()); } }
function resume() { if (state === 'pause') { state = 'play'; cg(g => g.gameplayStart()); } }

function die() {
  if (state !== 'play') return;
  if (UP.shield > 0) {            // shield saves the run
    UP.shield--; saveGame();
    dmsg = 'SPLAT!'; slam = false;
    P.vy = -14; P.prop = 2.5; P.sq = 1;
    if (P.y > camY + H * 0.6) P.y = camY + H * 0.6;
    goo = camY + H + 160; shake = 6;
    burst(P.x, P.y, '#7df9ff', 24, 6); pop(P.x, P.y - 50, 'SHIELD SAVED YOU!', '#7df9ff'); sfx.power();
    return;
  }
  state = 'dying';
  dyingT = 0;
  P.dead = true;
  slam = false; panicT = 0;
  P.vy = -9;
  P.prop = 0;
  shake = 14;
  sfx.die();
  burst(P.x, P.y, skinCols(curSkin())[1], 26, 7);
  saveGame();
  cg(g => g.gameplayStop());
  const s = score();
  if (s > best) { best = s; newBest = true; store('jjp_best', String(best)); cg(g => g.happytime()); }
}

/* ---------- update ---------- */
function updateFX(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i];
    q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 0.15 * dt; q.life -= dt;
    if (q.life <= 0) parts.splice(i, 1);
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    const q = pops[i];
    q.y -= 0.8 * dt; q.life -= dt;
    if (q.life <= 0) pops.splice(i, 1);
  }
  shake = Math.max(0, shake - 0.7 * dt);
}

function update(dt) {
  // horizontal control
  let target = 0;
  if (ptr.active) target = clamp((ptr.x - P.x) * 0.12, -7, 7);
  else target = ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * 6.2;
  P.vx += (target - P.vx) * 0.22 * dt;
  P.x += P.vx * dt;
  if (Math.abs(P.vx) > 0.4) P.face = P.vx > 0 ? 1 : -1;
  if (P.x < -P.w / 2) P.x += W + P.w;
  if (P.x > W + P.w / 2) P.x -= W + P.w;

  // moving & falling platforms
  for (const p of plats) {
    if (p.type === 2 && !p.broken) {
      p.x += p.vx * dt;
      if (p.x < 0) { p.x = 0; p.vx *= -1; }
      if (p.x + p.w > W) { p.x = W - p.w; p.vx *= -1; }
    }
    if (p.broken) { p.fvy += 0.5 * dt; p.y += p.fvy * dt; p.rot += 0.05 * dt; }
  }

  // vertical
  const prevBottom = P.y + P.h / 2;
  if (P.prop > 0) {
    P.prop -= dt / 60;
    P.vy += (-9.5 - P.vy) * 0.1 * dt;
    P.spin += 0.6 * dt;
    if (Math.random() < 0.6 * dt) parts.push({ x: P.x + rnd(-6, 6), y: P.y + 24, vx: rnd(-0.5, 0.5), vy: rnd(1, 3), life: 20, max: 30, color: '#ffd166', size: rnd(3, 6) });
    if (P.prop <= 0) { P.prop = 0; pop(P.x, P.y - 40, 'Weeee... over!', '#fff'); }
  } else {
    P.vy = Math.min(P.vy + (lastBiome >= 2 ? 0.38 : 0.45) * dt, slam ? 26 : 18);
  }
  P.y += P.vy * dt;
  const bottom = P.y + P.h / 2;

  // platform collision
  if (P.vy > 0 && P.prop <= 0) {
    for (const p of plats) {
      if (p.broken) continue;
      if (prevBottom <= p.y + 6 && bottom >= p.y && P.x + P.w * 0.4 > p.x && P.x - P.w * 0.4 < p.x + p.w) {
        P.y = p.y - P.h / 2;
        combo = 0;
        if (p.spring && Math.abs(P.x - (p.x + p.w / 2)) < 24) {
          P.vy = -21; P.sq = 1.2; sfx.spring();
          burst(P.x, p.y, '#ff5d5d', 10, 4);
          pop(P.x, P.y - 30, 'BOING!', '#ff7b7b');
        } else if (p.type === 3) {
          P.vy = -17.5; P.sq = 1.3; sfx.spring(); addPanic(10);
          burst(P.x, p.y, '#ff9be8', 12, 4); pop(P.x, P.y - 30, 'WOBBLE!', '#ff9be8');
        } else {
          P.vy = -12.5; P.sq = 1; sfx.jump();
          burst(P.x, p.y, p.type === 1 ? '#c9a27a' : '#7be07b', 5, 2.5);
        }
        if (slam) {
          slam = false; P.vy = Math.min(P.vy, -16); shake = Math.max(shake, 8);
          burst(P.x, p.y, '#ffffff', 16, 5); pop(P.x, P.y - 36, 'SLAM!', '#fff'); addPanic(8);
          for (const e of enemies) if (e.alive && Math.abs(e.x - P.x) < 120 && Math.abs(e.yy - P.y) < 100) {
            e.alive = false; bonus += 30; sfx.stomp(); burst(e.x, e.yy, '#b24dff', 16, 5); pop(e.x, e.yy, 'SHOCK! +30', '#d9a6ff');
          }
        }
        if (p.type === 1) { p.broken = true; p.fvy = 0; sfx.crumble(); burst(p.x + p.w / 2, p.y, '#c9a27a', 12, 3); }
        break;
      }
    }
  }
  P.sq = Math.max(0, P.sq - 0.07 * dt);

  if (P.vy < -15 && Math.random() < 0.5 * dt) parts.push({ x: P.x + rnd(-8, 8), y: P.y + 22, vx: 0, vy: rnd(0.5, 1.5), life: 18, max: 24, color: '#ff9be8', size: rnd(4, 7) });
  // items
  for (const it of items) {
    if (it.got) continue;
    it.ph += 0.1 * dt;
    if (it.kind === 'coin') {
      const rad = panicT > 0 ? 170 : MAG[UP.mag];
      if (rad > 0) {
        const dx = P.x - it.x, dy = P.y - it.y;
        if (Math.hypot(dx, dy) < rad) { it.x += dx * 0.14 * dt; it.y += dy * 0.14 * dt; }
      }
    }
    if (Math.hypot(it.x - P.x, it.y - P.y) < (it.kind === 'prop' ? 34 : 30)) {
      it.got = true;
      if (it.kind === 'coin') {
        coinCount++; wallet++; addPanic(6); if (panicT > 0) bonus += 15; sfx.coin(); burst(it.x, it.y, '#ffd23f', 8, 3); pop(it.x, it.y, '+10', '#ffd23f');
      } else {
        P.prop = propMax(); sfx.power(); burst(it.x, it.y, '#7df9ff', 18, 5); pop(P.x, P.y - 40, 'PROPELLER!', '#7df9ff');
      }
    }
  }

  // enemies
  for (const e of enemies) {
    if (!e.alive) continue;
    e.x += e.vx * dt;
    if (e.x < 30) { e.x = 30; e.vx *= -1; }
    if (e.x > W - 30) { e.x = W - 30; e.vx *= -1; }
    e.ph += 0.05 * dt;
    e.yy = e.y + Math.sin(e.ph) * 12;
    if (Math.hypot(e.x - P.x, e.yy - P.y) < 38) {
      if (P.prop > 0 || panicT > 0) {
        e.alive = false; sfx.stomp(); burst(e.x, e.yy, '#b24dff', 16, 5); bonus += 25; pop(e.x, e.yy, 'ZAP! +25', '#d9a6ff');
      } else if (P.vy > 0 && P.y < e.yy - 4) {
        e.alive = false; combo++;
        P.vy = -14; P.sq = 1; sfx.stomp();
        burst(e.x, e.yy, '#b24dff', 16, 5);
        const pts = 25 * combo;
        bonus += pts;
        pop(e.x, e.yy, combo > 1 ? 'COMBO x' + combo + '! +' + pts : 'STOMP! +' + pts, '#d9a6ff');
        shake = 5; slam = false; addPanic(15);
      } else {
        die(); return;
      }
    }
  }

  // panic meter, rising goo, biomes
  if (panicT > 0) {
    panicT -= dt; panic = Math.max(0, panicT / 3.6);
    if (Math.random() < 0.7 * dt) parts.push({ x: P.x + rnd(-14, 14), y: P.y + rnd(0, 20), vx: rnd(-0.6, 0.6), vy: rnd(0.5, 2), life: 24, max: 30, color: '#ffd23f', size: rnd(3, 6) });
    if (panicT <= 0) { panicT = 0; panic = 0; pop(P.x, P.y - 40, 'panic over...', '#fff'); }
  } else panic = Math.max(0, panic - 0.03 * dt);
  if (slam && Math.random() < 0.8 * dt) parts.push({ x: P.x + rnd(-8, 8), y: P.y - 10, vx: 0, vy: rnd(-2, -0.5), life: 14, max: 20, color: '#fff', size: rnd(3, 5) });
  if (maxH > 500) {
    const lim = camY + H - 30 - diff() * 170 + (panicT > 0 ? 150 : 0);
    goo += clamp(lim - goo, -4 * dt, 2 * dt);
  }
  const bi = maxH > 16000 ? 3 : maxH > 9000 ? 2 : maxH > 4000 ? 1 : 0;
  if (bi !== lastBiome) { lastBiome = bi; if (bi > 0) { banner = BIOMES[bi]; bannerT = 150; sfx.power(); } }
  bannerT = Math.max(0, bannerT - dt);

  // camera and progress
  if (P.y < camY + H * 0.42) camY = P.y - H * 0.42;
  maxH = Math.max(maxH, startY - P.y);
  if (score() >= nextMile) { pop(P.x, P.y - 60, 'NICE! ' + nextMile, '#fff'); nextMile += 1000; }
  gen();

  // cleanup
  const cut = camY + H + 120;
  plats = plats.filter(p => p.y < cut);
  items = items.filter(i => !i.got && i.y < cut);
  enemies = enemies.filter(e => e.alive && e.y < cut);

  updateFX(dt);
  if (maxH > 500 && P.y + P.h / 2 > goo) { dmsg = 'GLOOPED!'; shake = 10; burst(P.x, goo, '#ff4fc3', 20, 6); die(); return; }
  if (P.y > camY + H + 40) die();
}

const BTN_REV = { x: W / 2 - 135, y: 0, w: 270, h: 54 }, BTN_PLAY = { x: W / 2 - 135, y: 0, w: 270, h: 54 };
const BTN_SHOPM = { x: W / 2 - 100, y: 668, w: 200, h: 54 }, BTN_SHOPO = { x: W / 2 - 135, y: 0, w: 270, h: 54 };
const BTN_RESUME = { x: W / 2 - 135, y: 350, w: 270, h: 54 }, BTN_RESTART = { x: W / 2 - 135, y: 430, w: 270, h: 54 };
const BTN_BACK = { x: W / 2 - 100, y: 700, w: 200, h: 54 };
const TAB_SK = { x: 33, y: 100, w: 201, h: 44 }, TAB_UP = { x: 246, y: 100, w: 201, h: 44 };
const skinRect = i => ({ x: 33 + (i % 3) * 142, y: 165 + Math.floor(i / 3) * 162, w: 130, h: 150 });
const upRect = i => ({ x: 33, y: 165 + i * 124, w: 414, h: 112 });
const upBtn = i => { const r = upRect(i); return { x: r.x + r.w - 136, y: r.y + 33, w: 120, h: 46 }; };
const hit = (p, b) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;
const reviveOK = () => canRevive && !reviveFail && sdkReady && maxH > 1000;
function playAgain() { if (adBusy) return; adCall('midgame', start, start); }
function restartRun() {
  if (state !== 'pause') return;
  const sc = score(); if (sc > best) { best = sc; store('jjp_best', String(best)); }
  saveGame();
  start();
}
function openShop(from) { shopFrom = from; shopTab = 0; shopMsgT = 0; state = 'shop'; }
function closeShop() { saveGame(); state = shopFrom; }
function shopToast(m) { shopMsg = m; shopMsgT = 120; }
function buySkin(i) {
  const k = SKINS[i];
  if (owned.includes(k.id)) { skinId = k.id; saveGame(); sfx.start(); shopToast(k.name + ' equipped!'); return; }
  if (wallet < k.cost) { shopToast('Need ' + (k.cost - wallet) + ' more coins!'); return; }
  wallet -= k.cost; owned.push(k.id); skinId = k.id; saveGame(); sfx.coin(); shopToast(k.name + ' unlocked!');
}
function buyUp(i) {
  const u = UPS[i], lv = UP[u.id];
  if (lv >= u.max) { shopToast(u.id === 'shield' ? 'Shield stock is full!' : 'Already maxed out!'); return; }
  const c = u.costs[lv];
  if (wallet < c) { shopToast('Need ' + (c - wallet) + ' more coins!'); return; }
  wallet -= c; UP[u.id]++; saveGame(); sfx.coin(); shopToast(u.name + (u.id === 'shield' ? ' +1!' : ' upgraded!'));
}
function shopClick(p) {
  if (hit(p, BTN_BACK)) { closeShop(); return; }
  if (hit(p, TAB_SK)) { shopTab = 0; return; }
  if (hit(p, TAB_UP)) { shopTab = 1; return; }
  if (shopTab === 0) { for (let i = 0; i < SKINS.length; i++) if (hit(p, skinRect(i))) { buySkin(i); return; } }
  else { for (let i = 0; i < UPS.length; i++) if (hit(p, upBtn(i))) { buyUp(i); return; } }
}
function revive() {
  adCall('rewarded', () => {
    canRevive = false; state = 'play'; P.dead = false; P.spin = 0; P.vy = -9; P.prop = 3; P.x = W / 2; P.y = camY + H * 0.5;
    goo = camY + H + 160; slam = false; shake = 0; parts = []; pop(P.x, P.y - 40, 'SECOND WIND!', '#7df9ff'); sfx.power();
    cg(g => g.gameplayStart());
  }, () => { reviveFail = true; });
}
function updateDying(dt) {
  dyingT += dt;
  P.vy = Math.min(P.vy + 0.45 * dt, 18);
  P.y += P.vy * dt;
  P.spin += 0.3 * dt;
  for (const p of plats) if (p.broken) { p.fvy += 0.5 * dt; p.y += p.fvy * dt; p.rot += 0.05 * dt; }
  updateFX(dt);
  if (dyingT > 60) { state = 'over'; overT = 0; }
}

/* ---------- drawing ---------- */
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const skyStops = [[0, '#6fd3ff', '#e3f8ff'], [4000, '#ff8f7a', '#ffd9a8'], [9000, '#3a2278', '#8a54c8'], [16000, '#06020f', '#1d1445']];
function skyColors(h) {
  let i = 0;
  while (i < skyStops.length - 2 && h > skyStops[i + 1][0]) i++;
  const a = skyStops[i], b = skyStops[i + 1];
  const t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
  const mix = (c1, c2) => {
    const x = hex(c1), y = hex(c2);
    return 'rgb(' + x.map((v, k) => Math.round(v + (y[k] - v) * t)).join(',') + ')';
  };
  return [mix(a[1], b[1]), mix(a[2], b[2])];
}

const bgFlat = () => state === 'menu' || (state === 'shop' && shopFrom === 'menu');
function drawBackground() {
  const h = bgFlat() ? 0 : maxH;
  const [c1, c2] = skyColors(h);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const sa = clamp((h - 7000) / 4000, 0, 1);
  if (sa > 0) {
    for (const s of stars) {
      ctx.globalAlpha = sa * (0.5 + 0.5 * Math.sin(tm * 0.05 + s.p));
      ctx.fillStyle = '#fff';
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }
  const ca = 1 - sa * 0.85;
  const cy0 = bgFlat() ? 0 : camY;
  ctx.globalAlpha = 0.6 * ca;
  ctx.fillStyle = '#fff';
  for (const c of clouds) {
    const cy = (((c.y - cy0 * 0.25) % (H + 200)) + (H + 200)) % (H + 200) - 100;
    const cx = (c.x + tm * 0.1 * c.s) % (W + 160) - 80;
    ctx.beginPath();
    ctx.arc(cx, cy, 26 * c.s, 0, 7);
    ctx.arc(cx + 28 * c.s, cy + 6, 22 * c.s, 0, 7);
    ctx.arc(cx - 28 * c.s, cy + 8, 20 * c.s, 0, 7);
    ctx.arc(cx + 8 * c.s, cy - 12 * c.s, 20 * c.s, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const ha = clamp(1 - h / 2500, 0, 1);
  if (ha > 0) {
    const off = Math.min(h * 0.12, 300);
    for (let l = 0; l < 2; l++) {
      ctx.globalAlpha = ha * (l ? 0.5 : 0.3);
      ctx.fillStyle = l ? '#5fc98a' : '#3fa56b';
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H - 90 + off * (1 + l * 0.5) - l * 30 + Math.sin(x * 0.014 + l * 2) * 26);
      ctx.lineTo(W, H); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function drawPlat(p) {
  ctx.save();
  if (p.broken) {
    ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
    ctx.rotate(p.rot);
    ctx.translate(-p.w / 2, -p.h / 2);
  } else ctx.translate(p.x, p.y);
  if (p.type === 0) {
    ctx.fillStyle = '#8d5a2b'; rr(0, 0, p.w, p.h, 7); ctx.fill();
    ctx.fillStyle = '#5fd35f'; rr(0, 0, p.w, 7, 4); ctx.fill();
    ctx.fillStyle = '#8af08a'; rr(3, 1, p.w - 6, 2.5, 2); ctx.fill();
  } else if (p.type === 1) {
    ctx.fillStyle = '#c9a27a'; rr(0, 0, p.w, p.h, 7); ctx.fill();
    ctx.strokeStyle = '#7a5836'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.w * 0.3, 0); ctx.lineTo(p.w * 0.38, 7); ctx.lineTo(p.w * 0.3, p.h);
    ctx.moveTo(p.w * 0.68, 0); ctx.lineTo(p.w * 0.6, 8); ctx.lineTo(p.w * 0.7, p.h);
    ctx.stroke();
  } else if (p.type === 3) {
    const wob = Math.sin(tm * 0.15) * 2;
    ctx.fillStyle = '#ff5fc8'; rr(0, wob * 0.5, p.w, p.h - wob * 0.5, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; rr(5, 3 + wob * 0.5, p.w - 10, 4, 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.w * 0.3, 11, 2, 0, 7); ctx.arc(p.w * 0.7, 11, 2, 0, 7); ctx.fill();
  } else {
    ctx.fillStyle = '#3b8de0'; rr(0, 0, p.w, p.h, 7); ctx.fill();
    ctx.fillStyle = '#7fc0ff'; rr(0, 0, p.w, 6, 4); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(10, 10); ctx.lineTo(18, 6); ctx.lineTo(18, 14); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.w - 10, 10); ctx.lineTo(p.w - 18, 6); ctx.lineTo(p.w - 18, 14); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,.13)'; rr(2, p.h - 5, p.w - 4, 4, 2); ctx.fill();
  if (p.spring) {
    const cx = p.w / 2;
    ctx.fillStyle = '#ff5d5d'; rr(cx - 14, -4, 28, 6, 3); ctx.fill();
    ctx.strokeStyle = '#c0c0c0'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 9, -4); ctx.lineTo(cx + 9, -10); ctx.lineTo(cx - 9, -16); ctx.lineTo(cx + 9, -20);
    ctx.stroke();
    ctx.fillStyle = '#ff5d5d'; rr(cx - 14, -24, 28, 6, 3); ctx.fill();
  }
  ctx.restore();
}

function drawItem(it) {
  if (it.kind === 'coin') {
    const sx = Math.abs(Math.cos(it.ph));
    ctx.save();
    ctx.translate(it.x, it.y + Math.sin(it.ph * 1.3) * 3);
    ctx.scale(Math.max(0.12, sx), 1);
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill();
    ctx.strokeStyle = '#d99a00'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#d99a00'; ctx.font = 'bold 14px Arial'; ctx.textAlign = 'center'; ctx.fillText('$', 0, 5);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(it.x, it.y + Math.sin(tm * 0.08) * 4);
    ctx.fillStyle = 'rgba(125,249,255,.25)'; ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.fill();
    drawHat(0, 8, tm * 0.5);
    ctx.restore();
  }
}

function drawHat(x, y, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#4b7bff';
  ctx.beginPath(); ctx.arc(0, 0, 13, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(-2, -20, 4, 8);
  ctx.fillStyle = '#ff4f4f';
  ctx.beginPath(); ctx.ellipse(0, -21, Math.max(3, Math.abs(Math.cos(spin)) * 24), 3, 0, 0, 7); ctx.fill();
  ctx.restore();
}

function drawGhost(e) {
  const x = e.x, y = e.yy;
  ctx.fillStyle = '#b24dff';
  ctx.beginPath();
  ctx.arc(x, y - 4, 22, Math.PI, 0);
  ctx.lineTo(x + 22, y + 16);
  for (let i = 0; i < 4; i++) {
    const nx = x + 22 - (i + 1) * 11;
    ctx.quadraticCurveTo(nx + 5.5, i % 2 ? y + 6 : y + 28, nx, y + 16);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#6b1fa8'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x - 8, y - 6, 6.5, 0, 7); ctx.arc(x + 8, y - 6, 6.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#000';
  const dir = e.vx > 0 ? 1.5 : -1.5;
  ctx.beginPath(); ctx.arc(x - 8 + dir, y - 5, 3, 0, 7); ctx.arc(x + 8 + dir, y - 5, 3, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2a0a45'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 15, y - 16); ctx.lineTo(x - 3, y - 11);
  ctx.moveTo(x + 15, y - 16); ctx.lineTo(x + 3, y - 11);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y + 6, 5, Math.PI, 0); ctx.stroke();
}

function drawPlayer(skin) {
  const [k1, k2, ks] = skinCols(skin || curSkin());
  const sq = P.sq;
  const st = clamp(-P.vy * 0.012, -0.2, 0.25);
  const sx = 1 + sq * 0.35 - st * 0.5, sy = 1 - sq * 0.35 + st;
  ctx.save();
  ctx.translate(P.x, P.y + P.h / 2);
  if (P.dead) ctx.rotate(P.spin);
  ctx.scale(slam ? sx * 0.8 : sx, slam ? sy * 1.25 : sy);
  const g = ctx.createRadialGradient(-8, -30, 4, 0, -21, 28);
  g.addColorStop(0, panicT > 0 ? '#fff6b0' : k1); g.addColorStop(1, panicT > 0 ? '#ffb300' : k2);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, -21, 23, 21, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = ks; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.ellipse(-10, -33, 7, 4, -0.6, 0, 7); ctx.fill();
  // cheeks
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.arc(-14, -15, 4, 0, 7); ctx.arc(14, -15, 4, 0, 7); ctx.fill();
  const f = P.face * 2;
  if (P.dead) {
    ctx.strokeStyle = '#4a0a38'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-13, -31); ctx.lineTo(-5, -23); ctx.moveTo(-5, -31); ctx.lineTo(-13, -23);
    ctx.moveTo(5, -31); ctx.lineTo(13, -23); ctx.moveTo(13, -31); ctx.lineTo(5, -23);
    ctx.stroke();
    ctx.fillStyle = '#4a0a38'; ctx.beginPath(); ctx.ellipse(0, -11, 5, 6, 0, 0, 7); ctx.fill();
  } else {
    if (tm % 220 < 7) {
      ctx.strokeStyle = '#4a0a38'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-14 + f, -27); ctx.lineTo(-3 + f, -27); ctx.moveTo(3 + f, -27); ctx.lineTo(14 + f, -27); ctx.stroke();
    } else {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-8 + f, -27, 6.5, 0, 7); ctx.arc(8 + f, -27, 6.5, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a0a20';
      ctx.beginPath(); ctx.arc(-8 + f * 1.6, -26, 3.2, 0, 7); ctx.arc(8 + f * 1.6, -26, 3.2, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = '#4a0a38'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(f, -16, 6, 0.1, Math.PI - 0.1); ctx.stroke();
  }
  if (P.prop > 0) drawHat(0, -39, P.spin);
  ctx.restore();
}

function drawGoo() {
  if (goo > camY + H + 30) return;
  const top = goo, bot = camY + H + 60;
  const gg = ctx.createLinearGradient(0, top, 0, bot);
  gg.addColorStop(0, 'rgba(255,79,195,.88)'); gg.addColorStop(1, 'rgba(110,30,200,.95)');
  ctx.fillStyle = gg;
  ctx.beginPath(); ctx.moveTo(0, bot);
  for (let x = 0; x <= W; x += 16) ctx.lineTo(x, top + Math.sin(tm * 0.07 + x * 0.04) * 6 + Math.sin(tm * 0.11 + x * 0.09) * 3);
  ctx.lineTo(W, bot); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  for (let i = 0; i < 8; i++) {
    const by = top + 150 - ((tm * 0.8 + i * 53) % 140);
    ctx.beginPath(); ctx.arc((i * 71 + 30) % W, by, 3 + (i % 4) * 1.5, 0, 7); ctx.fill();
  }
}

function drawWorld() {
  ctx.save();
  const sh = shake > 0 ? shake * (calm ? 0.25 : 1) : 0;
  ctx.translate((Math.random() - 0.5) * sh, -camY + (Math.random() - 0.5) * sh);
  for (const p of plats) drawPlat(p);
  for (const it of items) drawItem(it);
  for (const e of enemies) drawGhost(e);
  drawPlayer();
  drawGoo();
  for (const q of parts) {
    ctx.globalAlpha = clamp(q.life / q.max, 0, 1);
    ctx.fillStyle = q.color;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.size * clamp(q.life / q.max, 0.3, 1), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px "Trebuchet MS",Arial,sans-serif';
  for (const q of pops) {
    ctx.globalAlpha = clamp(q.life / 30, 0, 1);
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(q.text, q.x, q.y);
    ctx.fillStyle = q.color; ctx.fillText(q.text, q.x, q.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function text(str, x, y, size, color, align, stroke) {
  ctx.font = 'bold ' + size + 'px "Trebuchet MS",Arial,sans-serif';
  ctx.textAlign = align || 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size * 0.12);
  ctx.strokeStyle = stroke || 'rgba(45,20,80,.5)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color || '#fff';
  ctx.fillText(str, x, y);
}

function icoBtn(cx, fn) {
  ctx.fillStyle = 'rgba(30,12,70,.4)'; ctx.beginPath(); ctx.arc(cx, 34, 20, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = 3; ctx.lineCap = 'round'; fn();
}
function drawMute() {
  icoBtn(W - 34, () => {
    ctx.beginPath(); ctx.moveTo(W - 44, 30); ctx.lineTo(W - 39, 30); ctx.lineTo(W - 33, 25); ctx.lineTo(W - 33, 43); ctx.lineTo(W - 39, 38); ctx.lineTo(W - 44, 38); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    if (muted) { ctx.moveTo(W - 29, 29); ctx.lineTo(W - 22, 39); ctx.moveTo(W - 22, 29); ctx.lineTo(W - 29, 39); } else ctx.arc(W - 33, 34, 8, -0.9, 0.9);
    ctx.stroke();
  });
  if (state === 'play' || state === 'pause') icoBtn(W - 82, () => { ctx.fillRect(W - 87, 26, 4, 16); ctx.fillRect(W - 79, 26, 4, 16); });
}
function btn(b, label, c1, c2) {
  const pl = 1 + Math.sin(tm * 0.12) * 0.02;
  ctx.fillStyle = c2; rr(b.x, b.y + 5, b.w, b.h, 27); ctx.fill();
  ctx.fillStyle = c1; rr(b.x, b.y, b.w, b.h, 27); ctx.fill();
  ctx.save(); ctx.translate(b.x + b.w / 2, b.y + 36); ctx.scale(pl, pl); text(label, 0, 0, 24, '#fff', 'center', c2); ctx.restore();
}

function drawHUD() {
  ctx.fillStyle = 'rgba(30,12,70,.32)'; rr(12, 12, 176, 100, 20); ctx.fill();
  text(String(score()), 24, 56, 38, '#fff', 'left');
  text('BEST ' + best, 26, 78, 14, '#ffe9a8', 'left');
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(32, 96, 7, 0, 7); ctx.fill();
  text('x ' + coinCount, 46, 101, 15, '#ffe9a8', 'left');
  if (P.prop > 0) { ctx.fillStyle = 'rgba(0,0,0,.3)'; rr(12, 120, 176, 10, 5); ctx.fill(); ctx.fillStyle = '#7df9ff'; rr(12, 120, 176 * clamp(P.prop / propMax(), 0.05, 1), 10, 5); ctx.fill(); }
  ctx.fillStyle = 'rgba(30,12,70,.35)'; rr(12, 136, 176, 16, 8); ctx.fill();
  ctx.fillStyle = panicT > 0 ? '#ffd23f' : '#ff4fc3'; if (panic > 1) { rr(12, 136, Math.max(16, 176 * panic / 100), 16, 8); ctx.fill(); }
  text(panicT > 0 ? 'PANIC x2!' : 'PANIC', 100, 149, 11, '#fff', 'center');
  if (UP.shield > 0) text('SHIELD x' + UP.shield, 14, 176, 14, '#7df9ff', 'left');
  if (touch && state === 'play') {
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.arc(W - 62, H - 74, 38, 0, 7); ctx.fill();
    text('SLAM', W - 62, H - 68, 16, '#fff');
  }
  const gap = goo - (P.y + 21);
  if (state === 'play' && maxH > 500 && gap < 240) {
    ctx.globalAlpha = (1 - gap / 240) * (0.5 + 0.5 * Math.sin(tm * 0.3));
    ctx.fillStyle = '#ff2f7a'; ctx.fillRect(0, 0, W, 8); ctx.fillRect(0, H - 8, W, 8);
    ctx.globalAlpha = 1;
    if (gap < 120) text('GOO RISING!', W / 2, 120, 26, '#ff7bb8');
  }
  if (bannerT > 0) { ctx.globalAlpha = clamp(bannerT / 40, 0, 1); text(banner, W / 2, 250, 36, '#fff'); ctx.globalAlpha = 1; }
  drawMute();
}

function drawMenu() {
  drawBackground();
  // ground blob bounce
  const a = tm * 0.05;
  P = P || { x: W / 2, y: 0, vx: 0, vy: 0, w: 42, h: 42, sq: 0, face: 1, prop: 0, dead: false, spin: 0 };
  const s = Math.sin(a);
  P.x = W / 2; P.y = 600 - Math.abs(s) * 150;
  P.vy = -Math.cos(a) * Math.sign(s) * 7;
  P.sq = clamp(0.35 - Math.abs(s), 0, 0.35) * 2.5;
  P.dead = false; P.prop = 0;
  ctx.save();
  ctx.fillStyle = '#8d5a2b'; rr(W / 2 - 70, 645, 140, 16, 7); ctx.fill();
  ctx.fillStyle = '#5fd35f'; rr(W / 2 - 70, 645, 140, 7, 4); ctx.fill();
  drawPlayer();
  ctx.restore();
  ctx.save();
  ctx.translate(W / 2, 170);
  ctx.rotate(Math.sin(tm * 0.04) * 0.04);
  text('JELLY', 0, 0, 82, '#ff6ad5');
  text('JUMP', 0, 78, 82, '#ffe14d');
  text('PANIC!', 0, 156, 82, '#6ae3ff');
  ctx.restore();
  const pulse = 1 + Math.sin(tm * 0.1) * 0.05;
  ctx.save(); ctx.translate(W / 2, 400); ctx.scale(pulse, pulse);
  text('TAP or press SPACE to play', 0, 0, 26, '#fff');
  ctx.restore();
  text('Move: \u2190 \u2192 / A D / drag / mouse', W / 2, 450, 17, '#fff');
  text('Stomp ghosts \u2022 Grab coins \u2022 Find propeller hats', W / 2, 476, 17, '#fff');
  text('SLAM: SPACE / \u2193 / click / double-tap  \u2022  outrun the goo!', W / 2, 502, 17, '#ffe9a8');
  btn(BTN_SHOPM, 'SHOP', '#ff9f1c', '#b36200');
  if (best > 0) text('BEST: ' + best, W / 2, 768, 22, '#ffe9a8');
  ctx.fillStyle = 'rgba(30,12,70,.4)'; rr(14, 14, 124, 40, 20); ctx.fill();
  coinIco(36, 34, 11); text(String(wallet), 54, 42, 20, '#ffe9a8', 'left');
  drawMute();
}

function drawOver() {
  ctx.fillStyle = 'rgba(20,8,50,.55)'; ctx.fillRect(0, 0, W, H);
  const rv = reviveOK(), top = rv ? 120 : 150, bh = rv ? 536 : 466;
  ctx.fillStyle = '#fffafd'; rr(48, top, W - 96, bh, 30); ctx.fill();
  ctx.strokeStyle = '#ff8fdc'; ctx.lineWidth = 5; ctx.stroke();
  const n = 'rgba(255,255,255,0)';
  text(dmsg, W / 2, top + 72, 50, '#ff4fc3', 'center', n);
  text('SCORE', W / 2, top + 112, 17, '#8a62a8', 'center', n);
  text(String(score()), W / 2, top + 172, 62, '#2a1a55', 'center', n);
  if (newBest) { const pl = 1 + Math.sin(tm * 0.15) * 0.07; ctx.save(); ctx.translate(W / 2, top + 212); ctx.scale(pl, pl); text('NEW BEST!', 0, 0, 26, '#ff9f1c', 'center', n); ctx.restore(); }
  else text('BEST ' + best, W / 2, top + 212, 22, '#8a62a8', 'center', n);
  text('Coins ' + coinCount + '  |  Bonus ' + bonus, W / 2, top + 248, 16, '#8a62a8', 'center', n);
  text('Wallet: ' + wallet + ' coins', W / 2, top + 274, 16, '#d99a00', 'center', n);
  if (overT > 40) {
    BTN_PLAY.y = top + bh - 84; BTN_SHOPO.y = top + bh - 150;
    if (rv) { BTN_REV.y = top + bh - 216; btn(BTN_REV, 'WATCH AD: REVIVE', '#27b8d8', '#16809a'); }
    else if (reviveFail && canRevive) text('No ad available right now', W / 2, top + bh - 168, 15, '#8a62a8', 'center', n);
    btn(BTN_SHOPO, 'SHOP', '#ff9f1c', '#b36200');
    btn(BTN_PLAY, 'PLAY AGAIN', '#ff4fc3', '#b02a8c');
  }
}

function drawPause() {
  ctx.fillStyle = 'rgba(10,0,30,.55)'; ctx.fillRect(0, 0, W, H);
  text('PAUSED', W / 2, 290, 64, '#fff');
  btn(BTN_RESUME, 'RESUME', '#27b8d8', '#16809a');
  btn(BTN_RESTART, 'RESTART', '#ff4fc3', '#b02a8c');
  text('P: resume  \u2022  R: restart', W / 2, 545, 18, '#ffe9a8');
}

function coinIco(x, y, r) {
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#d99a00'; ctx.lineWidth = Math.max(2, r * 0.25); ctx.stroke();
  ctx.fillStyle = '#d99a00'; ctx.font = 'bold ' + Math.round(r * 1.2) + 'px Arial'; ctx.textAlign = 'center'; ctx.fillText('$', x, y + r * 0.42);
}
function drawJellyAt(skin, x, y) {
  const sv = P, sl = slam, sp = panicT;
  P = { x, y: y - 21, w: 42, h: 42, vx: 0, vy: 0, sq: 0, face: 1, prop: 0, dead: false, spin: 0 };
  slam = false; panicT = 0;
  drawPlayer(skin);
  P = sv; slam = sl; panicT = sp;
}
function drawShop() {
  drawBackground();
  ctx.fillStyle = 'rgba(20,8,50,.45)'; ctx.fillRect(0, 0, W, H);
  const n = 'rgba(255,255,255,0)';
  text('SHOP', W / 2, 74, 52, '#ffe14d');
  ctx.fillStyle = 'rgba(30,12,70,.55)'; rr(14, 14, 124, 40, 20); ctx.fill();
  coinIco(36, 34, 11); text(String(wallet), 54, 42, 20, '#ffe9a8', 'left');
  for (const [lab, b, on] of [['SKINS', TAB_SK, shopTab === 0], ['UPGRADES', TAB_UP, shopTab === 1]]) {
    ctx.fillStyle = on ? '#ff4fc3' : 'rgba(255,255,255,.22)'; rr(b.x, b.y, b.w, b.h, 22); ctx.fill();
    text(lab, b.x + b.w / 2, b.y + 30, 20, '#fff');
  }
  if (shopTab === 0) {
    SKINS.forEach((k, i) => {
      const r = skinRect(i), own = owned.includes(k.id), eq = skinId === k.id, cx = r.x + r.w / 2;
      ctx.fillStyle = eq ? '#fffbe0' : '#fffafd'; rr(r.x, r.y, r.w, r.h, 20); ctx.fill();
      ctx.strokeStyle = eq ? '#ffb400' : own ? '#6fd08c' : '#ff8fdc'; ctx.lineWidth = 4; ctx.stroke();
      drawJellyAt(k, cx, r.y + 84);
      text(k.name, cx, r.y + 112, 16, '#2a1a55', 'center', n);
      if (eq) text('EQUIPPED', cx, r.y + 137, 14, '#2e9e4f', 'center', n);
      else if (own) text('TAP TO EQUIP', cx, r.y + 137, 12, '#8a62a8', 'center', n);
      else {
        coinIco(cx - 20, r.y + 131, 9);
        text(String(k.cost), cx - 6, r.y + 138, 17, wallet >= k.cost ? '#b07a00' : '#d94a4a', 'left', n);
      }
    });
  } else {
    UPS.forEach((u, i) => {
      const r = upRect(i), lv = UP[u.id], maxed = lv >= u.max, bb = upBtn(i);
      ctx.fillStyle = '#fffafd'; rr(r.x, r.y, r.w, r.h, 20); ctx.fill();
      ctx.strokeStyle = maxed ? '#6fd08c' : '#ff8fdc'; ctx.lineWidth = 4; ctx.stroke();
      text(u.name, r.x + 16, r.y + 34, 22, '#2a1a55', 'left', n);
      text(u.desc, r.x + 16, r.y + 58, 13, '#8a62a8', 'left', n);
      for (let j = 0; j < u.max; j++) {
        ctx.fillStyle = j < lv ? '#ff4fc3' : 'rgba(138,98,168,.25)';
        ctx.beginPath(); ctx.arc(r.x + 26 + j * 26, r.y + 87, 9, 0, 7); ctx.fill();
      }
      const cost = u.costs[Math.min(lv, u.max - 1)];
      ctx.fillStyle = maxed ? '#7fcf96' : wallet >= cost ? '#ff4fc3' : '#bdb0cc';
      rr(bb.x, bb.y, bb.w, bb.h, 23); ctx.fill();
      if (maxed) text(u.id === 'shield' ? 'FULL' : 'MAX', bb.x + bb.w / 2, bb.y + 31, 20, '#fff', 'center', 'rgba(0,0,0,.2)');
      else { coinIco(bb.x + 26, bb.y + 23, 10); text(String(cost), bb.x + 44, bb.y + 31, 20, '#fff', 'left', 'rgba(0,0,0,.25)'); }
    });
  }
  if (shopMsgT > 0) { ctx.globalAlpha = clamp(shopMsgT / 30, 0, 1); text(shopMsg, W / 2, 684, 18, '#fff'); ctx.globalAlpha = 1; }
  btn(BTN_BACK, 'BACK', '#27b8d8', '#16809a');
  drawMute();
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sc = skyColors(bgFlat() ? 0 : maxH), bg = ctx.createLinearGradient(0, oy, 0, oy + H * scale);
  bg.addColorStop(0, sc[0]); bg.addColorStop(1, sc[1]); ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  if (state === 'menu') {
    drawMenu();
  } else if (state === 'shop') {
    drawShop();
  } else {
    drawBackground();
    drawWorld();
    drawHUD();
    if (state === 'over') drawOver();
    if (state === 'pause') drawPause();
  }
  ctx.restore();
}

/* ---------- input ---------- */
function toLogical(e) {
  const rect = cv.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (cv.width / rect.width);
  const py = (e.clientY - rect.top) * (cv.height / rect.height);
  return { x: (px - ox) / scale, y: (py - oy) / scale };
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (adBusy) return;
  initAudio();
  if (e.pointerType === 'touch') touch = true;
  const p = toLogical(e);
  if (p.x > W - 62 && p.y < 62) { toggleMute(); return; }
  if (p.x > W - 116 && p.y < 62 && state === 'play') { pause(); return; }
  if (state === 'menu') { if (hit(p, BTN_SHOPM)) openShop('menu'); else start(); }
  else if (state === 'shop') shopClick(p);
  else if (state === 'over') { if (overT > 40) { if (reviveOK() && hit(p, BTN_REV)) revive(); else if (hit(p, BTN_SHOPO)) openShop('over'); else if (hit(p, BTN_PLAY)) playAgain(); } }
  else if (state === 'pause') { if (hit(p, BTN_RESTART)) restartRun(); else resume(); }
  else if (state === 'play') {
    if (touch && Math.hypot(p.x - (W - 62), p.y - (H - 74)) < 48) { doSlam(); return; }
    const now = performance.now();
    if (e.pointerType === 'mouse' || ptr.active || now - lastTap < 280) doSlam();
    lastTap = now; ptr.active = true; ptr.x = p.x;
  }
});
cv.addEventListener('pointermove', e => {
  const p = toLogical(e);
  ptr.x = p.x;
  if (e.pointerType === 'mouse' && state === 'play') ptr.active = true;
});
const release = e => { if (e.pointerType !== 'mouse') ptr.active = false; };
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);

addEventListener('keydown', e => {
  const c = e.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(c)) e.preventDefault();
  if (adBusy) return;
  initAudio();
  if (c === 'ArrowLeft' || c === 'KeyA') { keys.left = true; ptr.active = false; }
  else if (c === 'ArrowRight' || c === 'KeyD') { keys.right = true; ptr.active = false; }
  else if (c === 'Space' || c === 'Enter') {
    if (state === 'menu') start();
    else if (state === 'over' && overT > 40) playAgain();
    else if (state === 'pause') resume();
    else if (state === 'play') doSlam();
  }
  else if (c === 'KeyP' || c === 'Escape') { if (state === 'play') pause(); else if (state === 'pause') resume(); else if (state === 'shop') closeShop(); }
  else if (c === 'KeyR' && state === 'pause') restartRun();
  else if (c === 'KeyS' && state === 'menu') openShop('menu');
  else if (c === 'KeyM') toggleMute();
  else if ((c === 'ArrowDown' || c === 'KeyS') && state === 'play') doSlam();
});
addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
});
addEventListener('blur', pause);
addEventListener('pagehide', saveGame);

document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); saveGame(); } });

/* ---------- main loop ---------- */
function frame(t) {
  if (!last) last = t;
  const dt = Math.min((t - last) / 16.667, 2.5);
  last = t;
  tm += dt;
  if (state === 'play' && !adBusy) { let r = dt; while (r > 0 && state === 'play') { const st = Math.min(r, 1); update(st); r -= st; } }
  else if (state === 'dying') updateDying(dt);
  else if (state === 'over') { overT += dt; updateFX(dt); }
  else if (state === 'shop') shopMsgT = Math.max(0, shopMsgT - dt);
  draw();
  requestAnimationFrame(frame);
}
reset();
state = 'menu';
requestAnimationFrame(frame);
const sp = document.getElementById('splash');
if (sp) { sp.classList.add('hide'); setTimeout(() => sp.remove(), 600); }
})();
