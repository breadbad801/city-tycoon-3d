// Multiplayer über zwei Wege:
//  1) PeerJS / WebRTC – direkte Verbindung (schnell)
//  2) Relay über öffentliche MQTT-Server (WebSocket) – klappt auch, wenn WebRTC
//     im Handynetz, Schul- oder Firmen-WLAN blockiert ist.
// Der Host lauscht auf beiden Wegen, Clients nehmen, was zuerst klappt.
const PREFIX = 'citytycoon3d-v1-';
const Q = new URLSearchParams(location.search);
const BROKERS = Q.get('mqtt') ? [Q.get('mqtt')] : [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const FORCE = Q.get('transport'); // 'p2p' | 'relay' (zum Testen / bei Problemen)
const topic = (code) => 'citytycoon3d/v1/' + code;
const rid = () => Math.random().toString(36).slice(2, 12);

function peerOptions() {
  const o = { debug: 1 };
  if (Q.get('peerhost')) {
    o.host = Q.get('peerhost'); o.port = +(Q.get('peerport') || 443); o.path = Q.get('peerpath') || '/'; o.secure = Q.get('peersecure') !== '0';
  }
  return o;
}
const hasPeer = () => FORCE !== 'relay' && !!window.Peer && !!window.RTCPeerConnection;
const hasRelay = () => FORCE !== 'p2p' && !!window.mqtt;
function mqttConnect(url, opts) {
  return window.mqtt.connect(url, { clean: true, connectTimeout: 8000, reconnectPeriod: 3000, keepalive: 30, clientId: 'ct_' + rid(), ...opts });
}

export function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export class HostNet {
  constructor(code, { onOpen, onError, onMessage, onLeave, onStatus }) {
    this.code = code; this.T = topic(code);
    this.cb = { onOpen, onError, onMessage, onLeave, onStatus };
    this.conns = new Map();   // PeerJS-Verbindungen
    this.relay = new Map();   // cid -> { last }
    this.brokers = [];        // { client, ok }
    this.peerOk = false; this.opened = false; this.dead = false; this.peerTries = 0;
    if (hasPeer()) this.startPeer();
    if (hasRelay()) this.startRelay();
    if (!hasPeer() && !hasRelay()) setTimeout(() => onError && onError({ type: 'network' }), 0);
    this.hb = setInterval(() => this.heartbeat(), 4000);
  }
  status() {
    const relay = this.brokers.filter(b => b.ok).length;
    this.cb.onStatus && this.cb.onStatus({ p2p: this.peerOk, relay });
    if (!this.opened && (this.peerOk || relay)) { this.opened = true; this.cb.onOpen && this.cb.onOpen(this.code); }
  }
  startPeer() {
    if (this.dead) return;
    const peer = this.peer = new window.Peer(PREFIX + this.code, peerOptions());
    peer.on('open', () => { this.peerOk = true; this.status(); });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && this.peerTries++ < 8) { peer.destroy(); setTimeout(() => this.startPeer(), 3000); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { this.peerOk = false; this.status(); }
      if (e.type !== 'peer-unavailable') console.warn('peer', e.type);
    });
    peer.on('disconnected', () => { this.peerOk = false; this.status(); setTimeout(() => { try { if (!this.dead && !peer.destroyed) peer.reconnect(); } catch (e) { /* */ } }, 2000); });
    peer.on('connection', (conn) => {
      conn.on('open', () => { this.conns.set(conn.connectionId, conn); });
      conn.on('data', (msg) => this.cb.onMessage(conn.connectionId, msg));
      const leave = () => { if (this.conns.delete(conn.connectionId)) this.cb.onLeave(conn.connectionId); };
      conn.on('close', leave); conn.on('error', leave);
    });
  }
  startRelay() {
    BROKERS.forEach((url) => {
      const b = { client: null, ok: false };
      try { b.client = mqttConnect(url); } catch (e) { return; }
      b.client.on('connect', () => { b.ok = true; b.client.subscribe(this.T + '/h'); this.status(); });
      b.client.on('close', () => { if (b.ok) { b.ok = false; this.status(); } });
      b.client.on('error', () => { /* reconnect läuft automatisch */ });
      b.client.on('message', (_t, buf) => {
        let pkt; try { pkt = JSON.parse(buf.toString()); } catch (e) { return; }
        if (!pkt || typeof pkt.cid !== 'string' || !pkt.m) return;
        const cid = 'mq_' + pkt.cid.replace(/[^a-z0-9]/gi, '').slice(0, 20);
        const known = this.relay.get(cid);
        if (pkt.m.type === 'bye') { if (known) { this.relay.delete(cid); this.cb.onLeave(cid); } return; }
        this.relay.set(cid, { last: Date.now(), broker: b, raw: pkt.cid });
        if (pkt.m.type === 'ping') return;
        this.cb.onMessage(cid, pkt.m);
      });
      this.brokers.push(b);
    });
  }
  heartbeat() {
    const now = Date.now();
    for (const [cid, r] of this.relay) if (now - r.last > 16000) { this.relay.delete(cid); this.cb.onLeave(cid); }
    this.pubAll({ type: 'hb' });
  }
  pubAll(msg) {
    const data = JSON.stringify(msg);
    // nur an Server senden, auf denen auch Clients sind (spart Daten)
    const used = new Set([...this.relay.values()].map(r => r.broker));
    for (const b of this.brokers) if (b.ok && (used.has(b) || msg.type === 'hb')) b.client.publish(this.T + '/all', data);
  }
  send(cid, msg) {
    const c = this.conns.get(cid); if (c && c.open) { c.send(msg); return; }
    const r = this.relay.get(cid);
    if (r && r.broker.ok) r.broker.client.publish(this.T + '/c/' + r.raw, JSON.stringify(msg));
  }
  broadcast(msg) {
    for (const c of this.conns.values()) if (c.open) c.send(msg);
    if (this.relay.size) this.pubAll(msg);
  }
  destroy() {
    this.dead = true; clearInterval(this.hb);
    try { this.peer?.destroy(); } catch (e) { /* */ }
    this.brokers.forEach(b => { try { b.client.end(true); } catch (e) { /* */ } });
  }
}

export class ClientNet {
  constructor(code, { onOpen, onError, onMessage, onClose }) {
    this.code = code.toUpperCase(); this.T = topic(this.code);
    this.cb = { onOpen, onError, onMessage, onClose };
    this.mode = null; this.closed = false; this.id = rid();
    if (hasPeer()) this.tryPeer();
    // Relay starten, wenn P2P nicht schnell klappt (oder gar nicht verfügbar ist)
    this.relayTimer = setTimeout(() => this.tryRelay(), hasPeer() ? 5000 : 0);
  }
  use(mode) {
    if (this.mode || this.closed) return false;
    this.mode = mode; clearTimeout(this.relayTimer);
    if (mode === 'relay') { try { this.peer?.destroy(); } catch (e) { /* */ } }
    else this.stopRelay();
    // Antwortet der Host nicht, ist der Raum wohl weg
    this.answerTimer = setTimeout(() => { if (!this.gotAnswer) this.cb.onError && this.cb.onError({ type: 'peer-unavailable' }); }, 12000);
    this.cb.onOpen && this.cb.onOpen(mode);
    return true;
  }
  got(msg) {
    this.gotAnswer = true; this.lastHost = Date.now();
    if (msg && msg.type === 'hb') return;
    this.cb.onMessage(msg);
  }
  tryPeer() {
    const peer = this.peer = new window.Peer(peerOptions());
    peer.on('open', () => {
      const conn = this.conn = peer.connect(PREFIX + this.code, { reliable: true });
      conn.on('open', () => { if (!this.use('p2p')) conn.close(); });
      conn.on('data', (m) => this.got(m));
      conn.on('close', () => { if (this.mode === 'p2p' && !this.closed) { this.closed = true; this.cb.onClose && this.cb.onClose(); } });
    });
    peer.on('error', (e) => {
      if (this.mode) return;
      // Host nicht per P2P erreichbar -> sofort Relay probieren
      clearTimeout(this.relayTimer); this.tryRelay();
    });
  }
  tryRelay(i = 0) {
    if (this.mode || this.closed || this.mq || !hasRelay()) {
      if (!hasRelay() && !this.mode && !hasPeer()) this.cb.onError && this.cb.onError({ type: 'network' });
      return;
    }
    if (i >= BROKERS.length) { this.cb.onError && this.cb.onError({ type: 'timeout' }); return; }
    const c = mqttConnect(BROKERS[i], { reconnectPeriod: 0, will: { topic: this.T + '/h', payload: JSON.stringify({ cid: this.id, m: { type: 'bye' } }), qos: 0, retain: false } });
    let done = false;
    const next = () => { if (done) return; done = true; try { c.end(true); } catch (e) { /* */ } this.mq = null; this.tryRelay(i + 1); };
    const to = setTimeout(next, 7000);
    c.on('connect', () => {
      clearTimeout(to); done = true;
      c.subscribe([this.T + '/all', this.T + '/c/' + this.id], () => {
        if (!this.use('relay')) { c.end(true); return; }
        this.pingTimer = setInterval(() => {
          this.pub({ type: 'ping' });
          if (this.gotAnswer && Date.now() - this.lastHost > 20000 && !this.closed) { this.closed = true; this.cb.onClose && this.cb.onClose(); }
        }, 4000);
      });
    });
    c.on('message', (_t, buf) => { if (this.mode !== 'relay') return; let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; } this.got(m); });
    c.on('error', () => { if (!this.mode) { clearTimeout(to); next(); } });
    c.on('close', () => { if (this.mode === 'relay' && !this.closed) { this.closed = true; this.cb.onClose && this.cb.onClose(); } });
    this.mq = c;
  }
  pub(m) { if (this.mq && this.mq.connected) this.mq.publish(this.T + '/h', JSON.stringify({ cid: this.id, m })); }
  stopRelay() { clearInterval(this.pingTimer); try { this.mq?.end(true); } catch (e) { /* */ } this.mq = null; }
  send(msg) {
    if (this.mode === 'p2p' && this.conn?.open) this.conn.send(msg);
    else if (this.mode === 'relay') this.pub(msg);
  }
  destroy() {
    this.closed = true; clearTimeout(this.relayTimer); clearTimeout(this.answerTimer);
    if (this.mode === 'relay') this.pub({ type: 'bye' });
    try { this.peer?.destroy(); } catch (e) { /* */ }
    this.stopRelay();
  }
}
