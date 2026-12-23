/* Glowdrom (frueher Neon Arena) - Spiellogik. Laeuft offline, ohne externe Bibliotheken. */
(function () {
'use strict';

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d', { alpha: false });
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const pick = a => a[Math.random() * a.length | 0];
// Feste Spielflaeche: genau so gross wie der Bildschirm. FIELD ist der Teil, in dem sich alles bewegt (unter der Anzeige oben)
const VIEW = 560, WORLD = { w: VIEW, h: 1200 }, FIELD = { t: 0, b: 1200 };

/* ---------- Speicher ---------- */
const KEY = 'neonarena1';
const save = { best: 0, bestWave: 0, coins: 0, shop: {}, sound: true, music: true, vib: true, run: null };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standardwerte */ }
function store() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* kein Speicher */ } }

/* ---------- Sprache ---------- */
// Deutsch auf deutschen Geraeten, sonst Englisch. Im Menue umschaltbar
const german = () => (save.lang || (/^de/i.test(navigator.language || '') ? 'de' : 'en')) === 'de';
const L = (de, en) => german() ? de : en;
const name = o => german() ? o.n : o.e[0], info = o => german() ? o.d : o.e[1];
const mouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches;
function setLang() { document.documentElement.lang = L('de', 'en'); $('dashBtn').setAttribute('aria-label', L('Ausweichen', 'Dash')); }

/* ---------- Ton ---------- */
let ac = null, noiseBuf = null, musicTimer = 0, step = 0, nextNote = 0;
// iPhone: Ton geht erst beim Loslassen des Fingers an, und 'playback' spielt auch bei Stummschaltung.
// Haengt der Ton (zum Beispiel nach einem Anruf), wird er bei der naechsten Beruehrung neu aufgebaut
let wakeT = 0, out = null;
function wake(on) {
  try { if (navigator.audioSession) navigator.audioSession.type = on ? 'playback' : 'auto'; } catch (e) { /* aeltere iPhones */ }
  if (!ac || ac.state === 'running' || document.hidden) return;
  const x = ac; x.resume().catch(() => {}); clearTimeout(wakeT);
  wakeT = setTimeout(() => { if (ac === x && x.state !== 'running' && !document.hidden) { ac = null; x.close().catch(() => {}); } }, 700);
}
function speaker() { // etwas lauter, ohne zu uebersteuern
  const g = ac.createGain(), k = ac.createDynamicsCompressor(); g.gain.value = 2.2; g.connect(k); k.connect(ac.destination); out = g;
}
function audioOn() {
  if (!ac) {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    ac = new A(); speaker();
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (!musicTimer) musicTimer = setInterval(music, 60);
  }
  wake(save.sound || save.music);
}
for (const t of ['touchend', 'click', 'keydown']) document.addEventListener(t, audioOn, true);
function tone(f, dur, type, vol, to, at) {
  const t = at || ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur);
}
function noise(dur, vol, freq, at) {
  const t = at || ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + dur);
}
const lastSfx = {};
const SFX = {
  shoot: () => tone(620, 0.07, 'square', 0.025, 240),
  hit: () => tone(300, 0.05, 'triangle', 0.06, 160),
  kill: () => { noise(0.16, 0.13, 1500); tone(210, 0.14, 'sawtooth', 0.05, 60); },
  hurt: () => { noise(0.22, 0.25, 700); tone(150, 0.25, 'square', 0.1, 50); },
  dash: () => noise(0.2, 0.15, 3200),
  coin: () => tone(980, 0.09, 'sine', 0.07, 1500),
  up: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.12, 0, ac.currentTime + i * 0.07)),
  boss: () => { tone(90, 0.9, 'sawtooth', 0.2, 45); noise(0.5, 0.2, 400); },
  boom: () => { noise(0.45, 0.35, 900); tone(110, 0.4, 'sine', 0.25, 35); },
  over: () => [440, 349, 262, 175].forEach((f, i) => tone(f, 0.35, 'triangle', 0.15, 0, ac.currentTime + i * 0.17)),
  tap: () => tone(500, 0.05, 'triangle', 0.08, 700)
};
function sfx(n) {
  if (!save.sound || !ac || ac.state !== 'running' || quiet) return;
  const now = performance.now();
  if (now - (lastSfx[n] || 0) < 45) return;
  lastSfx[n] = now; SFX[n]();
}
const BASS = [55, 55, 82.4, 55, 65.4, 65.4, 98, 65.4, 49, 49, 73.4, 49, 58.3, 58.3, 87.3, 73.4];
function music() {
  if (!save.music || !ac || ac.state !== 'running' || G.mode !== 'play') { nextNote = 0; return; }
  if (nextNote < ac.currentTime) nextNote = ac.currentTime + 0.05;
  const len = G.boss ? 0.15 : 0.18;
  while (nextNote < ac.currentTime + 0.2) {
    const b = BASS[(step >> 2) % 16];
    if (step % 2 === 0) tone(b, len * 1.6, 'sawtooth', 0.045, 0, nextNote);
    if (step % 4 === 0) tone(120, 0.12, 'sine', 0.16, 40, nextNote);
    if (step % 4 === 2) noise(0.04, 0.035, 9000, nextNote);
    if (step % 16 === 6 || step % 16 === 11) tone(b * 6, len * 2, 'triangle', 0.035, 0, nextNote);
    nextNote += len; step++;
  }
}
function buzz(ms) {
  if (!save.vib || quiet) return;
  const h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic;
  if (h) h.postMessage(ms); else if (navigator.vibrate && ac) navigator.vibrate(ms);
}

/* ---------- Spieldaten ---------- */
const TYPES = {
  jaeger:  { hp: 20, sp: 82,  r: 14, dmg: 10, col: '#ff5d8f', sides: 3, score: 10, from: 1, weight: 10 },
  flitzer: { hp: 12, sp: 145, r: 10, dmg: 8,  col: '#ffd166', sides: 4, score: 14, from: 2, weight: 6 },
  schuetze:{ hp: 26, sp: 60,  r: 15, dmg: 10, col: '#b388ff', sides: 5, score: 20, from: 3, weight: 5 },
  teiler:  { hp: 38, sp: 66,  r: 19, dmg: 12, col: '#3df0b2', sides: 6, score: 22, from: 4, weight: 4 },
  bomber:  { hp: 24, sp: 98,  r: 14, dmg: 24, col: '#ff8c42', sides: 8, score: 24, from: 6, weight: 4 },
  panzer:  { hp: 110, sp: 42, r: 25, dmg: 20, col: '#7aa2ff', sides: 4, score: 40, from: 7, weight: 3 },
  splitter:{ hp: 9,  sp: 120, r: 9,  dmg: 6,  col: '#3df0b2', sides: 6, score: 5,  from: 99, weight: 0 }
};
const BOSSES = [
  { n: 'Der Wächter', e: ['The Guardian'], col: '#ff4d6d', sides: 6, attacks: ['ring', 'fan', 'charge'] },
  { n: 'Die Spirale', e: ['The Spiral'], col: '#b388ff', sides: 8, attacks: ['spiral', 'fan', 'summon'] },
  { n: 'Der Koloss', e: ['The Colossus'], col: '#ff8c42', sides: 4, attacks: ['charge', 'ring', 'spiral', 'summon'] }
];
const UPGRADES = [
  { id: 'dmg',    n: 'Stärkere Munition', d: '+25 % Schaden', max: 8, c: '#ff5d8f', f: s => s.dmg *= 1.25 },
  { id: 'rate',   n: 'Schnellfeuer', d: '+18 % Feuerrate', max: 7, c: '#ffd166', f: s => s.rate *= 1.18 },
  { id: 'shots',  n: 'Mehrfachschuss', d: '+1 Projektil, etwas weniger Schaden pro Treffer', max: 4, c: '#46c8ff', f: s => { s.shots++; s.dmg *= 0.86; } },
  { id: 'pierce', n: 'Durchschlag', d: 'Schüsse durchdringen 1 Gegner mehr', max: 3, c: '#7aa2ff', f: s => s.pierce++ },
  { id: 'crit',   n: 'Zielsystem', d: '+10 % Chance auf doppelten Schaden', max: 6, c: '#ff8c42', f: s => s.crit += 0.1 },
  { id: 'hp',     n: 'Panzerung', d: '+25 Leben und 40 Heilung', max: 8, c: '#3df0b2', f: s => { s.maxHp += 25; s.hp = Math.min(s.maxHp, s.hp + 40); } },
  { id: 'regen',  n: 'Nanobots', d: '+0,8 Leben pro Sekunde', max: 5, c: '#3df0b2', f: s => s.regen += 0.8 },
  { id: 'speed',  n: 'Schubdüsen', d: '+10 % Tempo', max: 5, c: '#46c8ff', f: s => s.speed *= 1.1 },
  { id: 'dash',   n: 'Schnellladung', d: 'Dash lädt 20 % schneller', max: 4, c: '#46c8ff', f: s => s.dashMax *= 0.8 },
  { id: 'orbit',  n: 'Schutzklingen', d: '+1 Klinge kreist um dich', max: 5, c: '#b388ff', f: s => s.orbit++ },
  { id: 'boom',   n: 'Kettenreaktion', d: 'Besiegte Gegner explodieren öfter (+15 %)', max: 4, c: '#ff8c42', f: s => s.boom += 0.15 },
  { id: 'range',  n: 'Weitblick', d: '+20 % Reichweite, größerer Münzmagnet', max: 3, c: '#ffd166', f: s => { s.range *= 1.2; s.magnet *= 1.4; } }
];
const HEAL = { id: 'heal', n: 'Reparatur', d: 'Heilt 50 Leben', max: 1e9, c: '#3df0b2', f: s => s.hp = Math.min(s.maxHp, s.hp + 50) };
const SHOP = [
  { id: 'hp', n: 'Rumpf', d: '+10 Startleben', cost: 40 },
  { id: 'dmg', n: 'Waffenlabor', d: '+6 % Startschaden', cost: 50 },
  { id: 'speed', n: 'Antrieb', d: '+3 % Tempo', cost: 40 },
  { id: 'coin', n: 'Handel', d: '+10 % Münzen am Rundenende', cost: 60 }
];
const EN = {
  dmg: ['Stronger Ammo', '+25% damage'], rate: ['Rapid Fire', '+18% fire rate'], shots: ['Multishot', '+1 projectile, slightly less damage per hit'],
  pierce: ['Piercing Rounds', 'Shots pass through 1 more enemy'], crit: ['Targeting System', '+10% chance to deal double damage'], hp: ['Armor', '+25 max health and heal 40'],
  regen: ['Nanobots', '+0.8 health per second'], speed: ['Thrusters', '+10% speed'], dash: ['Quick Charge', 'Dash recharges 20% faster'],
  orbit: ['Guardian Blades', '+1 blade circles around you'], boom: ['Chain Reaction', 'Defeated enemies explode more often (+15%)'], range: ['Long Sight', '+20% range, bigger coin magnet'], heal: ['Repair', 'Restores 50 health']
}, ENSHOP = { hp: ['Hull', '+10 starting health'], dmg: ['Weapons Lab', '+6% starting damage'], speed: ['Engine', '+3% speed'], coin: ['Trade', '+10% coins at the end of a run'] };
UPGRADES.concat(HEAL).forEach(u => { u.e = EN[u.id]; }); SHOP.forEach(i => { i.e = ENSHOP[i.id]; });
const SHOPMAX = 8;
const lvl = id => save.shop[id] || 0;
const shopCost = i => Math.round(i.cost * Math.pow(1.5, lvl(i.id)));

/* ---------- Zustand ---------- */
const G = { mode: 'menu', wave: 0, score: 0, coins: 0, taken: {}, boss: null, t: 0, shake: 0, queue: 0, spawnT: 0, endT: 0 };
let P = null, quiet = false;
let foes = [], shots = [], bolts = [], parts = [], coins = [], marks = [], texts = [];

function newStats() {
  const hp = 100 + 10 * lvl('hp');
  return { hp, maxHp: hp, dmg: 10 * (1 + 0.06 * lvl('dmg')), rate: 3.4, shots: 1, pierce: 0, crit: 0.05, regen: 0,
    speed: 190 * (1 + 0.03 * lvl('speed')), dashMax: 2.4, orbit: 0, boom: 0, range: 340, magnet: 80 };
}
function clearField() { foes = []; shots = []; bolts = []; parts = []; coins = []; marks = []; texts = []; G.boss = null; }
function begin(run) {
  clearField(); releaseStick();
  P = { x: WORLD.w / 2, y: WORLD.h * 0.55, r: 13, a: -Math.PI / 2, fire: 0, dashT: 0, dashCd: 0, inv: 0, dx: 0, dy: -1, s: run ? Object.assign({}, run.s) : newStats() };
  G.score = run ? run.score : 0; G.coins = run ? run.coins : 0; G.taken = run ? Object.assign({}, run.taken) : {};
  startWave(run ? run.wave : 1);
}
function startWave(w) {
  G.wave = w; G.mode = 'play'; G.endT = 0; G.spawnT = 0.6; G.t = 0;
  bolts = []; shots = [];
  P.inv = Math.max(P.inv, 1);
  const boss = w % 5 === 0;
  G.queue = boss ? 0 : Math.min(8 + w * 3, 70);
  G.bossPending = boss;
  save.run = { wave: w, score: G.score, coins: G.coins, taken: Object.assign({}, G.taken), s: Object.assign({}, P.s) };
  store();
  if (boss) { banner(L('Bosskampf', 'Boss Fight'), name(BOSSES[(w / 5 - 1) % 3])); sfx('boss'); }
  else banner(L('Welle ', 'Wave ') + w, w > 1 ? '' : mouse()
    ? L('Bewegen: WASD, Pfeiltasten oder Maus gedrückt halten. Ausweichen: Leertaste. Du schießt automatisch.', 'Move: WASD, arrow keys or hold the mouse button. Dash: Space. You shoot automatically.')
    : L('Der Pfeil folgt deinem Finger. Du schießt automatisch.', 'The arrow follows your finger. You shoot automatically.'));
  show(null); measure();
}
let bannerTimer = 0;
function banner(a, b) {
  if (quiet) return;
  const el = $('banner'); el.textContent = a;
  if (b) { const s = document.createElement('small'); s.textContent = b; el.appendChild(s); }
  el.style.opacity = 1; clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { el.style.opacity = 0; }, b ? Math.max(2600, b.length * 50) : 1400);
}

/* ---------- Gegner ---------- */
const hpScale = w => 1 + 0.14 * (w - 1) + 0.012 * (w - 1) * (w - 1);
const dmgScale = w => 0.75 * (1 + 0.045 * (w - 1)); // etwas milder, weil die feste Flaeche kleiner ist
function addFoe(type, x, y) {
  const d = TYPES[type], hp = d.hp * hpScale(G.wave);
  foes.push({ type, x, y, hp, max: hp, r: d.r, sp: d.sp * rnd(0.9, 1.1) * (1 + Math.min(G.wave, 25) * 0.008), dmg: d.dmg * dmgScale(G.wave),
    col: d.col, sides: d.sides, score: d.score, a: rnd(0, TAU), cd: rnd(1, 2.4), flash: 0, orb: 0, kx: 0, ky: 0 });
}
function addBoss() {
  const n = G.wave / 5, b = BOSSES[(n - 1) % 3], hp = 750 * Math.pow(n, 1.55);
  const f = { type: 'boss', x: WORLD.w / 2, y: P.y > WORLD.h / 2 ? FIELD.t + 110 : FIELD.b - 110, hp, max: hp, r: 46, sp: 58, dmg: 22 * dmgScale(G.wave),
    col: b.col, sides: b.sides, score: 400 * n, a: 0, cd: 1.6, flash: 0, orb: 0, kx: 0, ky: 0, b, attacks: b.attacks, k: 0, act: null, actT: 0, tick: 0 };
  foes.push(f); G.boss = f;
}
function mark(type) {
  let x, y, i = 0;
  do { x = rnd(30, WORLD.w - 30); y = rnd(FIELD.t + 30, FIELD.b - 30); i++; } while (i < 20 && Math.hypot(x - P.x, y - P.y) < 210);
  marks.push({ type, x, y, t: 0.8 });
}
function randomType() {
  const c = Object.keys(TYPES).filter(k => TYPES[k].from <= G.wave);
  let sum = 0; c.forEach(k => sum += TYPES[k].weight);
  let r = Math.random() * sum;
  for (const k of c) { r -= TYPES[k].weight; if (r <= 0) return k; }
  return c[0];
}
function bolt(x, y, a, sp, dmg, col) { if (bolts.length < 260) bolts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 6, dmg, col, life: 5 }); }

function hitFoe(f, dmg, crit) {
  if (f.dead) return;
  f.hp -= dmg; f.flash = 0.08;
  if (texts.length < 40) texts.push({ x: f.x + rnd(-8, 8), y: f.y - f.r, t: 0.6, s: String(Math.round(dmg)), c: crit ? '#ffd166' : '#ffffff', z: crit ? 19 : 13 });
  if (f.hp <= 0) killFoe(f); else sfx('hit');
}
function killFoe(f) {
  f.dead = true;
  G.score += Math.round(f.score * (1 + G.wave * 0.1));
  burst(f.x, f.y, f.col, f.type === 'boss' ? 70 : 12, f.type === 'boss' ? 380 : 210);
  if (f.type === 'boss') {
    G.boss = null; G.shake = 16; bolts = []; marks = []; sfx('boom'); buzz(120);
    for (let i = 0; i < 18; i++) coins.push({ x: f.x + rnd(-50, 50), y: f.y + rnd(-50, 50), v: 0 });
    foes.forEach(o => { if (!o.dead) { o.dead = true; burst(o.x, o.y, o.col, 8, 160); } });
    return;
  }
  sfx('kill');
  if (Math.random() < 0.3) coins.push({ x: f.x, y: f.y, v: 0 });
  if (f.type === 'teiler') for (let i = 0; i < 3; i++) addFoe('splitter', f.x + rnd(-14, 14), f.y + rnd(-14, 14));
  if (f.type === 'bomber') explode(f.x, f.y, 70, 0, f.dmg);
  if (Math.random() < P.s.boom) explode(f.x, f.y, 80, P.s.dmg * 1.5, 0);
}
function explode(x, y, r, foeDmg, playerDmg) {
  parts.push({ ring: true, x, y, r, t: 0.3, m: 0.3, c: '#ff8c42' });
  G.shake = Math.max(G.shake, 5); sfx('boom');
  if (foeDmg) for (const o of foes.slice()) if (!o.dead && Math.hypot(o.x - x, o.y - y) < r + o.r) hitFoe(o, foeDmg, false);
  if (playerDmg && Math.hypot(P.x - x, P.y - y) < r + P.r) hurt(playerDmg);
}
function burst(x, y, c, n, sp) {
  for (let i = 0; i < n && parts.length < 320; i++) {
    const a = rnd(0, TAU), v = rnd(0.2, 1) * sp, m = rnd(0.25, 0.6);
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: m, m, c });
  }
}
function hurt(d) {
  if (P.inv > 0 || G.mode !== 'play') return;
  P.s.hp -= d; P.inv = 0.6; G.shake = 9; sfx('hurt'); buzz(45);
  burst(P.x, P.y, '#ff4d6d', 14, 220);
  if (P.s.hp <= 0) gameOver();
}
function dash() {
  if (G.mode !== 'play' || P.dashCd > 0) return;
  P.dashT = 0.17; P.dashCd = P.s.dashMax; P.inv = Math.max(P.inv, 0.32); sfx('dash'); buzz(12);
}

/* ---------- Simulation ---------- */
function update(dt) {
  G.t += dt; G.shake = Math.max(0, G.shake - dt * 30);
  const s = P.s;
  // Spieler
  let ix = 0, iy = 0, far = Infinity, top = s.speed;
  if (Object.values(keys).some(Boolean)) stick.go = false;
  if (stick.on || stick.go) { // der Pfeil fliegt direkt zum Finger, nach kurzem Tippen bis zu dieser Stelle
    ix = clamp(stick.x + stick.gx, P.r, WORLD.w - P.r) - P.x; iy = clamp(stick.y + stick.gy, FIELD.t + P.r, FIELD.b - P.r) - P.y;
    far = Math.hypot(ix, iy); top = s.speed * FOLLOW;
    if (far > 1) { ix /= far; iy /= far; } else { ix = iy = 0; stick.go = false; }
  } else {
    ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    iy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
    const l = Math.hypot(ix, iy); if (l > 1) { ix /= l; iy /= l; }
  }
  const il = Math.hypot(ix, iy);
  if (il > 0.1 && P.dashT <= 0) { P.dx = ix / il; P.dy = iy / il; }
  if (P.dashT > 0) {
    P.dashT -= dt; P.x += P.dx * 1500 * dt; P.y += P.dy * 1500 * dt;
    parts.push({ x: P.x, y: P.y, vx: 0, vy: 0, t: 0.25, m: 0.25, c: '#46c8ff', z: 9 });
  } else { const go = Math.min(far, top * dt); P.x += ix * go; P.y += iy * go; }
  P.x = clamp(P.x, P.r, WORLD.w - P.r); P.y = clamp(P.y, FIELD.t + P.r, FIELD.b - P.r);
  P.inv -= dt; P.dashCd = Math.max(0, P.dashCd - dt); P.fire -= dt;
  s.hp = Math.min(s.maxHp, s.hp + s.regen * dt);

  // Automatisch auf das naechste Ziel schiessen
  let target = null, bd = s.range;
  for (const f of foes) { const d = Math.hypot(f.x - P.x, f.y - P.y) - f.r; if (d < bd) { bd = d; target = f; } }
  if (target) {
    P.a = Math.atan2(target.y - P.y, target.x - P.x);
    if (P.fire <= 0) {
      P.fire = 1 / s.rate; sfx('shoot');
      for (let i = 0; i < s.shots; i++) {
        const a = P.a + (i - (s.shots - 1) / 2) * 0.13;
        shots.push({ x: P.x + Math.cos(a) * 16, y: P.y + Math.sin(a) * 16, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, life: s.range / 560 + 0.15, p: s.pierce, hit: [] });
      }
    }
  } else if (il > 0.1) P.a = Math.atan2(P.dy, P.dx);

  // Wellen
  G.spawnT -= dt;
  if (G.bossPending && G.spawnT <= 0) { G.bossPending = false; addBoss(); }
  if (G.queue > 0 && G.spawnT <= 0 && foes.length + marks.length < 22) {
    G.queue--; mark(randomType()); G.spawnT = Math.max(0.24, 0.9 - G.wave * 0.035);
  }
  for (const m of marks) { m.t -= dt; if (m.t <= 0) addFoe(m.type, m.x, m.y); }
  marks = marks.filter(m => m.t > 0);

  // Gegner
  for (let i = 0; i < foes.length; i++) {
    const f = foes[i];
    if (f.dead) continue;
    f.flash -= dt; f.orb -= dt; f.cd -= dt;
    const dx = P.x - f.x, dy = P.y - f.y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
    let mx = dx / d, my = dy / d, sp = f.sp;
    if (f.type === 'boss') sp = bossAct(f, dt, a);
    else if (f.type === 'schuetze') {
      if (d < 190) { mx = -mx; my = -my; } else if (d < 260) sp = 0;
      if (f.cd <= 0 && d < 420) { f.cd = 2.3; bolt(f.x, f.y, a, 190, f.dmg, f.col); }
    } else if (f.type === 'flitzer') {
      const w = Math.sin(G.t * 5 + i) * 0.7, c = Math.cos(w), q = Math.sin(w), t = mx * c - my * q; my = mx * q + my * c; mx = t;
    } else if (f.type === 'bomber' && d < 34) { f.hp = 0; killFoe(f); continue; }
    if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; } else { f.x += mx * sp * dt; f.y += my * sp * dt; }
    f.x += f.kx * dt; f.y += f.ky * dt; f.kx *= 1 - 8 * dt; f.ky *= 1 - 8 * dt;
    f.a = f.type === 'jaeger' ? a : f.a + dt * 1.4;
    for (let j = i + 1; j < foes.length; j++) {
      const o = foes[j], ex = o.x - f.x, ey = o.y - f.y, m = f.r + o.r, q = ex * ex + ey * ey;
      if (q < m * m && q > 0.01 && f.type !== 'boss' && o.type !== 'boss') {
        const e = Math.sqrt(q), k = (m - e) / e * 0.25; f.x -= ex * k; f.y -= ey * k; o.x += ex * k; o.y += ey * k;
      }
    }
    f.x = clamp(f.x, f.r, WORLD.w - f.r); f.y = clamp(f.y, FIELD.t + f.r, FIELD.b - f.r);
    if (d < f.r + P.r - 2) hurt(f.dmg);
    if (G.mode !== 'play') return;
    for (let k = 0; k < s.orbit && f.orb <= 0; k++) {
      const oa = G.t * 3 + k * TAU / s.orbit;
      if (Math.hypot(P.x + Math.cos(oa) * 62 - f.x, P.y + Math.sin(oa) * 62 - f.y) < f.r + 11) { f.orb = 0.35; hitFoe(f, s.dmg * 0.9, false); }
    }
  }

  // Eigene Schuesse
  for (const b of shots) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    for (const f of foes) {
      if (f.dead || b.hit.includes(f)) continue;
      const r = f.r + 6, ex = f.x - b.x, ey = f.y - b.y;
      if (ex * ex + ey * ey < r * r) {
        const crit = Math.random() < s.crit;
        if (f.type !== 'boss' && f.type !== 'panzer') { f.kx += b.vx * 0.16; f.ky += b.vy * 0.16; }
        burst(b.x, b.y, f.col, 3, 120);
        hitFoe(f, s.dmg * (crit ? 2 : 1), crit); b.hit.push(f);
        if (b.p-- <= 0) { b.life = 0; break; }
      }
    }
  }
  // Gegnerische Schuesse
  for (const b of bolts) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) b.life = 0;
    else if (Math.hypot(b.x - P.x, b.y - P.y) < b.r + P.r - 3 && P.dashT <= 0) { b.life = 0; hurt(b.dmg); if (G.mode !== 'play') return; }
  }
  // Muenzen
  const done = !G.queue && !G.bossPending && !marks.length && !foes.some(f => !f.dead);
  for (const c of coins) {
    const dx = P.x - c.x, dy = P.y - c.y, d = Math.hypot(dx, dy) || 1;
    if (done || d < s.magnet) c.v = Math.min(900, c.v + 1500 * dt);
    if (c.v) { const m = Math.min(d, c.v * dt); c.x += dx / d * m; c.y += dy / d * m; }
    if (d < 20) { c.got = true; G.coins++; sfx('coin'); }
  }
  shots = shots.filter(b => b.life > 0); bolts = bolts.filter(b => b.life > 0);
  coins = coins.filter(c => !c.got); foes = foes.filter(f => !f.dead);
  effects(dt);
  if (done) { G.endT += dt; if (G.endT > 1.1) waveDone(); } else G.endT = 0;
}
function effects(dt) {
  for (const p of parts) { p.t -= dt; if (!p.ring) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; } }
  for (const t of texts) { t.t -= dt; t.y -= 38 * dt; }
  parts = parts.filter(p => p.t > 0); texts = texts.filter(t => t.t > 0);
}
function bossAct(f, dt, a) {
  const rage = f.hp < f.max * 0.4 ? 1.35 : 1, dmg = 11 * dmgScale(G.wave);
  if (!f.act) {
    if (f.cd > 0) return f.sp * rage;
    f.act = f.attacks[f.k++ % f.attacks.length]; f.tick = 0; f.n = 0; f.aim = a;
    f.actT = { ring: 1.5, fan: 1.5, charge: 1.35, spiral: 2.6, summon: 0.8 }[f.act];
    if (f.act === 'summon') for (let i = 0; i < 4; i++) mark(pick(['jaeger', 'flitzer']));
  }
  f.actT -= dt; f.tick -= dt * rage;
  if (f.act === 'ring' && f.tick <= 0) { f.tick = 0.65; const n = 14; f.n++; for (let i = 0; i < n; i++) bolt(f.x, f.y, (i + f.n * 0.5) * TAU / n, 150, dmg, f.col); }
  if (f.act === 'fan' && f.tick <= 0) { f.tick = 0.5; for (let i = -2; i <= 2; i++) bolt(f.x, f.y, a + i * 0.2, 215, dmg, f.col); }
  if (f.act === 'spiral' && f.tick <= 0) { f.tick = 0.1; f.n += 0.33; for (let i = 0; i < 3; i++) bolt(f.x, f.y, f.n + i * TAU / 3, 160, dmg, f.col); }
  if (f.act === 'charge') {
    if (f.actT > 0.7) f.aim = a; // erst zielen, dann stuermen
    else { f.vx = Math.cos(f.aim) * 470; f.vy = Math.sin(f.aim) * 470; }
  }
  if (f.actT <= 0) { f.act = null; f.cd = 1.5 / rage; delete f.vx; delete f.vy; }
  return 0;
}

/* ---------- Ablauf ---------- */
function waveDone() {
  G.mode = 'upgrade'; releaseStick();
  G.score += 50 * G.wave; P.s.hp = Math.min(P.s.maxHp, P.s.hp + P.s.maxHp * 0.12);
  const pool = UPGRADES.filter(u => (G.taken[u.id] || 0) < u.max), out = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.random() * pool.length | 0, 1)[0]);
  if (P.s.hp < P.s.maxHp * 0.4 || !out.length) out[Math.max(0, out.length - 1)] = HEAL;
  G.choices = out; sfx('up'); show('upgrade');
}
function choose(i) {
  const u = G.choices[i]; if (!u || G.mode !== 'upgrade') return;
  u.f(P.s); G.taken[u.id] = (G.taken[u.id] || 0) + 1; startWave(G.wave + 1);
}
function bank(n) { const c = Math.round(n * (1 + 0.1 * lvl('coin'))); save.coins += c; return c; }
function gameOver() {
  P.s.hp = 0; G.mode = 'over'; releaseStick(); burst(P.x, P.y, '#46c8ff', 50, 320); sfx('over'); buzz(200);
  G.earned = bank(G.coins); G.record = G.score > save.best;
  save.best = Math.max(save.best, G.score); save.bestWave = Math.max(save.bestWave, G.wave); save.run = null; store();
  if (quiet) show('over'); else setTimeout(() => { if (G.mode === 'over') show('over'); }, 900);
}
function pause() { if (G.mode === 'play') { G.mode = 'pause'; releaseStick(); show('pause'); } }

/* ---------- Oberflaeche ---------- */
let shown = 'menu';
const fmt = n => Math.round(n).toLocaleString(L('de-DE', 'en-US'));
const btn = (act, label, cls) => `<button class="btn ${cls || ''}" data-act="${act}">${label}</button>`;
function toggles() {
  const t = (k, l) => btn('t-' + k, l + (save[k] ? L(' an', ' on') : L(' aus', ' off')), save[k] ? '' : 'off');
  return `<div class="row">${t('sound', L('Ton', 'Sound'))}${t('music', L('Musik', 'Music'))}${t('vib', 'Vibration')}</div>`;
}
const coinsN = n => `${fmt(n)} ${L(n === 1 ? 'Münze' : 'Münzen', n === 1 ? 'coin' : 'coins')}`;
const SCREENS = {
  menu: () => `<h1>Glow<br><b>drom</b></h1><p>${save.best ? L(`Rekord: ${fmt(save.best)} Punkte, Welle ${save.bestWave}`, `Best: ${fmt(save.best)} points, wave ${save.bestWave}`) : L('Überlebe die Wellen. Werde stärker. Besiege die Bosse.', 'Survive the waves. Grow stronger. Beat the bosses.')}</p>
    ${save.run ? btn('continue', L('Fortsetzen ab Welle ', 'Continue from wave ') + save.run.wave, 'main') + btn('new', L('Neues Spiel', 'New Game')) : btn('new', L('Spielen', 'Play'), 'main')}
    ${btn('shop', `${L('Werkstatt', 'Workshop')} (${coinsN(save.coins)})`)}${toggles()}${btn('lang', L('English', 'Deutsch'), 'small')}`,
  upgrade: () => `<h2>${L(`Welle ${G.wave} geschafft`, `Wave ${G.wave} cleared`)}</h2><p>${L('Wähle eine Verbesserung.', 'Choose an upgrade.')}</p>` + G.choices.map((u, i) =>
    `<button class="card" style="--c:${u.c}" data-act="up-${i}"><strong>${name(u)}<em>${u === HEAL ? '' : `${L('Stufe', 'Level')} ${(G.taken[u.id] || 0) + 1}`}</em></strong><span>${info(u)}</span></button>`).join(''),
  pause: () => `<h2>${L('Pause', 'Paused')}</h2><p>${L('Welle', 'Wave')} ${G.wave}, ${fmt(G.score)} ${L('Punkte', 'points')}</p>${btn('resume', L('Weiterspielen', 'Resume'), 'main')}${toggles()}${btn('menu', L('Zum Hauptmenü', 'Main Menu'))}<p>${L('Du kannst später am Anfang dieser Welle weitermachen.', 'You can continue later from the start of this wave.')}</p>`,
  over: () => `<h2>${L('Zerstört in Welle', 'Destroyed in wave')} ${G.wave}</h2>${G.record ? `<div class="new">${L('Neuer Rekord!', 'New record!')}</div>` : ''}
    <div class="stats"><span>${L('Punkte', 'Score')}</span><b>${fmt(G.score)}</b><span>${L('Rekord', 'Best')}</span><b>${fmt(save.best)}</b><span>${L('Münzen verdient', 'Coins earned')}</span><b>${fmt(G.earned)}</b></div>
    ${btn('new', L('Nochmal spielen', 'Play Again'), 'main')}${btn('shop', `${L('Werkstatt', 'Workshop')} (${coinsN(save.coins)})`)}${btn('menu', L('Hauptmenü', 'Main Menu'))}`,
  shop: () => `<h2>${L('Werkstatt', 'Workshop')}</h2><p>${coinsN(save.coins)}. ${L('Käufe gelten dauerhaft ab dem nächsten neuen Spiel.', 'Upgrades are permanent and apply from your next new game.')}</p>` + SHOP.map(i => {
    const l = lvl(i.id), m = l >= SHOPMAX, c = shopCost(i);
    return `<button class="card ${m || c > save.coins ? 'off' : ''}" data-act="buy-${i.id}"><strong>${name(i)}<em>${m ? L('Voll ausgebaut', 'Maxed out') : coinsN(c)}</em></strong><span>${info(i)} (${L(`Stufe ${l} von`, `level ${l} of`)} ${SHOPMAX})</span></button>`;
  }).join('') + btn('menu', L('Zurück', 'Back'))
};
function show(id) {
  shown = id;
  $('screen').hidden = !id;
  $('hud').hidden = id === 'menu' || id === 'shop' || id === 'over';
  if (id) { $('panel').innerHTML = SCREENS[id](); $('screen').scrollTop = 0; }
}
function act(a) {
  audioOn(); if (a !== 'pause') sfx('tap');
  if (a === 'new') { if (save.run) { bank(save.run.coins); save.run = null; } begin(null); }
  else if (a === 'continue') begin(save.run);
  else if (a === 'pause') pause();
  else if (a === 'resume') { G.mode = 'play'; show(null); }
  else if (a === 'menu') { G.mode = 'menu'; clearField(); show('menu'); }
  else if (a === 'shop') { G.mode = 'menu'; clearField(); show('shop'); }
  else if (a === 'lang') { save.lang = L('en', 'de'); store(); setLang(); show(shown); }
  else if (a.startsWith('up-')) choose(+a.slice(3));
  else if (a.startsWith('t-')) { const k = a.slice(2); save[k] = !save[k]; store(); show(shown); }
  else if (a.startsWith('buy-')) {
    const i = SHOP.find(x => x.id === a.slice(4)), c = shopCost(i);
    if (lvl(i.id) < SHOPMAX && save.coins >= c) { save.coins -= c; save.shop[i.id] = lvl(i.id) + 1; store(); show('shop'); }
  }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });
// Zurueck-Taste von Android: true = im Spiel behandelt, false = App verlassen
window.onNativeBack = () => {
  if (G.mode === 'play') { pause(); return true; }
  if (G.mode === 'pause') { act('resume'); return true; }
  if (G.mode === 'upgrade') return true;
  if (shown === 'shop' || shown === 'over') { act('menu'); return true; }
  return false;
};

/* ---------- Eingabe ---------- */
const stick = { on: false, go: false, id: -1, x: 0, y: 0, gx: 0, gy: 0 }, keys = {}, FOLLOW = 6;
function releaseStick() { stick.on = stick.go = false; stick.id = -1; }
function aim(e) { stick.x = e.clientX / S; stick.y = e.clientY / S; }
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); audioOn();
  if (G.mode !== 'play') return;
  if (stick.on) { dash(); return; } // zweiter Finger = Dash
  stick.on = true; stick.id = e.pointerId; aim(e);
  // Wer den Pfeil selbst anfasst, haelt ihn genau dort fest. Sonst fliegt er zum Finger
  const gx = P.x - stick.x, gy = P.y - stick.y, near = Math.hypot(gx, gy) < 70;
  stick.gx = near ? gx : 0; stick.gy = near ? gy : 0;
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
});
cv.addEventListener('pointermove', e => { if (e.pointerId === stick.id) aim(e); });
const lift = e => { if (e.pointerId === stick.id) { releaseStick(); stick.go = G.mode === 'play'; } };
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
$('dashBtn').addEventListener('pointerdown', e => { e.preventDefault(); dash(); });
addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; if (G.mode === 'play' && /^( |Arrow.*)$/.test(e.key)) e.preventDefault(); if (e.key === ' ' && !e.repeat) dash(); if (G.mode === 'upgrade' && /^[1-3]$/.test(e.key)) choose(e.key - 1); if (e.key === 'Escape') window.onNativeBack(); });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); if (ac) ac.suspend(); } else if (ac) ac.resume();
});

/* ---------- Zeichnen ---------- */
let W = 0, H = 0, S = 1, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = cv.clientWidth || innerWidth; H = cv.clientHeight || innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  S = Math.min(W, H) / (W > H && H >= 480 ? 660 : VIEW); // am PC im Querformat etwas mehr Platz nach oben und unten
  WORLD.w = W / S; WORLD.h = H / S; measure();
}
function measure() {
  const hudEl = $('hud'), top = hudEl.hidden ? 0 : hudEl.querySelector('.top').getBoundingClientRect().bottom + (G.wave % 5 ? 4 : 40);
  const low = hudEl.hidden ? 0 : Math.max(0, parseFloat(getComputedStyle(hudEl).paddingBottom) - 14);
  FIELD.t = top / S; FIELD.b = (H - low) / S;
  if (P) { P.x = clamp(P.x, P.r, WORLD.w - P.r); P.y = clamp(P.y, FIELD.t + P.r, FIELD.b - P.r); }
  for (const c of coins) { c.x = clamp(c.x, 0, WORLD.w); c.y = clamp(c.y, FIELD.t, FIELD.b); }
  for (const k of marks) { k.x = clamp(k.x, 30, WORLD.w - 30); k.y = clamp(k.y, FIELD.t + 30, FIELD.b - 30); }
}
addEventListener('resize', resize); resize();
const glows = {};
function glow(c, x, y, r) {
  let g = glows[c];
  if (!g) {
    g = glows[c] = document.createElement('canvas'); g.width = g.height = 64;
    const k = g.getContext('2d'), q = k.createRadialGradient(32, 32, 2, 32, 32, 32);
    q.addColorStop(0, c + '88'); q.addColorStop(1, c + '00'); k.fillStyle = q; k.fillRect(0, 0, 64, 64);
  }
  ctx.drawImage(g, x - r, y - r, r * 2, r * 2);
}
function poly(x, y, r, n, a) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const t = a + i * TAU / n; ctx.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r); }
  ctx.closePath();
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#12102b'; ctx.fillRect(0, 0, W, H);
  const paused = G.mode === 'pause';
  const sx = paused ? 0 : rnd(-1, 1) * G.shake, sy = paused ? 0 : rnd(-1, 1) * G.shake;
  ctx.save(); ctx.scale(S, S); ctx.translate(sx, sy);
  ctx.strokeStyle = '#221d4d'; ctx.lineWidth = 1; ctx.beginPath();
  // Das Gitter laeuft ueber den Bildschirm hinaus, damit auch beim Wackeln kein Rand zu sehen ist
  for (let x = WORLD.w / 2 % 50 - 50; x < WORLD.w + 50; x += 50) { ctx.moveTo(x, -50); ctx.lineTo(x, WORLD.h + 50); }
  for (let y = WORLD.h / 2 % 50 - 50; y < WORLD.h + 50; y += 50) { ctx.moveTo(-50, y); ctx.lineTo(WORLD.w + 50, y); }
  ctx.stroke();

  for (const k of marks) {
    ctx.strokeStyle = TYPES[k.type].col; ctx.lineWidth = 2; ctx.globalAlpha = 0.4 + 0.5 * Math.abs(Math.sin(k.t * 12));
    ctx.beginPath(); ctx.arc(k.x, k.y, 8 + k.t * 22, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const c of coins) { glow('#ffd166', c.x, c.y, 15); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(c.x, c.y, 5, 0, TAU); ctx.fill(); }
  for (const f of foes) {
    glow(f.col, f.x, f.y, f.r * 2.1);
    if (f.act === 'charge' && f.vx === undefined) {
      ctx.strokeStyle = '#ff4d6d88'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + Math.cos(f.aim) * 330, f.y + Math.sin(f.aim) * 330); ctx.stroke();
    }
    poly(f.x, f.y, f.r, f.sides, f.a);
    ctx.fillStyle = f.flash > 0 ? '#ffffff' : '#1b1842'; ctx.fill(); ctx.strokeStyle = f.col; ctx.lineWidth = 3; ctx.stroke();
    if (f.type === 'boss') { poly(f.x, f.y, f.r * 0.5, f.sides, -f.a * 2); ctx.stroke(); }
    else if (f.hp < f.max && f.r > 15) { ctx.fillStyle = f.col; ctx.fillRect(f.x - f.r, f.y - f.r - 9, f.r * 2 * Math.max(0, f.hp / f.max), 3); }
  }
  ctx.strokeStyle = '#bdf0ff'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath();
  for (const b of shots) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); }
  ctx.stroke();
  for (const b of bolts) {
    glow(b.col, b.x, b.y, 15); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, TAU); ctx.fill();
    ctx.strokeStyle = b.col; ctx.lineWidth = 2.5; ctx.stroke();
  }
  if (P && G.mode !== 'menu' && P.s.hp > 0) {
    glow('#46c8ff', P.x, P.y, 36);
    for (let k = 0; k < P.s.orbit; k++) {
      const a = G.t * 3 + k * TAU / P.s.orbit;
      poly(P.x + Math.cos(a) * 62, P.y + Math.sin(a) * 62, 10, 3, a * 3); ctx.fillStyle = '#b388ff'; ctx.fill();
    }
    ctx.globalAlpha = P.inv > 0 && Math.sin(G.t * 45) > 0 ? 0.35 : 1;
    ctx.save(); ctx.translate(P.x, P.y); ctx.rotate(P.a);
    ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-12, 12); ctx.lineTo(-6, 0); ctx.lineTo(-12, -12); ctx.closePath();
    ctx.fillStyle = '#46c8ff'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1;
  }
  for (const p of parts) {
    ctx.globalAlpha = clamp(p.t / p.m, 0, 1);
    if (p.ring) { ctx.strokeStyle = p.c; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - p.t / p.m * 0.7), 0, TAU); ctx.stroke(); }
    else { const z = p.z || 4; ctx.fillStyle = p.c; ctx.fillRect(p.x - z / 2, p.y - z / 2, z, z); }
  }
  ctx.textAlign = 'center';
  for (const t of texts) { ctx.globalAlpha = clamp(t.t * 3, 0, 1); ctx.fillStyle = t.c; ctx.font = `700 ${t.z}px system-ui,sans-serif`; ctx.fillText(t.s, t.x, t.y); }
  ctx.globalAlpha = 1; ctx.restore();
}
const hudCache = {};
function hudSet(k, v, fn) { if (hudCache[k] !== v) { hudCache[k] = v; fn(v); } }
const hpI = document.querySelector('#hpBar i'), bossI = document.querySelector('#bossBox i');
function hud() {
  if (!P || $('hud').hidden) return;
  const h = Math.round(clamp(P.s.hp / P.s.maxHp, 0, 1) * 100);
  hudSet('hp', h, v => { hpI.style.width = v + '%'; $('hpBar').classList.toggle('low', v < 30); });
  hudSet('w', L('Welle ', 'Wave ') + G.wave, v => $('hWave').textContent = v);
  hudSet('s', fmt(G.score), v => $('hScore').textContent = v);
  hudSet('c', '● ' + G.coins, v => $('hCoins').textContent = v);
  hudSet('d', Math.round((1 - P.dashCd / P.s.dashMax) * 100), v => $('dashBtn').style.setProperty('--p', v + '%'));
  hudSet('b', G.boss ? name(G.boss.b) : '', v => { $('bossBox').hidden = !v; $('bossName').textContent = v; });
  if (G.boss) hudSet('bh', Math.ceil(G.boss.hp / G.boss.max * 100), v => bossI.style.width = v + '%');
}
let last = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - last) / 1000, 0, 1 / 20); last = t;
  if (quiet) return;
  if (G.mode === 'play') { // in zwei Schritten, falls das Bild ruckelt
    const n = dt > 1 / 45 ? 2 : 1;
    for (let i = 0; i < n && G.mode === 'play'; i++) update(dt / n);
  } else if (G.mode === 'over') { effects(dt); G.shake = Math.max(0, G.shake - dt * 30); }
  draw(); hud();
}
setLang(); show('menu'); requestAnimationFrame(frame);

// Zugriff fuer automatische Tests
window.__arena = { WORLD, FIELD, G, save, stick, update, draw, begin, choose, dash, act, startWave, clear() { shots = []; bolts = []; parts = []; coins = []; marks = []; texts = []; },
  get P() { return P; }, get foes() { return foes; }, get bolts() { return bolts; }, get marks() { return marks; }, set quiet(v) { quiet = v; } };
})();
