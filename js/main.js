// Steuerung: Menü, Lobby, Netzwerk, Animationen und HUD
import { World } from './scene.js';
import { TILES, GROUPS, TOKENS, COLORS, groupTiles } from './board.js';
import { createGame, addPlayer, startGame, applyAction, removePlayer, rentFor, netWorth, canBuild, canSell, canMortgage, unmortgageCost, ownsGroup } from './game.js';
import { botDecide, BOT_NAMES } from './bot.js';
import { HostNet, ClientNet, randomCode } from './net.js';
import { sfx, startMusic, toggleMusic, toggleMute, isMuted, isMusicOn, unlockAudio } from './audio.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const emoji = (id) => TOKENS.find(t => t.id === id)?.emoji || '❓';
const fmt = (n) => Math.round(n).toLocaleString('de-DE') + ' €';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));
const DEBUG = new URLSearchParams(location.search).has('debug');
const EMOTES = ['😂', '🔥', '🤑', '💸', '😭', '😡', '🎉', '👀'];

const MAX_PLAYERS = 100; // praktisch unbegrenzt (Schutz gegen Spam)

// Figur + Farbe wählen; nach den 8 Grundfarben werden neue Farben erzeugt
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12; const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
function pickLook(g, wantT, wantC) {
  const count = (key, v) => g.players.filter(p => p[key] === v).length;
  const usedC = new Set(g.players.map(p => p.color));
  const token = wantT && TOKENS.some(t => t.id === wantT) && !count('token', wantT) ? wantT
    : [...TOKENS].sort((a, b) => count('token', a.id) - count('token', b.id))[0].id;
  let color = wantC && COLORS.includes(wantC) && !usedC.has(wantC) ? wantC : COLORS.find(c => !usedC.has(c));
  for (let i = g.players.length; !color; i++) { const c = hslHex((i * 137.5) % 360, 90, 55 + (i % 3) * 8); if (!usedC.has(c)) color = c; }
  return { token, color };
}

// ---------- Profil ----------
function loadProfile() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('ct_profile') || '{}'); } catch (e) { /* */ }
  // pro Tab eine eigene ID (bleibt beim Neuladen erhalten -> automatisches Wiederbeitreten)
  p.clientId = sessionStorage.getItem('ct_cid') || Math.random().toString(36).slice(2, 12);
  sessionStorage.setItem('ct_cid', p.clientId);
  p.token = p.token || TOKENS[Math.floor(Math.random() * TOKENS.length)].id;
  p.color = p.color || COLORS[Math.floor(Math.random() * COLORS.length)];
  p.name = p.name || '';
  return p;
}
const saveProfile = () => localStorage.setItem('ct_profile', JSON.stringify({ name: S.me.name, token: S.me.token, color: S.me.color, clientId: S.me.clientId }));

const S = {
  mode: null, game: null, view: null, myPid: null, code: null, net: null,
  conns: new Map(), disc: new Map(), queue: [], busy: false, pendingAct: false,
  me: loadProfile(), shownMoney: {}, modalKind: null, nextAutoAt: 0, lastLogLen: 0,
};

let world;
try { world = new World($('#world')); }
catch (e) { document.body.insertAdjacentHTML('beforeend', '<div class="screen"><div class="menu-card glass"><h2>😢 WebGL fehlt</h2><p>Dein Browser unterstützt kein 3D. Probier Chrome, Edge oder Firefox.</p></div></div>'); throw e; }
world.controls.autoRotate = true; world.controls.autoRotateSpeed = 0.6; world.follow = false;
world.onTileClick = (i) => { sfx.click(); showTile(i); };

// ---------- Effekte ----------
function toast(text) {
  const d = document.createElement('div'); d.textContent = text; $('#toast').appendChild(d);
  setTimeout(() => d.remove(), 3000);
}
let bannerEl = null;
function banner(text, sub = '', a = '#ffd23d', b = '#ff3d9a', rays = false) {
  bannerEl?.remove();
  const d = document.createElement('div'); d.className = 'banner'; d.style.setProperty('--a', a); d.style.setProperty('--b', b);
  d.innerHTML = `<div class="t">${esc(text)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}`;
  if (rays) { const r = document.createElement('div'); r.className = 'rays'; $('#fx').appendChild(r); setTimeout(() => r.remove(), 2300); }
  $('#fx').appendChild(d); bannerEl = d; setTimeout(() => d.remove(), 1950);
}
function flash(color = '#fff') { const d = document.createElement('div'); d.className = 'flash'; d.style.background = color; $('#fx').appendChild(d); setTimeout(() => d.remove(), 520); }
function floatAt(pid, text, cls) {
  const v = world.tokenPos(pid); v.y += 1.1;
  const p = world.toScreen(v); if (!p.visible) return;
  const d = document.createElement('div'); d.className = 'float ' + cls; d.textContent = text;
  d.style.left = p.x + (Math.random() - 0.5) * 30 + 'px'; d.style.top = p.y + 'px';
  $('#fx').appendChild(d); setTimeout(() => d.remove(), 2300);
}
const P = (id, g = S.view || S.game) => g?.players.find(p => p.id === id);

// Eigene Dialoge statt prompt()/confirm() (funktionieren überall, auch eingebettet)
function dialog(text, { input = false, value = '', ok = 'OK', cancel = 'Abbrechen' } = {}) {
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'dlg';
    d.innerHTML = `<div class="glass"><h3>${esc(text)}</h3>${input ? `<input maxlength="200" value="${esc(value)}">` : ''}<div class="modal-buttons"><button class="btn pink" data-ok>${esc(ok)}</button>${cancel ? `<button class="btn ghost" data-no>${esc(cancel)}</button>` : ''}</div></div>`;
    document.body.appendChild(d);
    const inp = d.querySelector('input'); if (inp) { inp.focus(); inp.select(); }
    const done = (v) => { d.remove(); res(v); };
    d.querySelector('[data-ok]').onclick = () => done(input ? inp.value : true);
    d.querySelector('[data-no]')?.addEventListener('click', () => done(input ? null : false));
    inp?.addEventListener('keydown', e => { if (e.key === 'Enter') done(inp.value); });
  });
}

// ---------- Menü ----------
function setupMenu() {
  $('#nameInput').value = S.me.name;
  const tp = $('#tokenPick'), cp = $('#colorPick');
  TOKENS.forEach(t => { const b = document.createElement('button'); b.textContent = t.emoji; b.title = t.label; b.onclick = () => { S.me.token = t.id; sfx.pop(); paint(); }; b.dataset.id = t.id; tp.appendChild(b); });
  COLORS.forEach(c => { const b = document.createElement('button'); b.style.background = c; b.dataset.id = c; b.onclick = () => { S.me.color = c; sfx.pop(); paint(); }; cp.appendChild(b); });
  const paint = () => {
    tp.querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.id === S.me.token));
    cp.querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.id === S.me.color));
  };
  paint();
  const room = new URLSearchParams(location.search).get('room');
  if (room) { $('#codeInput').value = room.toUpperCase(); $('#btnJoin').classList.add('pulse'); }
  const readName = () => {
    let n = $('#nameInput').value.trim();
    if (!n) { n = ['Geldhai', 'Baulöwe', 'Miet-Mogul', 'Immo-King', 'Tycoon'][Math.floor(Math.random() * 5)] + Math.floor(Math.random() * 99); $('#nameInput').value = n; }
    S.me.name = n; saveProfile(); unlockAudio(); if (isMusicOn()) startMusic();
  };
  $('#btnHost').onclick = () => { readName(); sfx.click(); hostInit('host'); };
  $('#btnLocal').onclick = () => { readName(); sfx.click(); hostInit('local'); };
  $('#btnJoin').onclick = () => {
    const code = $('#codeInput').value.trim().toUpperCase();
    if (code.length !== 5) { toast('Gib den 5-stelligen Raumcode ein'); sfx.fail(); return; }
    readName(); sfx.click(); joinGame(code);
  };
  $('#codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnJoin').click(); });
  if (!window.RTCPeerConnection || !window.Peer || window.self !== window.top) {
    $('#onlineHint').classList.remove('hidden');
  }
  const save = loadSave();
  if (save) { $('#btnResume').classList.remove('hidden'); $('#btnResume').textContent = `↩️ Letztes Spiel fortsetzen (${save.mode === 'host' ? 'Online ' + save.code : 'Lokal'}, Runde ${save.game.round})`; }
  $('#btnResume').onclick = () => { readName(); resumeGame(save); };
  $('#btnHelp').onclick = showRules; $('#btnHelp2').onclick = showRules;
}

// ---------- Speichern (Host) ----------
function saveGame() {
  if (!S.game || S.game.phase !== 'playing' || S.mode === 'client') { if (S.game?.phase === 'over') localStorage.removeItem('ct_save'); return; }
  try { localStorage.setItem('ct_save', JSON.stringify({ mode: S.mode, code: S.code, myPid: S.myPid, game: S.game, at: Date.now() })); } catch (e) { /* */ }
}
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem('ct_save')); if (s && s.game && Date.now() - s.at < 1000 * 60 * 60 * 24 * 3) return s; } catch (e) { /* */ }
  return null;
}

// ---------- Host / Lokal ----------
function hostInit(mode) {
  S.mode = mode; S.game = createGame(); S.code = mode === 'host' ? randomCode() : null;
  const p = addPlayer(S.game, { id: 'h_' + S.me.clientId, name: S.me.name, color: S.me.color, token: S.me.token });
  S.myPid = p.id;
  showLobby();
  if (mode === 'host') startHostNet();
  pushState([]);
}
function resumeGame(save) {
  S.mode = save.mode; S.game = save.game; S.code = save.code; S.myPid = save.myPid;
  S.game.players.forEach(p => { if (!p.isBot && p.id !== S.myPid && S.mode === 'host') { p.connected = false; S.disc.set(p.id, Date.now()); } });
  hideScreens(); showHud();
  if (S.mode === 'host') startHostNet();
  pushState([{ t: 'resume' }]);
}
function startHostNet() {
  setNetStatus('Verbinde mit Multiplayer-Servern…');
  S.net = new HostNet(S.code, {
    onOpen: () => sfx.coin(),
    onStatus: ({ p2p, relay }) => {
      if (!p2p && !relay) setNetStatus('🔴 Keine Verbindung zu den Multiplayer-Servern. Internet prüfen!');
      else setNetStatus(`🟢 Online! Freunde können von überall beitreten (Direkt ${p2p ? '✅' : '❌'} · Relay ${relay ? '✅' : '❌'})`);
    },
    onError: (e) => { console.warn(e); setNetStatus('🔴 Keine Verbindung zum Internet / Multiplayer-Server.'); },
    onMessage: hostMessage,
    onLeave: (cid) => {
      const pid = S.conns.get(cid); S.conns.delete(cid);
      if (!pid) return;
      if ([...S.conns.values()].includes(pid)) return; // noch anders verbunden
      const p = P(pid, S.game); if (!p) return;
      if (S.game.phase === 'lobby') { removePlayer(S.game, pid); pushState([]); }
      else { p.connected = false; S.disc.set(pid, Date.now()); pushState([{ t: 'leave', p: pid }]); }
    },
  });
}
function hostMessage(cid, m) {
  if (!m || typeof m !== 'object') return;
  const g = S.game;
  if (m.type === 'hello') {
    const pid = 'c_' + String(m.clientId || cid).replace(/[^a-z0-9]/gi, '').slice(0, 20);
    let p = P(pid, g);
    if (!p) {
      if (g.phase === 'over') return S.net.send(cid, { type: 'error', msg: 'Das Spiel ist schon vorbei 😢', fatal: true });
      if (g.players.length >= MAX_PLAYERS) return S.net.send(cid, { type: 'error', msg: `Der Raum ist voll (${MAX_PLAYERS} Spieler).`, fatal: true });
      const { token, color } = pickLook(g, m.token, m.color);
      p = addPlayer(g, { id: pid, name: String(m.name || 'Gast').slice(0, 16), token, color });
      if (!p) return;
      sfx.pop();
      if (g.phase === 'playing') { toast(`🟢 ${p.name} steigt ins laufende Spiel ein!`); }
    }
    p.connected = true; S.disc.delete(pid);
    S.conns.set(cid, pid);
    S.net.send(cid, { type: 'welcome', pid, code: S.code });
    pushState([{ t: 'join', p: pid }]);
    return;
  }
  const pid = S.conns.get(cid); if (!pid) return;
  if (m.type === 'action' && m.a && typeof m.a.type === 'string') { delete m.a.cheat; hostApply(pid, m.a); }
  else if (m.type === 'chat') relayChat(pid, String(m.text || '').slice(0, 120));
  else if (m.type === 'emote' && EMOTES.includes(m.e)) relayEmote(pid, m.e);
}
function relayChat(pid, text) { if (!text.trim()) return; const msg = { type: 'chat', pid, text }; S.net?.broadcast(msg); onChat(msg); }
function relayEmote(pid, e) { const msg = { type: 'emote', pid, e }; S.net?.broadcast(msg); onEmote(msg); }

function pushState(events) {
  saveGame();
  const snap = clone(S.game);
  S.net?.broadcast?.({ type: 'state', game: snap, events });
  enqueue(snap, events);
  scheduleAuto(events);
}
function hostApply(pid, a) {
  const res = applyAction(S.game, pid, a);
  if (!res.ok) {
    if (isLocalPid(pid)) { toast('⛔ ' + res.error); sfx.fail(); S.pendingAct = false; renderHUD(); }
    else for (const [cid, p] of S.conns) if (p === pid) S.net.send(cid, { type: 'error', msg: res.error });
    return;
  }
  pushState(res.events);
}
const isLocalPid = (pid) => S.mode === 'local' || pid === S.myPid;

// --- Bots & Autopilot für Spieler ohne Verbindung ---
function estimate(events) {
  let ms = 0;
  events.forEach(e => {
    ms += { dice: 1500, card: 2900, buy: 700, build: 800, potWin: 1600, jail: 900, bankrupt: 1600, passGo: 300, pay: 250, tradeDone: 500, turn: 400 }[e.t] || 30;
    if (e.t === 'move') ms += e.direct || e.steps === 0 ? 1100 : Math.abs(e.steps) * (Math.abs(e.steps) > 8 ? 175 : 215) + 300;
  });
  return Math.min(ms, 12000);
}
const isAuto = (p) => p.isBot || (S.mode === 'host' && !p.connected && Date.now() - (S.disc.get(p.id) || 0) > 20000);
function scheduleAuto(events = []) {
  if (S.mode === 'client') return;
  S.nextAutoAt = Date.now() + estimate(events) + 650 + Math.random() * 300;
}
function runAuto() {
  const g = S.game;
  if (!g || g.phase !== 'playing' || Date.now() < S.nextAutoAt) return;
  const order = [
    ...g.players.filter(p => !p.bankrupt && p.money < 0),
    ...(g.trade ? [P(g.trade.to, g)] : []),
    g.players[g.turn],
  ];
  for (const p of order) {
    if (!p || p.bankrupt || !isAuto(p)) continue;
    const a = botDecide(g, p.id);
    if (a) { S.nextAutoAt = Infinity; hostApply(p.id, a); if (S.nextAutoAt === Infinity) S.nextAutoAt = Date.now() + 800; return; }
  }
}
setInterval(runAuto, 250);

// ---------- Client ----------
let reconnectTries = 0;
function joinGame(code) {
  S.mode = 'client'; S.code = code;
  showLobby(); setNetStatus('Verbinde mit Raum ' + code + '…');
  connectClient();
}
function connectClient() {
  S.net?.destroy?.();
  S.net = new ClientNet(S.code, {
    onOpen: (mode) => { reconnectTries = 0; S.via = mode === 'relay' ? 'Relay' : 'Direkt'; S.net.send({ type: 'hello', clientId: S.me.clientId, name: S.me.name, token: S.me.token, color: S.me.color }); },
    onError: (e) => {
      console.warn(e);
      if (e.type === 'peer-unavailable') { if (S.view) return retryClient(); sessionStorage.removeItem('ct_room'); setNetStatus('🔴 Raum ' + S.code + ' nicht gefunden. Code richtig?'); toast('Raum nicht gefunden 🤔'); }
      else if (e.type === 'timeout') { setNetStatus('🔴 Zeitüberschreitung. Evtl. blockiert ein Netzwerk die Verbindung.'); retryClient(); }
      else setNetStatus('🔴 Verbindungsfehler: ' + (e.type || e.message || e));
    },
    onMessage: clientMessage,
    onClose: () => { toast('⚠️ Verbindung zum Host verloren – verbinde neu…'); retryClient(); },
  });
}
function retryClient() {
  if (reconnectTries++ > 12) { toast('Host nicht mehr erreichbar 😢'); return; }
  setTimeout(connectClient, 2500);
}
function clientMessage(m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'welcome') { S.myPid = m.pid; sessionStorage.setItem('ct_room', m.code); setNetStatus('🟢 Verbunden mit Raum ' + m.code + ' (' + (S.via || 'Direkt') + ')'); sfx.coin(); }
  else if (m.type === 'state') enqueue(m.game, m.events || []);
  else if (m.type === 'error') { toast('⛔ ' + m.msg); sfx.fail(); S.pendingAct = false; renderHUD(); if (m.fatal) { sessionStorage.removeItem('ct_room'); S.net.destroy(); setNetStatus('🔴 ' + m.msg); } }
  else if (m.type === 'chat') onChat(m);
  else if (m.type === 'emote') onEmote(m);
}

// ---------- Aktionen senden ----------
function act(a, pid) {
  sfx.click();
  S.pendingAct = true; $('#actions').innerHTML = '';
  if (S.mode === 'client') S.net.send({ type: 'action', a });
  else hostApply(pid, a);
}
const curPlayer = (g = S.view) => g.players[g.turn];
const isMine = (pid) => { const p = P(pid); if (!p) return false; return S.mode === 'local' ? !p.isBot : pid === S.myPid; };
// Spieler, dessen Sicht (Besitz-Tab etc.) gerade gezeigt wird
function focusPid() {
  const g = S.view; if (!g) return S.myPid;
  if (S.mode !== 'local') return S.myPid;
  const c = curPlayer(g); if (!c.isBot) return c.id;
  return g.players.find(p => !p.isBot)?.id;
}

// ---------- Animationswarteschlange ----------
function enqueue(game, events) {
  S.queue.push({ game, events });
  if (!S.busy) processQueue();
}
async function processQueue() {
  S.busy = true;
  while (S.queue.length) {
    const item = S.queue.shift();
    const fast = document.hidden || S.queue.length > 2;
    if (item.game.phase !== 'lobby') {
      if (!S.view || S.view.phase === 'lobby') { hideScreens(); showHud(); }
      world.syncPlayers(item.game.players, false);
      try { for (const e of item.events) await playEvent(e, item.game, fast); } catch (err) { console.error(err); }
    }
    applyView(item.game);
  }
  S.busy = false;
}

async function playEvent(e, g, fast) {
  const p = e.p ? P(e.p, g) : null;
  const name = p?.name || '';
  const mine = p && isMine(p.id);
  switch (e.t) {
    case 'dice': {
      world.setActive(e.p);
      if (fast) return;
      sfx.dice();
      await world.rollDice(e.d);
      const sum = e.d[0] + e.d[1];
      if (e.dbl) { sfx.doubles(); banner('PASCH!', `${e.d[0]} + ${e.d[1]} = ${sum} – nochmal würfeln!`, '#2ee6ff', '#ff3d9a', true); world.confetti(world.tokenPos(e.p), 80); }
      else banner(String(sum), `${e.d[0]} + ${e.d[1]}`, '#ffffff', '#2ee6ff');
      await sleep(250);
      return;
    }
    case 'move':
      if (fast) return;
      await world.moveToken(e.p, e.from, e.to, e.steps, e.direct, (s) => sfx.step(s));
      return;
    case 'passGo':
      if (fast) return;
      sfx.cash(6); world.coinBurst(world.tokenPos(e.p), 25);
      banner('+200 €', `${name} kassiert START-Geld!`, '#3dff8a', '#ffd23d');
      return;
    case 'money':
      if (fast) return;
      floatAt(e.p, (e.delta > 0 ? '+' : '−') + fmt(Math.abs(e.delta)), e.delta > 0 ? 'plus' : 'minus');
      if (e.delta > 0 && e.reason !== 'START') sfx.coin();
      return;
    case 'pay': {
      if (fast) return;
      const from = world.tokenPos(e.from), to = world.tokenPos(e.to);
      world.coinBurst(from, Math.max(8, Math.min(60, Math.round(e.amount / 12))), to.setY(to.y + 0.4));
      sfx.pay();
      if (e.amount >= 200) { world.shake(0.35); flash('#ff3d5a'); banner('AUTSCH! −' + fmt(e.amount), `${P(e.from, g).name} ➜ ${P(e.to, g).name}`, '#ff3d5a', '#ff9a1f'); }
      await sleep(300);
      return;
    }
    case 'rent':
      if (fast) return;
      if (e.amount < 200) banner('MIETE −' + fmt(e.amount), `${name} zahlt an ${P(e.owner, g).name}`, '#ff9a1f', '#ff3d5a');
      await sleep(400);
      return;
    case 'buy': {
      const t = TILES[e.tile], col = t.group ? GROUPS[t.group].color : '#2ee6ff';
      world.syncProps(g.props, g.players);
      if (fast) return;
      sfx.buy(); world.confetti(world.tileCenter(e.tile), 120, [col, p.color, '#ffffff']);
      if (e.set) {
        await sleep(200); sfx.jackpot(); flash(col);
        banner('SET KOMPLETT! 🔥', `${name} besitzt ganz ${GROUPS[t.group].name} – Miete ×2!`, col, '#ffd23d', true);
        groupTiles(t.group).forEach((i, k) => setTimeout(() => world.firework(world.tileCenter(i, 3 + k)), k * 250));
        await sleep(1200);
      } else banner('GEKAUFT! 🏙️', `${name} besitzt jetzt ${t.name}`, col, '#ffffff');
      await sleep(600);
      return;
    }
    case 'build': {
      const pr = P(e.p, g);
      world.setBuildings(e.tile, e.houses, pr.color, !fast && !e.sold);
      if (fast || e.sold) return;
      sfx.build();
      if (e.houses === 5) { world.shake(0.2); banner('MEGA-TOWER! 🏆', `${name} in ${TILES[e.tile].name}`, '#ffd23d', '#fff4a8', true); await sleep(700); }
      else floatAt(e.p, '🏗️ Tower ' + e.houses, 'plus');
      await sleep(350);
      return;
    }
    case 'mortgage': world.syncProps(g.props, g.players); return;
    case 'card': {
      if (fast) return;
      sfx.card();
      await showCard(e.deck, e.text, mine ? 3200 : 2600);
      return;
    }
    case 'jail':
      if (fast) return;
      sfx.jail(); world.shake(0.4); flash('#ff3d5a');
      banner('AB IN DEN KNAST! 🚔', name, '#ff3d5a', '#ff9a1f');
      await sleep(900);
      return;
    case 'free':
      if (fast) return;
      sfx.doubles(); banner('FREI! 🔓', name, '#3dff8a', '#2ee6ff'); world.confetti(world.tokenPos(e.p), 60);
      return;
    case 'pot': world.setPot(e.amount); return;
    case 'potWin': {
      if (fast) return;
      sfx.jackpot(); flash('#ffd23d'); world.shake(0.3);
      banner('JACKPOT!!! 🎰', `${name} räumt ${fmt(e.amount)} ab!`, '#ffd23d', '#ff3d9a', true);
      for (let k = 0; k < 6; k++) setTimeout(() => { world.coinBurst(world.tokenPos(e.p).setY(3), 30); world.firework(world.tokenPos(e.p).setY(4 + Math.random() * 2)); }, k * 200);
      await sleep(1600);
      return;
    }
    case 'debt':
      if (mine && !fast) { sfx.fail(); toast(`💀 ${name}: Du bist im Minus! Verkaufe Tower oder nimm Hypotheken auf.`); }
      return;
    case 'bankrupt':
      if (fast) return;
      sfx.boom(); world.shake(0.6, 0.6); flash('#000');
      banner('PLEITE! 💀', `${name} ist raus!`, '#ff3d5a', '#888888');
      await sleep(1500);
      return;
    case 'turn':
      world.setActive(e.p);
      if (fast) return;
      if (mine) { sfx.turn(); banner(S.mode === 'local' && S.view.players.filter(x => !x.isBot).length > 1 ? `${name} IST DRAN!` : 'DU BIST DRAN!', '', p.color, '#ffffff'); }
      await sleep(250);
      return;
    case 'doubles': return;
    case 'trade':
      if (fast) return;
      sfx.card(); toast(`🤝 ${P(e.from, g).name} macht ${P(e.to, g).name} ein Angebot!`);
      return;
    case 'tradeDone':
      if (fast) return;
      if (e.ok) { sfx.buy(); banner('DEAL! 🤝', `${P(e.from, g).name} × ${P(e.to, g).name}`, '#3dff8a', '#2ee6ff'); world.confetti(world.tokenPos(e.from), 60); world.confetti(world.tokenPos(e.to), 60); world.syncProps(g.props, g.players); }
      else { sfx.fail(); toast('❌ Angebot abgelehnt'); }
      return;
    case 'join': if (S.view && S.view.phase !== 'lobby' && !fast) toast(`🟢 ${name} ist (wieder) da`); return;
    case 'leave': if (!fast) toast(`🔴 ${name} hat die Verbindung verloren (Autopilot nach 20 s)`); return;
    case 'win': return;
  }
}

function applyView(g) {
  const prev = S.view;
  S.view = g; S.pendingAct = false;
  if (g.phase === 'lobby') { renderLobby(); return; }
  world.syncPlayers(g.players, true);
  world.syncProps(g.props, g.players);
  world.snapTokens(g.players);
  world.setPot(g.pot);
  world.setActive(curPlayer(g).id);
  renderHUD();
  if (g.phase === 'over' && prev?.phase !== 'over') showGameOver();
}

// ---------- Screens ----------
function hideScreens() { $('#menu').classList.add('hidden'); $('#lobby').classList.add('hidden'); }
function showHud() {
  $('#hud').classList.remove('hidden');
  world.controls.autoRotate = false; world.follow = true;
  world.fitCamera();
}
function showLobby() {
  $('#menu').classList.add('hidden'); $('#lobby').classList.remove('hidden');
  const isHost = S.mode !== 'client';
  $('#hostControls').classList.toggle('hidden', !isHost);
  $('#waitHost').classList.toggle('hidden', isHost);
  $('#roomBox').classList.toggle('hidden', S.mode === 'local');
  $('#btnAddLocal').classList.toggle('hidden', S.mode !== 'local');
  $('#lobbyTitle').textContent = S.mode === 'local' ? '🤖 Lokales Spiel' : S.mode === 'host' ? '🌍 Deine Online-Lobby' : '🌍 Online-Lobby';
  $('#roomCode').textContent = S.code || '';
  renderLobby();
}
function setNetStatus(t) { $('#netStatus').textContent = t; }
function renderLobby() {
  const g = S.view || S.game; if (!g) return;
  const isHost = S.mode !== 'client';
  $('#lobbyPlayers').innerHTML = g.players.map(p => `
    <div class="lp" style="--c:${p.color}"><span class="em">${emoji(p.token)}</span><span class="nm">${esc(p.name)}${p.id === S.myPid ? ' (Du)' : ''}${p.isBot ? ' 🤖' : ''}</span>
    ${isHost && p.id !== S.myPid ? `<button class="x" data-rm="${p.id}">✖</button>` : ''}</div>`).join('') +
    (g.players.length < 2 ? '<div class="lp" style="--c:#555;opacity:.6"><span class="em">⏳</span><span class="nm">Warte auf Spieler…</span></div>' : '');
  $('#lobbyPlayers').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { removePlayer(S.game, b.dataset.rm); for (const [cid, pid] of S.conns) if (pid === b.dataset.rm) { S.net.send(cid, { type: 'error', msg: 'Du wurdest entfernt', fatal: true }); S.conns.delete(cid); } pushState([]); });
  $('#btnStart').disabled = g.players.length < 2;
  $('#btnStart').textContent = g.players.length < 2 ? 'Mindestens 2 Spieler (füge Bots hinzu!)' : `🎲 SPIEL STARTEN (${g.players.length} Spieler)`;
}
function addLobbyPlayer(isBot, name) {
  const g = S.game;
  if (g.players.length >= MAX_PLAYERS) { toast(`Maximal ${MAX_PLAYERS} Spieler`); return; }
  const { token, color } = pickLook(g);
  const usedN = new Set(g.players.map(x => x.name));
  if (isBot) name = BOT_NAMES.find(n => !usedN.has(n)) || 'Bot ' + g.players.length;
  addPlayer(g, { id: (isBot ? 'b_' : 'l_') + Math.random().toString(36).slice(2, 8), name, color, token, isBot });
  sfx.pop(); pushState([]);
}
$('#btnAddBot').onclick = () => addLobbyPlayer(true);
$('#btnAddLocal').onclick = async () => { const n = await dialog('🧑 Name des Mitspielers', { input: true, ok: 'Hinzufügen' }); if (n && n.trim()) addLobbyPlayer(false, n.trim().slice(0, 16)); };
['#setMoney', '#setRounds', '#setPot'].forEach(id => $(id).onchange = () => {
  S.game.settings.startMoney = +$('#setMoney').value; S.game.settings.maxRounds = +$('#setRounds').value; S.game.settings.pot = $('#setPot').checked;
});
$('#btnStart').onclick = () => {
  if (!startGame(S.game)) return;
  sfx.jackpot();
  pushState([{ t: 'turn', p: S.game.players[0].id }]);
  setTimeout(() => { for (let k = 0; k < 5; k++) setTimeout(() => world.firework(world.vec((Math.random() - 0.5) * 8, 4 + Math.random() * 2, (Math.random() - 0.5) * 8)), k * 200); }, 300);
};
$('#btnCopy').onclick = () => {
  const url = location.origin + location.pathname + '?room=' + S.code;
  navigator.clipboard?.writeText(url).then(() => toast('🔗 Link kopiert! Schick ihn deinen Freunden.'), () => dialog('🔗 Einladungslink', { input: true, value: url, ok: 'OK', cancel: null }));
  sfx.coin();
};
$('#btnLeaveLobby').onclick = () => quit(true);
async function quit(force) {
  if (!force && !(await dialog('🚪 Spiel wirklich verlassen?', { ok: 'Verlassen' }))) return;
  S.net?.destroy?.();
  sessionStorage.removeItem('ct_room');
  location.href = location.pathname;
}

// ---------- HUD ----------
function renderHUD() {
  const g = S.view; if (!g || g.phase === 'lobby') return;
  const cp = curPlayer(g);
  $('#roundInfo').textContent = `Runde ${g.round}${g.settings.maxRounds ? ' / ' + g.settings.maxRounds : ''}`;
  $('#potInfo').classList.toggle('hidden', !g.settings.pot);
  $('#potInfo').textContent = '🎰 ' + fmt(g.pot);
  $('#codeInfo').textContent = S.code && S.mode !== 'local' ? '#' + S.code : '';
  renderPlayers(g);
  const mineTurn = isMine(cp.id) && g.phase === 'playing';
  $('#turnBanner').innerHTML = g.phase === 'over' ? '🏆 Spiel vorbei' : mineTurn ? `<span style="color:${cp.color}">${emoji(cp.token)} ${S.mode === 'local' ? esc(cp.name) + ', du' : 'Du'} bist dran!</span>` : `${emoji(cp.token)} <span style="color:${cp.color}">${esc(cp.name)}</span> ist dran${cp.isBot ? ' 🤖' : ''}${!cp.connected ? ' (offline)' : ''}…`;
  renderActions(g);
  renderProps(g);
  renderLog(g);
  renderDecisionModal(g);
}
function renderPlayers(g) {
  const box = $('#players');
  box.classList.toggle('many', g.players.length > 6);
  const cp = curPlayer(g);
  box.innerHTML = g.players.map(p => {
    const owned = g.props.map((pr, i) => pr && pr.owner === p.id ? i : -1).filter(i => i >= 0);
    return `<div class="pc ${p.id === cp.id && g.phase === 'playing' ? 'active' : ''} ${p.bankrupt ? 'dead' : ''}" style="--c:${p.color}" data-pid="${p.id}">
      <span class="em">${p.bankrupt ? '💀' : emoji(p.token)}</span>
      <div class="info"><div class="nm">${esc(p.name)}${p.id === S.myPid && S.mode !== 'local' ? ' (Du)' : ''}</div>
      <div class="money ${p.money < 0 ? 'neg' : ''}" data-money="${p.id}">${fmt(S.shownMoney[p.id] ?? p.money)}</div>
      <div class="meta">${p.isBot ? '<span class="tag">🤖 Bot</span>' : ''}${!p.connected ? '<span class="tag">📴 offline</span>' : ''}${p.inJail ? '<span class="tag">🔒 Knast</span>' : ''}${p.jailCards ? `<span class="tag">🎫×${p.jailCards}</span>` : ''}<span class="tag">💎 ${fmt(netWorth(g, p))}</span></div>
      <div class="dots">${owned.map(i => `<i style="background:${TILES[i].group ? GROUPS[TILES[i].group].color : TILES[i].type === 'airport' ? '#cfe8ff' : '#b9ffcf'}"></i>`).join('')}</div></div></div>`;
  }).join('');
  // Geld hochzählen
  g.players.forEach(p => {
    const el = box.querySelector(`[data-money="${p.id}"]`);
    const from = S.shownMoney[p.id] ?? p.money, to = p.money;
    if (from === to) { S.shownMoney[p.id] = to; return; }
    el.classList.add(to > from ? 'up' : 'down');
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 700);
      const v = from + (to - from) * (1 - Math.pow(1 - k, 3));
      S.shownMoney[p.id] = k >= 1 ? to : v;
      const cur = box.querySelector(`[data-money="${p.id}"]`); if (cur) cur.textContent = fmt(v);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function btn(label, cls, onclick, disabled = false) {
  const b = document.createElement('button'); b.className = 'btn ' + cls; b.innerHTML = label; b.disabled = disabled;
  b.onclick = onclick; return b;
}
function renderActions(g) {
  const box = $('#actions'); box.innerHTML = '';
  if (g.phase !== 'playing' || S.pendingAct) return;
  const cp = curPlayer(g);
  // Schulden zuerst (kann auch außerhalb des eigenen Zugs passieren)
  const debtor = g.players.find(p => !p.bankrupt && p.money < 0 && isMine(p.id));
  if (debtor) {
    const d = document.createElement('div'); d.className = 'glass'; d.style.padding = '10px 14px'; d.style.fontWeight = '800';
    d.innerHTML = `💀 <span style="color:${debtor.color}">${esc(debtor.name)}</span>: ${fmt(debtor.money)} – verkaufe Tower / nimm Hypotheken auf!`;
    box.append(d, btn('🏙️ Besitz', 'cyan', () => openSide()), btn('💀 Bankrott', 'red', async () => { if (await dialog('💀 Wirklich Bankrott erklären? Du bist dann raus!', { ok: 'Bankrott' })) act({ type: 'bankrupt' }, debtor.id); }));
    return;
  }
  if (!isMine(cp.id)) return;
  if (g.trade && g.trade.from === cp.id) {
    const d = document.createElement('div'); d.className = 'glass'; d.style.padding = '10px 14px'; d.style.fontWeight = '800';
    d.textContent = `⏳ Warte auf Antwort von ${P(g.trade.to).name}…`;
    box.append(d, btn('Zurückziehen', 'ghost', () => act({ type: 'tradeCancel' }, cp.id)));
    return;
  }
  if (g.stage === 'roll') {
    if (cp.inJail) {
      box.append(btn('🔓 Kaution 50 €', 'yellow', () => act({ type: 'payJail' }, cp.id), cp.money < 50));
      if (cp.jailCards > 0) box.append(btn('🎫 Freikarte nutzen', 'green', () => act({ type: 'useCard' }, cp.id)));
      box.append(btn('🎲 Pasch versuchen', 'pink roll', () => act({ type: 'roll' }, cp.id)));
    } else box.append(btn(g.doubles > 0 ? '🎲 NOCHMAL!' : '🎲 WÜRFELN', 'pink roll', () => act({ type: 'roll' }, cp.id)));
  } else if (g.stage === 'buy') {
    const t = TILES[g.pending.tile];
    box.append(btn(`🏙️ ${esc(t.name)} kaufen (${fmt(t.price)})`, 'green big', () => act({ type: 'buy' }, cp.id), cp.money < t.price), btn('Nein danke', 'ghost', () => act({ type: 'decline' }, cp.id)), btn('🔍 Details', 'ghost small', () => renderDecisionModal(g, true)));
  } else if (g.stage === 'end') {
    box.append(btn('Zug beenden ➜', 'cyan big', () => act({ type: 'endTurn' }, cp.id)));
  }
  if (g.stage !== 'buy' && !g.trade && g.players.filter(p => !p.bankrupt).length > 1) box.append(btn('🤝 Handeln', 'ghost', () => openTrade(cp.id)));
}
function renderProps(g) {
  const pid = focusPid(); const p = P(pid, g);
  const box = $('#tab-props');
  if (!p) { box.innerHTML = '<div class="empty">Zuschauer</div>'; return; }
  const owned = g.props.map((pr, i) => pr && pr.owner === pid ? i : -1).filter(i => i >= 0);
  const cp = curPlayer(g);
  const myTurn = cp.id === pid && isMine(pid);
  let html = `<div style="margin-bottom:8px;font-weight:800;color:${p.color}">${emoji(p.token)} ${esc(p.name)} – ${owned.length} Felder${p.jailCards ? ` · 🎫×${p.jailCards}` : ''}</div>`;
  if (!owned.length) html += '<div class="empty">Noch keine Städte.<br>Lande auf einem freien Feld und kauf es! 🏙️</div>';
  owned.forEach(i => {
    const t = TILES[i], pr = g.props[i];
    const col = t.group ? GROUPS[t.group].color : t.type === 'airport' ? '#cfe8ff' : '#b9ffcf';
    const full = t.group && ownsGroup(g, pid, t.group);
    const b = [];
    if (t.type === 'city' && full) {
      const hc = GROUPS[t.group].houseCost;
      if (canBuild(g, pid, i)) b.push(`<button class="btn small green" data-a="build" data-t="${i}" ${!myTurn || p.money < hc ? 'disabled' : ''}>🏗️ Bauen ${fmt(hc)}</button>`);
      if (canSell(g, pid, i)) b.push(`<button class="btn small yellow" data-a="sell" data-t="${i}">Verkaufen +${fmt(hc / 2)}</button>`);
    }
    if (canMortgage(g, pid, i)) b.push(`<button class="btn small ghost" data-a="mortgage" data-t="${i}">🏦 Hypothek +${fmt(t.price / 2)}</button>`);
    if (pr.mortgaged) b.push(`<button class="btn small ghost" data-a="unmortgage" data-t="${i}" ${p.money < unmortgageCost(i) ? 'disabled' : ''}>Ablösen −${fmt(unmortgageCost(i))}</button>`);
    html += `<div class="prop ${pr.mortgaged ? 'mort' : ''}" style="--g:${col}" data-tile="${i}">
      <div class="t"><span>${esc(t.name)}${full ? ' 🔥' : ''}</span><span>${pr.houses === 5 ? '🏆' : '🏢'.repeat(pr.houses)}</span></div>
      <div class="s">${pr.mortgaged ? '🏦 Hypothek' : 'Miete: ' + (t.type === 'utility' ? (g.props.filter((x, j) => x && x.owner === pid && TILES[j].type === 'utility').length === 2 ? '10' : '4') + '× Augen' : fmt(rentFor(g, i)))}</div>
      ${isMine(pid) && b.length ? `<div class="b">${b.join('')}</div>` : ''}</div>`;
  });
  box.innerHTML = html;
  box.querySelectorAll('[data-a]').forEach(el => el.onclick = (ev) => { ev.stopPropagation(); act({ type: el.dataset.a, tile: +el.dataset.t }, pid); });
  box.querySelectorAll('.prop').forEach(el => el.onclick = () => showTile(+el.dataset.tile));
}
function renderLog(g) {
  const box = $('#tab-log');
  box.innerHTML = g.log.slice().reverse().map(l => `<div>${esc(l)}</div>`).join('');
}
function onChat(m) {
  const p = P(m.pid); const d = document.createElement('div');
  d.innerHTML = `<b style="color:${p?.color || '#fff'}">${esc(p?.name || '?')}:</b> ${esc(m.text)}`;
  $('#chatLog').appendChild(d); $('#chatLog').scrollTop = 1e9;
  if ($('#tab-chat').classList.contains('hidden')) { toast(`💬 ${p?.name}: ${m.text}`); }
  sfx.pop();
}
function onEmote(m) { floatAt(m.pid, m.e, 'emo'); sfx.emote(); }
$('#chatForm').onsubmit = (e) => {
  e.preventDefault(); const text = $('#chatInput').value.trim(); if (!text) return; $('#chatInput').value = '';
  const pid = S.mode === 'local' ? focusPid() : S.myPid;
  if (S.mode === 'client') S.net.send({ type: 'chat', text }); else relayChat(pid, text);
};
EMOTES.forEach(em => { const b = document.createElement('button'); b.textContent = em; b.onclick = () => {
  const pid = S.mode === 'local' ? focusPid() : S.myPid;
  if (S.mode === 'client') S.net.send({ type: 'emote', e: em }); else relayEmote(pid, em);
}; $('#emotes').appendChild(b); });
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  ['props', 'log', 'chat'].forEach(t => $('#tab-' + t).classList.toggle('hidden', t !== b.dataset.tab));
});
function openSide() { $('#side').classList.add('open'); document.querySelector('.tabs [data-tab=props]').click(); }
$('#sideToggle').onclick = () => $('#side').classList.toggle('open');

// Topbar
$('#btnSound').textContent = isMuted() ? '🔇' : '🔊';
$('#btnSound').onclick = () => { $('#btnSound').textContent = toggleMute() ? '🔇' : '🔊'; };
$('#btnMusic').classList.toggle('off', !isMusicOn());
$('#btnMusic').onclick = () => { const on = toggleMusic(); $('#btnMusic').classList.toggle('off', !on); if (on) startMusic(); };
$('#btnCam').onclick = () => { world.follow = !world.follow; $('#btnCam').classList.toggle('off', !world.follow); toast(world.follow ? '🎥 Kamera folgt dem Spieler' : '🎥 Freie Kamera'); };
$('#btnQuality').classList.toggle('off', world.quality !== 'high');
$('#btnQuality').onclick = () => { world.setQuality(world.quality === 'high' ? 'low' : 'high'); $('#btnQuality').classList.toggle('off', world.quality !== 'high'); toast(world.quality === 'high' ? '✨ Grafik: HOCH (Glow + Schatten)' : '⚡ Grafik: SCHNELL'); };
$('#btnQuit').onclick = () => quit(false);
$('#codeInfo').onclick = () => $('#btnCopy').click();

// ---------- Modals ----------
function openModal(html, kind = 'info', wide = false, passive = false) {
  $('#modalBox').innerHTML = html; $('#modalBox').classList.toggle('wide', wide);
  $('#modal').classList.remove('hidden'); $('#modal').classList.toggle('passive', passive);
  S.modalKind = kind;
  $('#modalBox').style.animation = 'none'; void $('#modalBox').offsetWidth; $('#modalBox').style.animation = '';
}
function closeModal() { $('#modal').classList.add('hidden'); S.modalKind = null; }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !String(S.modalKind).startsWith('decision')) closeModal(); });

function deedHTML(i, g = S.view) {
  const t = TILES[i], pr = g?.props[i];
  const owner = pr && pr.owner !== null ? P(pr.owner, g) : null;
  const col = t.group ? GROUPS[t.group].color : t.type === 'airport' ? '#3ea0ff' : t.type === 'utility' ? '#2bd97a' : '#8a6bff';
  let rows = '';
  if (t.type === 'city') {
    const activeRow = !owner ? -1 : pr.houses > 0 ? pr.houses + 1 : ownsGroup(g, owner.id, t.group) ? 1 : 0;
    const labels = ['Miete', 'Miete mit ganzem Set', '1 Tower', '2 Tower', '3 Tower', '4 Tower', '🏆 Mega-Tower'];
    const vals = [t.rent[0], t.rent[0] * 2, ...t.rent.slice(1)];
    rows = labels.map((l, k) => `<tr class="${k === activeRow ? 'cur' : ''}"><td>${l}</td><td>${fmt(vals[k])}</td></tr>`).join('');
    rows += `<tr><td>Tower bauen</td><td>${fmt(GROUPS[t.group].houseCost)}</td></tr><tr><td>Hypothekwert</td><td>${fmt(t.price / 2)}</td></tr>`;
  } else if (t.type === 'airport') {
    rows = [1, 2, 3, 4].map(n => `<tr><td>${n} Flughafen</td><td>${fmt(25 * Math.pow(2, n - 1))}</td></tr>`).join('');
  } else if (t.type === 'utility') {
    rows = `<tr><td>1 Versorger</td><td>4× Augenzahl</td></tr><tr><td>Beide Versorger</td><td>10× Augenzahl</td></tr>`;
  }
  const desc = { go: 'Jedes Mal, wenn du über START ziehst, kassierst du 200 €.', jail: 'Nur zu Besuch – oder du sitzt ein. Raus mit Pasch, 50 € Kaution oder Freikarte.', parking: g?.settings.pot ? `Hier liegt der Jackpot-Topf mit allen Steuern und Strafen: aktuell ${fmt(g.pot)}!` : 'Einfach chillen.', gotojail: 'Direkt in den Knast! Du ziehst nicht über START.', event: 'Zieh eine Ereigniskarte – alles ist möglich!', jackpot: 'Zieh eine Jackpot-Karte – meist gibt es Geld!', tax: `Zahle ${fmt(t.amount || 0)}${g?.settings.pot ? ' in den Jackpot-Topf' : ''}.` }[t.type];
  return `<div class="deed" style="--g:${col}">
    <div class="hd"><div class="c">${t.type === 'city' ? esc(t.country) + ' · ' + esc(GROUPS[t.group].name) : t.type === 'airport' ? 'Flughafen ✈' : t.type === 'utility' ? 'Versorger' : 'Spezialfeld'}</div><div class="n">${esc(t.name)}</div></div>
    ${t.price ? `<div class="price">${fmt(t.price)}</div>` : ''}
    ${rows ? `<table>${rows}</table>` : `<p style="padding:14px;margin:0;font-weight:600">${desc || ''}</p>`}
    ${t.price ? `<div class="own">${owner ? `Besitzer: <span style="color:${owner.color}">${emoji(owner.token)} ${esc(owner.name)}</span>${pr.mortgaged ? ' · 🏦 Hypothek' : ''}` : '🟢 Zu verkaufen'}</div>` : ''}
  </div>`;
}
function showTile(i) {
  if (!S.view || S.view.phase === 'lobby') return;
  if (String(S.modalKind).startsWith('decision')) return;
  openModal(deedHTML(i) + `<div class="modal-buttons"><button class="btn ghost" id="mClose">Schließen</button></div>`, 'tile');
  $('#mClose').onclick = closeModal;
}

function renderDecisionModal(g, force = false) {
  const cp = curPlayer(g);
  if (g.phase !== 'playing') { if (String(S.modalKind).startsWith('decision')) closeModal(); return; }
  // Handelsangebot an mich?
  if (g.trade && isMine(g.trade.to) && !P(g.trade.to, g).isBot) {
    if (S.modalKind === 'decision-trade') return;
    return showTradeOffer(g);
  }
  if (g.stage === 'buy' && isMine(cp.id) && !S.pendingAct) {
    if (S.buyDismissedSeq === g.seq && !force) return;
    const t = TILES[g.pending.tile];
    openModal(`<h2>Zuschlagen? 🤑</h2>${deedHTML(g.pending.tile, g)}
      <p style="margin:0 0 12px;font-weight:700">Dein Kontostand: ${fmt(cp.money)} → danach <span style="color:${cp.money - t.price < 0 ? '#ff3d5a' : '#3dff8a'}">${fmt(cp.money - t.price)}</span></p>
      <div class="modal-buttons"><button class="btn green big" id="mBuy" ${cp.money < t.price ? 'disabled' : ''}>💰 KAUFEN!</button><button class="btn ghost" id="mNo">Nein danke</button></div>
      ${cp.money < t.price ? '<button class="link" id="mLater">Erst Geld besorgen (Hypothek)…</button>' : ''}`, 'decision-buy');
    $('#mBuy').onclick = () => { closeModal(); act({ type: 'buy' }, cp.id); };
    $('#mNo').onclick = () => { closeModal(); act({ type: 'decline' }, cp.id); };
    if ($('#mLater')) $('#mLater').onclick = () => { closeModal(); S.buyDismissedSeq = g.seq; openSide(); };
    return;
  }
  if (String(S.modalKind).startsWith('decision')) closeModal();
}

function showCard(deck, text, ms) {
  return new Promise(res => {
    const [a, b, label] = deck === 'event' ? ['#ff9a1f', '#ff3d6e', 'EREIGNIS'] : ['#2ee6ff', '#8a6bff', 'JACKPOT'];
    const prevKind = S.modalKind;
    if (String(prevKind).startsWith('decision')) return res();
    openModal(`<div class="card3d" style="--a:${a};--b:${b}"><div class="inner"><div class="face back">${deck === 'event' ? '?' : '★'}</div><div class="face front"><div class="k">${label}</div>${esc(text)}</div></div></div><div style="font-size:12px;color:#a99bff">Tippen zum Schließen</div>`, 'card', false);
    let done = false;
    const fin = () => { if (done) return; done = true; if (S.modalKind === 'card') closeModal(); res(); };
    $('#modalBox').onclick = fin; $('#modal').onclick = fin;
    setTimeout(fin, ms);
  }).finally(() => { $('#modal').onclick = null; $('#modalBox').onclick = null; });
}

// ---------- Handel ----------
const tradeable = (g, pid) => g.props.map((pr, i) => (pr && pr.owner === pid && !(TILES[i].type === 'city' && groupTiles(TILES[i].group).some(j => g.props[j].houses > 0))) ? i : -1).filter(i => i >= 0);
function openTrade(fromPid) {
  const g = S.view;
  const others = g.players.filter(p => p.id !== fromPid && !p.bankrupt);
  if (!others.length) return;
  let to = others[0].id;
  const me = P(fromPid, g);
  const render = () => {
    const them = P(to, g);
    const col = (i) => TILES[i].group ? GROUPS[TILES[i].group].color : '#cfe8ff';
    const list = (pid, side) => tradeable(g, pid).map(i => `<label style="--g:${col(i)}"><input type="checkbox" data-side="${side}" value="${i}">${esc(TILES[i].name)} <small style="margin-left:auto;opacity:.6">${fmt(TILES[i].price)}</small></label>`).join('') || '<div class="empty">nichts handelbar</div>';
    openModal(`<h2>🤝 Deal machen</h2>
      <div style="margin-bottom:12px">Mit: <select id="tTo">${others.map(p => `<option value="${p.id}" ${p.id === to ? 'selected' : ''}>${emoji(p.token)} ${esc(p.name)}</option>`).join('')}</select></div>
      <div class="trade-grid">
        <div class="trade-col"><h3 style="color:${me.color}">Du gibst</h3><div class="list">${list(fromPid, 'give')}</div>
          <input type="number" id="tGiveM" min="0" max="${me.money}" placeholder="+ Geld (max ${me.money})">
          ${me.jailCards ? `<label><input type="checkbox" id="tGiveC"> 🎫 Freikarte</label>` : ''}</div>
        <div class="trade-col"><h3 style="color:${them.color}">Du bekommst</h3><div class="list">${list(to, 'get')}</div>
          <input type="number" id="tGetM" min="0" max="${them.money}" placeholder="+ Geld (max ${them.money})">
          ${them.jailCards ? `<label><input type="checkbox" id="tGetC"> 🎫 Freikarte</label>` : ''}</div>
      </div>
      <div class="modal-buttons" style="margin-top:16px"><button class="btn pink big" id="tSend">📨 Angebot senden</button><button class="btn ghost" id="tCancel">Abbrechen</button></div>`, 'trade', true);
    $('#tTo').onchange = () => { to = $('#tTo').value; render(); };
    $('#tCancel').onclick = closeModal;
    $('#tSend').onclick = () => {
      const pick = (side) => [...document.querySelectorAll(`input[data-side=${side}]:checked`)].map(x => +x.value);
      const a = { type: 'tradePropose', to, give: { tiles: pick('give'), money: Math.max(0, +$('#tGiveM').value || 0), cards: $('#tGiveC')?.checked ? 1 : 0 }, get: { tiles: pick('get'), money: Math.max(0, +$('#tGetM').value || 0), cards: $('#tGetC')?.checked ? 1 : 0 } };
      if (!a.give.tiles.length && !a.get.tiles.length && !a.give.money && !a.get.money && !a.give.cards && !a.get.cards) { toast('Wähle etwas aus!'); return; }
      closeModal(); act(a, fromPid);
    };
  };
  render();
}
function showTradeOffer(g) {
  const tr = g.trade, from = P(tr.from, g), to = P(tr.to, g);
  const items = (side) => [...side.tiles.map(i => `<div style="border-left:4px solid ${TILES[i].group ? GROUPS[TILES[i].group].color : '#cfe8ff'};padding-left:8px;margin:3px 0">🏙️ ${esc(TILES[i].name)}</div>`), side.money ? `<div>💰 ${fmt(side.money)}</div>` : '', side.cards ? '<div>🎫 Freikarte</div>' : ''].join('') || '<div style="opacity:.6">nichts</div>';
  openModal(`<h2>📨 Angebot!</h2>
    <p><b style="color:${from.color}">${emoji(from.token)} ${esc(from.name)}</b> will mit ${S.mode === 'local' ? `<b style="color:${to.color}">${esc(to.name)}</b>` : 'dir'} dealen:</p>
    <div class="trade-grid"><div class="trade-sum"><b>Du bekommst:</b>${items(tr.give)}</div><div class="trade-sum"><b>Du gibst:</b>${items(tr.get)}</div></div>
    <div class="modal-buttons"><button class="btn green big" id="oYes">✅ DEAL!</button><button class="btn red" id="oNo">❌ Nö</button></div>`, 'decision-trade', true);
  $('#oYes').onclick = () => { closeModal(); act({ type: 'tradeAnswer', accept: true }, tr.to); };
  $('#oNo').onclick = () => { closeModal(); act({ type: 'tradeAnswer', accept: false }, tr.to); };
}

// ---------- Spielende ----------
function showGameOver() {
  const g = S.view;
  const ranked = [...g.players].sort((a, b) => (a.id === g.winner ? -1 : b.id === g.winner ? 1 : 0) || (a.bankrupt - b.bankrupt) || netWorth(g, b) - netWorth(g, a));
  const w = P(g.winner, g);
  sfx.win(); setTimeout(() => sfx.jackpot(), 1400);
  let n = 0; const fw = setInterval(() => { world.firework(world.vec((Math.random() - 0.5) * 10, 4 + Math.random() * 3, (Math.random() - 0.5) * 10)); if (++n > 30) clearInterval(fw); }, 250);
  world.confetti(world.tileCenter(0).setY(2).set(0, 2, 0), 400, undefined, 2);
  banner(w ? `${w.name} GEWINNT!` : 'SPIEL VORBEI', '👑 Tycoon des Jahres 👑', w?.color || '#ffd23d', '#ffd23d', true);
  setTimeout(() => {
    openModal(`<h2>🏆 Endstand</h2>${ranked.map((p, k) => `<div class="rank" style="--c:${p.color}"><span class="p">${['🥇', '🥈', '🥉'][k] || k + 1}</span>${emoji(p.token)} ${esc(p.name)}${p.bankrupt ? ' 💀' : ''}<span class="w">${fmt(netWorth(g, p))}</span></div>`).join('')}
      <div class="modal-buttons" style="margin-top:14px"><button class="btn pink big" id="goMenu">🔁 Neues Spiel</button><button class="btn ghost" id="goStay">Brett ansehen</button></div>`, 'over');
    $('#goMenu').onclick = () => { localStorage.removeItem('ct_save'); quit(true); };
    $('#goStay').onclick = closeModal;
  }, 2200);
  localStorage.removeItem('ct_save');
}

function showRules() {
  openModal(`<h2>📖 So geht's</h2><div class="rules">
    <h3>🎯 Ziel</h3>Werde der reichste Tycoon! Wer als Letzter nicht pleite ist (oder beim Rundenlimit am meisten Vermögen hat), gewinnt.
    <h3>🎲 Dein Zug</h3>Würfeln, Figur zieht. Bei einem <b>Pasch</b> darfst du nochmal – drei Pasch hintereinander = Knast!
    <h3>🏙️ Städte kaufen</h3>Landest du auf einer freien Stadt, Flughafen oder Versorger, kannst du sie kaufen. Wer bei dir landet, zahlt Miete.
    <h3>🔥 Sets & Wolkenkratzer</h3>Besitzt du alle Städte einer Farbe, verdoppelt sich die Miete und du darfst <b>Tower</b> bauen (gleichmäßig verteilt). 4 Tower → <b>Mega-Tower</b> mit Monster-Miete!
    <h3>✈️ Flughäfen & ⚡ Versorger</h3>Flughäfen: 25/50/100/200 € je nach Anzahl. Versorger: 4× bzw. 10× Augenzahl.
    <h3>🎰 Jackpot-Topf</h3>Steuern, Strafen und Kautionen landen im Topf. Wer auf der Chill-Lounge landet, räumt ab!
    <h3>🚔 Knast</h3>Raus mit Pasch, 50 € Kaution oder Freikarte. Nach 3 Versuchen zahlst du automatisch.
    <h3>🏦 Pleite?</h3>Verkaufe Tower (halber Preis) oder nimm Hypotheken auf. Reicht das nicht: Bankrott – dein Besitz geht an den Gläubiger.
    <h3>🤝 Handeln</h3>In deinem Zug kannst du Städte, Geld und Freikarten mit anderen tauschen.
    <h3>🌍 Online</h3>"Online-Spiel erstellen" → Code/Link an Freunde schicken → sie geben den Code ein. Das klappt über jedes Internet (WLAN, Handynetz …) und mit beliebig vielen Spielern – man kann sogar mitten im Spiel einsteigen. Verlierst du die Verbindung, einfach wieder beitreten – deine Figur wartet (nach 20 s übernimmt der Autopilot).
    <h3>🖱️ Steuerung</h3>Ziehen = Kamera drehen, Scrollen/Pinch = Zoom, Rechtsklick = Verschieben, Feld anklicken = Infos.
  </div><div class="modal-buttons" style="margin-top:14px"><button class="btn pink" id="rOk">Los geht's!</button></div>`, 'rules', true);
  $('#rOk').onclick = closeModal;
}

// Kamera-Fokus auf Klick in Spielerliste
$('#players').addEventListener('click', (e) => {
  const el = e.target.closest('.pc'); if (!el) return;
  world.focus(world.tokenPos(el.dataset.pid).setY(0));
});
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { const b = $('#actions .roll') || $('#actions .btn'); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
  if (e.key === 'Escape' && !String(S.modalKind).startsWith('decision')) closeModal();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.queue.length > 1) { /* holt automatisch schnell auf */ } });

setupMenu();
// Nach Neuladen automatisch wieder in den Raum
if (sessionStorage.getItem('ct_room')) { unlockAudio(); joinGame(sessionStorage.getItem('ct_room')); }
if (DEBUG) window.__ct = { S, act, hostApply, world, applyAction };
