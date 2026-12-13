// Peer-to-Peer-Multiplayer über PeerJS (WebRTC). Kein eigener Server nötig.
// Der Host hält den Spielzustand, alle anderen schicken nur Aktionen.
const PREFIX = 'citytycoon3d-v1-';

function peerOptions() {
  const q = new URLSearchParams(location.search);
  const o = { debug: 1 };
  if (q.get('peerhost')) { // eigener PeerServer (optional)
    o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.path = q.get('peerpath') || '/'; o.secure = q.get('peersecure') !== '0';
  }
  return o;
}

export function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export class HostNet {
  constructor(code, { onOpen, onError, onMessage, onLeave }) {
    this.code = code; this.conns = new Map();
    this.peer = new window.Peer(PREFIX + code, peerOptions());
    this.peer.on('open', () => onOpen && onOpen(code));
    this.peer.on('error', (e) => onError && onError(e));
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch (e) { /* */ } });
    this.peer.on('connection', (conn) => {
      conn.on('open', () => { this.conns.set(conn.connectionId, conn); });
      conn.on('data', (msg) => onMessage(conn.connectionId, msg));
      const leave = () => { if (this.conns.delete(conn.connectionId)) onLeave(conn.connectionId); };
      conn.on('close', leave); conn.on('error', leave);
    });
  }
  send(cid, msg) { const c = this.conns.get(cid); if (c && c.open) c.send(msg); }
  broadcast(msg) { for (const c of this.conns.values()) if (c.open) c.send(msg); }
  destroy() { this.peer.destroy(); }
}

export class ClientNet {
  constructor(code, { onOpen, onError, onMessage, onClose }) {
    this.peer = new window.Peer(peerOptions());
    this.closed = false;
    this.peer.on('open', () => {
      const conn = this.conn = this.peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
      const t = setTimeout(() => { if (!conn.open) onError && onError({ type: 'timeout' }); }, 15000);
      conn.on('open', () => { clearTimeout(t); onOpen && onOpen(); });
      conn.on('data', onMessage);
      conn.on('close', () => { if (!this.closed) onClose && onClose(); });
      conn.on('error', (e) => onError && onError(e));
    });
    this.peer.on('error', (e) => onError && onError(e));
  }
  send(msg) { if (this.conn && this.conn.open) this.conn.send(msg); }
  destroy() { this.closed = true; this.peer.destroy(); }
}
