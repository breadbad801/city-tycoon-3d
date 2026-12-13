// Einfache, aber freche Bot-KI
import { TILES, GROUPS, groupTiles } from './board.js';
import { canBuild, canSell, canMortgage, unmortgageCost, ownsGroup } from './game.js';

function tileValue(g, i, forPid, gaining) {
  const t = TILES[i];
  let v = t.price;
  if (t.group) {
    const gt = groupTiles(t.group);
    const owned = gt.filter(j => g.props[j].owner === forPid).length + (gaining ? 1 : 0);
    if (owned === gt.length) v *= 3;
    else if (owned === gt.length - 1) v *= 1.5;
  }
  return v;
}

function evaluateTrade(g, pid) {
  const tr = g.trade;
  let gain = tr.give.money + (tr.give.cards || 0) * 50;
  let loss = tr.get.money + (tr.get.cards || 0) * 50;
  tr.give.tiles.forEach(i => { gain += tileValue(g, i, pid, true); });
  tr.get.tiles.forEach(i => {
    loss += tileValue(g, i, pid, false);
    // Gegner bekommt dadurch ein komplettes Set? -> teuer
    const t = TILES[i];
    if (t.group && groupTiles(t.group).every(j => j === i || g.props[j].owner === tr.from || tr.give.tiles.includes(j))) loss += t.price * 1.2;
  });
  return gain >= loss * 1.15;
}

export function botDecide(g, pid) {
  if (g.phase !== 'playing') return null;
  const p = g.players.find(x => x.id === pid);
  if (!p || p.bankrupt) return null;
  const mine = g.props.map((pr, i) => (pr && pr.owner === pid ? i : -1)).filter(i => i >= 0);

  // Schulden
  if (p.money < 0) {
    const sell = mine.filter(i => canSell(g, pid, i)).sort((a, b) => GROUPS[TILES[b].group].houseCost - GROUPS[TILES[a].group].houseCost)[0];
    if (sell !== undefined) return { type: 'sell', tile: sell };
    const mort = mine.filter(i => canMortgage(g, pid, i)).sort((a, b) => TILES[a].price - TILES[b].price)[0];
    if (mort !== undefined) return { type: 'mortgage', tile: mort };
    return { type: 'bankrupt' };
  }

  // Handelsangebot an mich
  if (g.trade && g.trade.to === pid) return { type: 'tradeAnswer', accept: evaluateTrade(g, pid) };

  const isCur = g.players[g.turn].id === pid;
  if (!isCur) return null;
  if (g.trade && g.trade.from === pid) return null;

  const reserve = 150 + g.round * 10;
  // Hypotheken ablösen wenn reich
  const unm = mine.find(i => g.props[i].mortgaged && p.money - unmortgageCost(i) > reserve + 300);
  if (unm !== undefined && g.stage !== 'buy') return { type: 'unmortgage', tile: unm };
  // Bauen (teuerste zuerst)
  if (g.stage !== 'buy') {
    const build = mine.filter(i => canBuild(g, pid, i) && p.money - GROUPS[TILES[i].group].houseCost > reserve)
      .sort((a, b) => TILES[b].price - TILES[a].price)[0];
    if (build !== undefined) return { type: 'build', tile: build };
  }

  if (g.stage === 'roll') {
    if (p.inJail) {
      if (p.jailCards > 0) return { type: 'useCard' };
      if (p.money > 400 && g.round < 20) return { type: 'payJail' };
    }
    return { type: 'roll' };
  }
  if (g.stage === 'buy') {
    const t = TILES[g.pending.tile];
    const completes = t.group && groupTiles(t.group).every(j => j === t.index || g.props[j].owner === pid);
    if (p.money >= t.price && (p.money - t.price >= 80 || completes)) return { type: 'buy' };
    return { type: 'decline' };
  }
  // Selbst ein Angebot machen, um ein Set zu vervollständigen
  if (g.stage === 'end' && !g.trade && p.lastTradeTurn !== g.turnNo) {
    const offer = findTrade(g, p);
    if (offer) return offer;
  }
  if (g.stage === 'end') {
    if (g.players.some(x => !x.bankrupt && x.money < 0)) return null; // warten
    return { type: 'endTurn' };
  }
  return null;
}

function findTrade(g, p) {
  for (const grp of Object.keys(GROUPS)) {
    const gt = groupTiles(grp);
    const mine = gt.filter(j => g.props[j].owner === p.id);
    const missing = gt.filter(j => g.props[j].owner !== p.id);
    if (mine.length < gt.length - 1 || missing.length !== 1) continue;
    const i = missing[0], owner = g.props[i].owner;
    if (owner === null || gt.some(j => g.props[j].houses > 0)) continue;
    if (g.turnNo - (p.offers?.[i] ?? -999) < g.players.length * 4) continue; // nicht nerven
    const other = g.players.find(x => x.id === owner);
    if (!other || other.bankrupt) continue;
    const money = Math.ceil(TILES[i].price * (2.4 + Math.random() * 0.6) / 10) * 10;
    if (p.money - money < 150) continue;
    return { type: 'tradePropose', to: owner, give: { money, tiles: [] }, get: { money: 0, tiles: [i] } };
  }
  return null;
}

export const BOT_NAMES = ['Bot Kevin', 'Bot Chantal', 'Bot Jürgen', 'Bot Mandy', 'Bot Dieter', 'Bot Jacqueline', 'Bot Horst'];
export { ownsGroup };
