// Reine Spiellogik (läuft beim Host). Zustand ist komplett JSON-serialisierbar.
import { TILES, GROUPS, BUYABLE, JAIL_INDEX, EVENT_CARDS, JACKPOT_CARDS, groupTiles } from './board.js';

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const range = (n) => [...Array(n).keys()];

export function createGame(settings = {}) {
  return {
    phase: 'lobby',
    settings: { startMoney: 1500, maxRounds: 0, pot: true, ...settings },
    players: [],
    props: TILES.map(t => BUYABLE.has(t.type) ? { owner: null, houses: 0, mortgaged: false } : null),
    turn: 0, turnNo: 0, round: 1, stage: 'roll', dice: [1, 1], doubles: 0,
    pending: null, trade: null, pot: 0, winner: null, log: [], seq: 0,
    decks: { event: shuffle(range(EVENT_CARDS.length)), jackpot: shuffle(range(JACKPOT_CARDS.length)) },
  };
}

export function addPlayer(g, { id, name, color, token, isBot = false }) {
  if (g.phase === 'over' || g.players.length >= 100) return null;
  const late = g.phase === 'playing';
  const p = { id, name: (name || 'Spieler').slice(0, 16), color, token, isBot, money: late ? g.settings.startMoney : 0, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, bankrupt: false, creditor: null, connected: true };
  g.players.push(p);
  if (late) log(g, `🟢 ${p.name} steigt ins Spiel ein!`);
  return p;
}

export function startGame(g) {
  if (g.players.length < 2) return false;
  shuffle(g.players);
  g.players.forEach(p => { p.money = g.settings.startMoney; });
  g.phase = 'playing'; g.turn = 0; g.stage = 'roll';
  log(g, `🎮 Das Spiel beginnt! ${g.players[0].name} fängt an.`);
  return true;
}

const pl = (g, id) => g.players.find(p => p.id === id);
const cur = (g) => g.players[g.turn];
function log(g, text) { g.log.push(text); if (g.log.length > 80) g.log.shift(); }

export const ownerOf = (g, i) => g.props[i]?.owner ?? null;
export const ownsGroup = (g, pid, group) => groupTiles(group).every(i => g.props[i].owner === pid);
const countOwned = (g, pid, type) => TILES.filter(t => t.type === type && g.props[t.index].owner === pid).length;

export function rentFor(g, i, diceSum = 7, mult = 1) {
  const t = TILES[i], pr = g.props[i];
  if (!pr || pr.owner === null || pr.mortgaged) return 0;
  if (t.type === 'city') {
    if (pr.houses > 0) return t.rent[pr.houses];
    return t.rent[0] * (ownsGroup(g, pr.owner, t.group) ? 2 : 1);
  }
  if (t.type === 'airport') return 25 * Math.pow(2, countOwned(g, pr.owner, 'airport') - 1) * mult;
  if (t.type === 'utility') {
    const f = mult > 1 ? 10 : (countOwned(g, pr.owner, 'utility') === 2 ? 10 : 4);
    return diceSum * f;
  }
  return 0;
}

export function netWorth(g, p) {
  let w = p.money;
  g.props.forEach((pr, i) => {
    if (!pr || pr.owner !== p.id) return;
    const t = TILES[i];
    w += pr.mortgaged ? t.price / 2 : t.price;
    if (t.type === 'city') w += pr.houses * GROUPS[t.group].houseCost;
  });
  return w;
}

// ---- Geld ----
function addMoney(g, ev, p, amount, reason) {
  p.money += amount;
  ev.push({ t: 'money', p: p.id, delta: amount, reason });
}
// zahlen an Spieler (to = id) oder Bank (to = null) oder Topf (to = 'pot')
function charge(g, ev, p, amount, to, reason) {
  if (amount <= 0) return;
  p.money -= amount;
  ev.push({ t: 'money', p: p.id, delta: -amount, reason });
  if (to && to !== 'pot') {
    const r = pl(g, to); r.money += amount;
    ev.push({ t: 'money', p: r.id, delta: amount, reason });
    ev.push({ t: 'pay', from: p.id, to: r.id, amount });
  } else if (to === 'pot' && g.settings.pot) {
    g.pot += amount;
    ev.push({ t: 'pot', amount: g.pot });
  }
  if (p.money < 0) { p.creditor = to && to !== 'pot' ? to : null; ev.push({ t: 'debt', p: p.id }); log(g, `⚠️ ${p.name} ist im Minus und muss Geld auftreiben!`); }
}

// ---- Bewegung ----
function moveBy(g, ev, p, steps) {
  const from = p.pos;
  const to = (from + steps + 40) % 40;
  if (steps > 0 && to < from) { addMoney(g, ev, p, 200, 'START'); ev.push({ t: 'passGo', p: p.id }); }
  p.pos = to;
  ev.push({ t: 'move', p: p.id, from, to, steps });
}
function moveTo(g, ev, p, to, collectGo = true) {
  const steps = (to - p.pos + 40) % 40;
  if (steps === 0) return;
  if (collectGo) moveBy(g, ev, p, steps); else { const from = p.pos; p.pos = to; ev.push({ t: 'move', p: p.id, from, to, steps: 0, direct: true }); }
}
function sendToJail(g, ev, p) {
  const from = p.pos;
  p.pos = JAIL_INDEX; p.inJail = true; p.jailTurns = 0;
  ev.push({ t: 'move', p: p.id, from, to: JAIL_INDEX, steps: 0, direct: true });
  ev.push({ t: 'jail', p: p.id });
  log(g, `🚔 ${p.name} muss in den Knast!`);
  g.doubles = 0;
}

function drawCard(g, deck) {
  const d = g.decks[deck];
  const idx = d.shift(); d.push(idx);
  return { idx, card: (deck === 'event' ? EVENT_CARDS : JACKPOT_CARDS)[idx] };
}

// Feld auswerten, nachdem Spieler gelandet ist
function landOn(g, ev, p, opts = {}) {
  const t = TILES[p.pos];
  const sum = g.dice[0] + g.dice[1];
  switch (t.type) {
    case 'city': case 'airport': case 'utility': {
      const pr = g.props[p.pos];
      if (pr.owner === null) {
        g.pending = { type: 'buy', tile: p.pos };
      } else if (pr.owner !== p.id && !pr.mortgaged) {
        const owner = pl(g, pr.owner);
        const rent = rentFor(g, p.pos, sum, opts.mult || 1);
        log(g, `💸 ${p.name} zahlt ${rent} € Miete an ${owner.name} (${t.name})`);
        charge(g, ev, p, rent, owner.id, 'Miete ' + t.name);
        ev.push({ t: 'rent', p: p.id, owner: owner.id, tile: p.pos, amount: rent });
      }
      break;
    }
    case 'tax':
      log(g, `🧾 ${p.name} zahlt ${t.amount} € ${t.name}`);
      charge(g, ev, p, t.amount, 'pot', t.name);
      break;
    case 'gotojail': sendToJail(g, ev, p); break;
    case 'parking':
      if (g.settings.pot && g.pot > 0) {
        const amt = g.pot; g.pot = 0;
        log(g, `🎰 ${p.name} knackt den JACKPOT-TOPF: ${amt} €!`);
        addMoney(g, ev, p, amt, 'Topf');
        ev.push({ t: 'potWin', p: p.id, amount: amt });
        ev.push({ t: 'pot', amount: 0 });
      }
      break;
    case 'event': case 'jackpot': {
      const deck = t.type;
      const { card } = drawCard(g, deck);
      ev.push({ t: 'card', p: p.id, deck, text: card.text });
      log(g, `🃏 ${p.name}: ${card.text}`);
      applyCard(g, ev, p, card);
      break;
    }
  }
}

function applyCard(g, ev, p, c) {
  switch (c.a) {
    case 'moveTo': moveTo(g, ev, p, c.to); landOn(g, ev, p); break;
    case 'nearest': {
      let i = p.pos;
      do { i = (i + 1) % 40; } while (TILES[i].type !== c.kind);
      moveTo(g, ev, p, i);
      landOn(g, ev, p, { mult: 2 });
      break;
    }
    case 'money':
      if (c.amount >= 0) addMoney(g, ev, p, c.amount, 'Karte'); else charge(g, ev, p, -c.amount, 'pot', 'Karte');
      break;
    case 'jailCard': p.jailCards++; break;
    case 'back': {
      const from = p.pos; p.pos = (p.pos - c.steps + 40) % 40;
      ev.push({ t: 'move', p: p.id, from, to: p.pos, steps: -c.steps });
      landOn(g, ev, p); break;
    }
    case 'jail': sendToJail(g, ev, p); break;
    case 'repairs': {
      let cost = 0;
      g.props.forEach((pr) => { if (pr && pr.owner === p.id) cost += pr.houses === 5 ? c.hotel : pr.houses * c.house; });
      if (cost > 0) charge(g, ev, p, cost, 'pot', 'Sanierung');
      break;
    }
    case 'payEach':
      g.players.filter(o => o !== p && !o.bankrupt).forEach(o => charge(g, ev, p, c.amount, o.id, 'Karte'));
      break;
    case 'collectEach':
      g.players.filter(o => o !== p && !o.bankrupt).forEach(o => charge(g, ev, o, c.amount, p.id, 'Karte'));
      break;
  }
}

function afterResolve(g) {
  if (g.pending) { g.stage = 'buy'; return; }
  const p = cur(g);
  if (p.bankrupt) return;
  if (g.doubles > 0 && !p.inJail) g.stage = 'roll'; else g.stage = 'end';
}

function nextTurn(g, ev) {
  const alive = g.players.filter(p => !p.bankrupt);
  if (alive.length <= 1) return finish(g, ev, alive[0]);
  let t = g.turn;
  do {
    t = (t + 1) % g.players.length;
    if (t === 0) g.round++;
  } while (g.players[t].bankrupt);
  if (g.settings.maxRounds > 0 && g.round > g.settings.maxRounds) {
    const best = [...alive].sort((a, b) => netWorth(g, b) - netWorth(g, a))[0];
    log(g, `⏰ Rundenlimit erreicht!`);
    return finish(g, ev, best);
  }
  g.turn = t; g.turnNo++; g.stage = 'roll'; g.doubles = 0; g.pending = null; g.trade = null;
  ev.push({ t: 'turn', p: g.players[t].id });
}

function finish(g, ev, winner) {
  g.phase = 'over'; g.winner = winner ? winner.id : null;
  if (winner) log(g, `🏆 ${winner.name} gewinnt das Spiel!`);
  ev.push({ t: 'win', p: g.winner });
}

function bankrupt(g, ev, p) {
  const cred = p.creditor ? pl(g, p.creditor) : null;
  g.props.forEach((pr, i) => {
    if (!pr || pr.owner !== p.id) return;
    if (cred && !cred.bankrupt) { pr.owner = cred.id; pr.houses = 0; }
    else { pr.owner = null; pr.houses = 0; pr.mortgaged = false; }
  });
  if (cred && p.money < 0) cred.money += p.money; // ungedeckte Schuld zurückbuchen
  if (cred) cred.jailCards += p.jailCards;
  p.money = 0; p.bankrupt = true; p.jailCards = 0; p.inJail = false;
  ev.push({ t: 'bankrupt', p: p.id, to: cred?.id ?? null });
  log(g, `💀 ${p.name} ist PLEITE!` + (cred ? ` Alles geht an ${cred.name}.` : ''));
  if (g.trade && (g.trade.from === p.id || g.trade.to === p.id)) g.trade = null;
  const alive = g.players.filter(x => !x.bankrupt);
  if (alive.length <= 1) return finish(g, ev, alive[0]);
  if (cur(g).id === p.id) nextTurn(g, ev);
}

export const canBuild = (g, pid, i) => {
  const t = TILES[i], pr = g.props[i];
  if (!t || t.type !== 'city' || pr.owner !== pid || pr.houses >= 5) return false;
  if (!ownsGroup(g, pid, t.group)) return false;
  const gt = groupTiles(t.group);
  if (gt.some(j => g.props[j].mortgaged)) return false;
  const min = Math.min(...gt.map(j => g.props[j].houses));
  return pr.houses === min;
};
export const canSell = (g, pid, i) => {
  const t = TILES[i], pr = g.props[i];
  if (!t || t.type !== 'city' || pr.owner !== pid || pr.houses <= 0) return false;
  const max = Math.max(...groupTiles(t.group).map(j => g.props[j].houses));
  return pr.houses === max;
};
export const canMortgage = (g, pid, i) => {
  const t = TILES[i], pr = g.props[i];
  if (!pr || pr.owner !== pid || pr.mortgaged) return false;
  if (t.type === 'city' && groupTiles(t.group).some(j => g.props[j].houses > 0)) return false;
  return true;
};
export const unmortgageCost = (i) => Math.ceil(TILES[i].price / 2 * 1.1);

function tradeValid(g, tr) {
  const a = pl(g, tr.from), b = pl(g, tr.to);
  if (!a || !b || a.bankrupt || b.bankrupt || a === b) return false;
  const okTiles = (list, pid) => list.every(i => {
    const pr = g.props[i]; if (!pr || pr.owner !== pid) return false;
    const t = TILES[i];
    return !(t.type === 'city' && groupTiles(t.group).some(j => g.props[j].houses > 0));
  });
  if (!okTiles(tr.give.tiles, a.id) || !okTiles(tr.get.tiles, b.id)) return false;
  if (tr.give.money < 0 || tr.get.money < 0 || tr.give.money > a.money || tr.get.money > b.money) return false;
  if ((tr.give.cards || 0) > a.jailCards || (tr.get.cards || 0) > b.jailCards) return false;
  return tr.give.tiles.length + tr.get.tiles.length + tr.give.money + tr.get.money + (tr.give.cards || 0) + (tr.get.cards || 0) > 0;
}

/**
 * Führt eine Aktion aus. Gibt { ok, events, error } zurück.
 */
export function applyAction(g, pid, a) {
  const ev = [];
  const fail = (error) => ({ ok: false, events: [], error });
  if (g.phase !== 'playing') return fail('Spiel läuft nicht');
  const p = pl(g, pid);
  if (!p || p.bankrupt) return fail('Kein aktiver Spieler');
  const isCur = cur(g).id === pid;
  const anyoneInDebt = g.players.some(x => !x.bankrupt && x.money < 0);

  switch (a.type) {
    case 'roll': {
      if (!isCur || g.stage !== 'roll') return fail('Du bist nicht dran');
      if (p.money < 0) return fail('Erst Schulden begleichen!');
      const d = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      if (a.cheat) { d[0] = a.cheat[0]; d[1] = a.cheat[1]; } // nur für Tests (lokal)
      g.dice = d;
      const dbl = d[0] === d[1];
      ev.push({ t: 'dice', p: p.id, d, dbl });
      if (p.inJail) {
        if (dbl) {
          p.inJail = false; p.jailTurns = 0; g.doubles = 0;
          log(g, `🎲 ${p.name} würfelt einen Pasch und ist FREI!`);
          ev.push({ t: 'free', p: p.id });
          moveBy(g, ev, p, d[0] + d[1]); landOn(g, ev, p);
          g.stage = 'end'; if (g.pending) g.stage = 'buy';
          break;
        }
        p.jailTurns++;
        if (p.jailTurns >= 3) {
          log(g, `🔓 ${p.name} zahlt 50 € Kaution nach 3 Versuchen.`);
          charge(g, ev, p, 50, 'pot', 'Kaution');
          p.inJail = false; p.jailTurns = 0;
          moveBy(g, ev, p, d[0] + d[1]); landOn(g, ev, p);
          g.stage = g.pending ? 'buy' : 'end';
        } else {
          log(g, `🔒 ${p.name} bleibt im Knast (Versuch ${p.jailTurns}/3).`);
          g.stage = 'end';
        }
        break;
      }
      if (dbl) {
        g.doubles++;
        if (g.doubles >= 3) { log(g, `🎲🎲🎲 Drei Pasch hintereinander! Zu schnell gefahren!`); sendToJail(g, ev, p); g.stage = 'end'; break; }
        ev.push({ t: 'doubles', p: p.id, n: g.doubles });
      } else g.doubles = 0;
      log(g, `🎲 ${p.name} würfelt ${d[0]} + ${d[1]} = ${d[0] + d[1]}${dbl ? ' (PASCH!)' : ''}`);
      moveBy(g, ev, p, d[0] + d[1]);
      landOn(g, ev, p);
      afterResolve(g);
      break;
    }
    case 'buy': {
      if (!isCur || g.stage !== 'buy' || !g.pending) return fail('Nichts zu kaufen');
      const i = g.pending.tile, t = TILES[i];
      if (p.money < t.price) return fail('Zu wenig Geld!');
      charge(g, ev, p, t.price, null, 'Kauf ' + t.name);
      g.props[i].owner = p.id;
      ev.push({ t: 'buy', p: p.id, tile: i, set: t.group ? ownsGroup(g, p.id, t.group) : false });
      log(g, `🏙️ ${p.name} kauft ${t.name} für ${t.price} €`);
      g.pending = null; afterResolve(g);
      break;
    }
    case 'decline': {
      if (!isCur || g.stage !== 'buy') return fail('Nichts abzulehnen');
      g.pending = null; afterResolve(g);
      break;
    }
    case 'payJail': {
      if (!isCur || !p.inJail || g.stage !== 'roll') return fail('Nicht möglich');
      if (p.money < 50) return fail('Zu wenig Geld');
      charge(g, ev, p, 50, 'pot', 'Kaution');
      p.inJail = false; p.jailTurns = 0;
      ev.push({ t: 'free', p: p.id });
      log(g, `🔓 ${p.name} zahlt 50 € Kaution.`);
      break;
    }
    case 'useCard': {
      if (!isCur || !p.inJail || p.jailCards <= 0 || g.stage !== 'roll') return fail('Nicht möglich');
      p.jailCards--; p.inJail = false; p.jailTurns = 0;
      ev.push({ t: 'free', p: p.id });
      log(g, `🎫 ${p.name} nutzt die Frei-aus-dem-Knast-Karte.`);
      break;
    }
    case 'build': {
      if (!isCur || !canBuild(g, pid, a.tile)) return fail('Bauen nicht möglich');
      const t = TILES[a.tile], cost = GROUPS[t.group].houseCost;
      if (p.money < cost) return fail('Zu wenig Geld');
      charge(g, ev, p, cost, null, 'Bau');
      g.props[a.tile].houses++;
      ev.push({ t: 'build', p: pid, tile: a.tile, houses: g.props[a.tile].houses });
      log(g, `🏗️ ${p.name} baut in ${t.name} ${g.props[a.tile].houses === 5 ? 'einen MEGA-TOWER' : 'Tower #' + g.props[a.tile].houses}`);
      break;
    }
    case 'sell': {
      if (!canSell(g, pid, a.tile)) return fail('Verkauf nicht möglich');
      const t = TILES[a.tile];
      g.props[a.tile].houses--;
      addMoney(g, ev, p, GROUPS[t.group].houseCost / 2, 'Verkauf');
      ev.push({ t: 'build', p: pid, tile: a.tile, houses: g.props[a.tile].houses, sold: true });
      log(g, `🔨 ${p.name} verkauft einen Tower in ${t.name}`);
      break;
    }
    case 'mortgage': {
      if (!canMortgage(g, pid, a.tile)) return fail('Hypothek nicht möglich');
      g.props[a.tile].mortgaged = true;
      addMoney(g, ev, p, TILES[a.tile].price / 2, 'Hypothek');
      ev.push({ t: 'mortgage', tile: a.tile, on: true });
      log(g, `🏦 ${p.name} nimmt eine Hypothek auf ${TILES[a.tile].name} auf`);
      break;
    }
    case 'unmortgage': {
      const pr = g.props[a.tile];
      if (!pr || pr.owner !== pid || !pr.mortgaged) return fail('Nicht möglich');
      const cost = unmortgageCost(a.tile);
      if (p.money < cost) return fail('Zu wenig Geld');
      charge(g, ev, p, cost, null, 'Hypothek tilgen');
      pr.mortgaged = false;
      ev.push({ t: 'mortgage', tile: a.tile, on: false });
      log(g, `🏦 ${p.name} löst die Hypothek auf ${TILES[a.tile].name} ab`);
      break;
    }
    case 'endTurn': {
      if (!isCur || g.stage !== 'end') return fail('Du kannst den Zug noch nicht beenden');
      if (anyoneInDebt) return fail('Jemand hat noch Schulden!');
      nextTurn(g, ev);
      break;
    }
    case 'bankrupt': {
      if (p.money >= 0) return fail('Du bist nicht pleite');
      bankrupt(g, ev, p);
      break;
    }
    case 'tradePropose': {
      if (!isCur || g.trade) return fail('Handel nicht möglich');
      const tr = { from: pid, to: a.to, give: { money: Math.floor(a.give?.money || 0), tiles: a.give?.tiles || [], cards: a.give?.cards || 0 }, get: { money: Math.floor(a.get?.money || 0), tiles: a.get?.tiles || [], cards: a.get?.cards || 0 } };
      if (!tradeValid(g, tr)) return fail('Ungültiges Angebot');
      g.trade = tr; p.lastTradeTurn = g.turnNo;
      p.offers = p.offers || {}; tr.get.tiles.forEach(i => { p.offers[i] = g.turnNo; });
      ev.push({ t: 'trade', from: pid, to: a.to });
      log(g, `🤝 ${p.name} macht ${pl(g, a.to).name} ein Angebot`);
      break;
    }
    case 'tradeCancel': {
      if (!g.trade || g.trade.from !== pid) return fail('Kein Angebot');
      g.trade = null; break;
    }
    case 'tradeAnswer': {
      const tr = g.trade;
      if (!tr || tr.to !== pid) return fail('Kein Angebot');
      g.trade = null;
      if (!a.accept) { log(g, `❌ ${p.name} lehnt das Angebot ab`); ev.push({ t: 'tradeDone', ok: false }); break; }
      if (!tradeValid(g, tr)) { log(g, `❌ Handel nicht mehr gültig`); break; }
      const A = pl(g, tr.from), B = p;
      tr.give.tiles.forEach(i => { g.props[i].owner = B.id; });
      tr.get.tiles.forEach(i => { g.props[i].owner = A.id; });
      if (tr.give.money) { A.money -= tr.give.money; B.money += tr.give.money; ev.push({ t: 'money', p: A.id, delta: -tr.give.money }, { t: 'money', p: B.id, delta: tr.give.money }); }
      if (tr.get.money) { B.money -= tr.get.money; A.money += tr.get.money; ev.push({ t: 'money', p: B.id, delta: -tr.get.money }, { t: 'money', p: A.id, delta: tr.get.money }); }
      A.jailCards += (tr.get.cards || 0) - (tr.give.cards || 0);
      B.jailCards += (tr.give.cards || 0) - (tr.get.cards || 0);
      ev.push({ t: 'tradeDone', ok: true, from: A.id, to: B.id });
      log(g, `✅ DEAL! ${A.name} und ${B.name} haben gehandelt`);
      break;
    }
    default: return fail('Unbekannte Aktion');
  }
  g.seq++;
  return { ok: true, events: ev };
}

// Spieler verlässt das Spiel (z. B. Verbindung weg und Host entfernt ihn)
export function removePlayer(g, pid) {
  const ev = [];
  const p = pl(g, pid);
  if (!p) return ev;
  if (g.phase === 'lobby') { g.players = g.players.filter(x => x.id !== pid); return ev; }
  if (!p.bankrupt) { p.creditor = null; p.money = Math.min(p.money, -1); bankrupt(g, ev, p); }
  g.seq++;
  return ev;
}
