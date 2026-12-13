// 3D-Welt: Brett, Skyline, Spielfiguren, Würfel, Wolkenkratzer, Partikel
import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.js';
import { EffectComposer } from '../lib/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../lib/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/postprocessing/OutputPass.js';
import { TILES, GROUPS, JAIL_INDEX } from './board.js';

const S = 12.2, H = S / 2, CORNER = 1.6, TOP = 0.2;
const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function tileInfo(i) {
  const side = Math.floor(i / 10), k = i % 10;
  const c = H - CORNER / 2;
  if (k === 0) {
    const corners = [[c, c], [-c, c], [-c, -c], [c, -c]];
    return { x: corners[side][0], z: corners[side][1], side, corner: true, rot: [0, Math.PI / 2, Math.PI, -Math.PI / 2][side] };
  }
  const off = H - CORNER - (k - 0.5);
  if (side === 0) return { x: off, z: c, side, rot: 0 };
  if (side === 1) return { x: -c, z: off, side, rot: Math.PI / 2 };
  if (side === 2) return { x: -off, z: -c, side, rot: Math.PI };
  return { x: c, z: -off, side, rot: -Math.PI / 2 };
}
// Richtung nach außen (Brettkante) für jedes Feld
function outward(side) { return [[0, 1], [-1, 0], [0, -1], [1, 0]][side]; }

// ---------- Canvas-Textur fürs Brett ----------
function drawBoard() {
  const N = 2560, k = N / S;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const c = cv.getContext('2d');
  // Hintergrund
  const bg = c.createRadialGradient(N / 2, N / 2, 50, N / 2, N / 2, N * 0.75);
  bg.addColorStop(0, '#2a1b5e'); bg.addColorStop(0.6, '#140f33'); bg.addColorStop(1, '#0a0820');
  c.fillStyle = bg; c.fillRect(0, 0, N, N);
  // Mitte: Gitter
  c.save(); c.strokeStyle = 'rgba(120,90,255,0.15)'; c.lineWidth = 2;
  for (let x = CORNER * k; x < N - CORNER * k; x += k / 2) { c.beginPath(); c.moveTo(x, CORNER * k); c.lineTo(x, N - CORNER * k); c.stroke(); c.beginPath(); c.moveTo(CORNER * k, x); c.lineTo(N - CORNER * k, x); c.stroke(); }
  c.restore();
  // Logo
  c.save(); c.translate(N / 2, N / 2); c.rotate(-Math.PI / 4);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `900 ${k * 1.25}px "Arial Black", Impact, sans-serif`;
  c.shadowColor = '#ff2fd6'; c.shadowBlur = 60;
  const lg = c.createLinearGradient(-k * 4, 0, k * 4, 0);
  lg.addColorStop(0, '#ff3d6e'); lg.addColorStop(0.5, '#ffd23d'); lg.addColorStop(1, '#2ee6ff');
  c.fillStyle = lg; c.fillText('CITY', 0, -k * 0.75);
  c.fillText('TYCOON', 0, k * 0.55);
  c.shadowBlur = 20; c.shadowColor = '#2ee6ff';
  c.font = `700 ${k * 0.32}px Arial, sans-serif`; c.fillStyle = '#ffffff';
  c.fillText('★ DIE WELT GEHÖRT DIR ★', 0, k * 1.45);
  c.restore();
  // Kartenstapel
  const pile = (x, y, rot, label, col) => {
    c.save(); c.translate(x * k + N / 2, y * k + N / 2); c.rotate(rot);
    c.strokeStyle = col; c.lineWidth = 6; c.shadowColor = col; c.shadowBlur = 30; c.setLineDash([18, 12]);
    roundRect(c, -k * 1.1, -k * 0.7, k * 2.2, k * 1.4, 20); c.stroke(); c.setLineDash([]);
    c.fillStyle = col; c.font = `900 ${k * 0.3}px Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, 0, 0); c.restore();
  };
  pile(-2.6, -2.6, -Math.PI / 4, 'EREIGNIS', '#ff9a1f');
  pile(2.6, 2.6, -Math.PI / 4, 'JACKPOT', '#2ee6ff');

  TILES.forEach((t, i) => {
    const ti = tileInfo(i);
    c.save();
    c.translate((ti.x + H) * k, (ti.z + H) * k);
    if (ti.corner) { c.rotate(ti.rot); drawCorner(c, t, CORNER * k); }
    else { c.rotate(ti.rot); drawTile(c, t, k, CORNER * k); }
    c.restore();
  });
  // äußerer Rahmen
  c.strokeStyle = '#8a6bff'; c.lineWidth = 10; c.shadowColor = '#8a6bff'; c.shadowBlur = 30;
  c.strokeRect(5, 5, N - 10, N - 10);
  c.strokeRect(CORNER * k, CORNER * k, N - 2 * CORNER * k, N - 2 * CORNER * k);
  return cv;
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function wrap(c, text, maxW) {
  const words = text.split(/[\s-]/); const lines = []; let line = '';
  words.forEach(w => { const test = line ? line + ' ' + w : w; if (c.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; });
  if (line) lines.push(line); return lines;
}
function drawTile(c, t, w, d) {
  // lokales Koordinatensystem: x quer, y Richtung außen (+), Farbband innen (−)
  const x0 = -w / 2, y0 = -d / 2;
  c.fillStyle = '#1c1745'; c.fillRect(x0, y0, w, d);
  c.strokeStyle = 'rgba(160,140,255,0.55)'; c.lineWidth = 3; c.strokeRect(x0 + 1.5, y0 + 1.5, w - 3, d - 3);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
  const title = (txt, y, size, col = '#fff') => {
    c.font = `800 ${size}px Arial, sans-serif`; c.fillStyle = col;
    const lines = wrap(c, txt, w * 0.9); lines.forEach((l, j) => c.fillText(l, 0, y + (j - (lines.length - 1) / 2) * size * 1.05));
  };
  const price = (p) => { c.font = `700 ${w * 0.15}px Arial, sans-serif`; c.fillStyle = '#ffe680'; c.fillText(p + ' €', 0, d / 2 - w * 0.17); };
  if (t.type === 'city') {
    const col = GROUPS[t.group].color;
    const g = c.createLinearGradient(0, y0, 0, y0 + d * 0.26);
    g.addColorStop(0, col); g.addColorStop(1, shade(col, -0.35));
    c.fillStyle = g; c.fillRect(x0 + 3, y0 + 3, w - 6, d * 0.26);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(x0 + 3, y0 + 3, w - 6, d * 0.06);
    title(t.name.toUpperCase(), y0 + d * 0.45, w * (t.name.length > 9 ? 0.14 : 0.17));
    c.font = `600 ${w * 0.1}px Arial, sans-serif`; c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText(t.country, 0, y0 + d * 0.66);
    price(t.price);
  } else if (t.type === 'airport') {
    title('FLUGHAFEN', y0 + d * 0.16, w * 0.13, '#9fd7ff');
    drawPlane(c, 0, y0 + d * 0.42, w * 0.3);
    title(t.code, y0 + d * 0.66, w * 0.2, '#fff');
    price(t.price);
  } else if (t.type === 'utility') {
    title(t.name.toUpperCase(), y0 + d * 0.17, w * 0.12, '#b9ffcf');
    if (t.icon === '☀') drawSun(c, 0, y0 + d * 0.47, w * 0.2); else drawBolt(c, 0, y0 + d * 0.47, w * 0.25);
    price(t.price);
  } else if (t.type === 'event' || t.type === 'jackpot') {
    const col = t.type === 'event' ? '#ff9a1f' : '#2ee6ff';
    title(t.name, y0 + d * 0.18, w * 0.15, col);
    c.font = `900 ${w * 0.6}px Arial Black, Arial, sans-serif`; c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 25;
    c.fillText(t.type === 'event' ? '?' : '★', 0, y0 + d * 0.58); c.shadowBlur = 0;
  } else if (t.type === 'tax') {
    title(t.name.toUpperCase(), y0 + d * 0.2, w * 0.12, '#ff8a8a');
    c.font = `900 ${w * 0.45}px Arial, sans-serif`; c.fillStyle = '#ff5c5c'; c.fillText('%', 0, y0 + d * 0.5);
    c.font = `700 ${w * 0.15}px Arial, sans-serif`; c.fillStyle = '#ffe680'; c.fillText('−' + t.amount + ' €', 0, d / 2 - w * 0.17);
  }
}
function drawCorner(c, t, s) {
  const x0 = -s / 2;
  const cols = { go: ['#0f5a2e', '#2bff88'], jail: ['#3d1010', '#ff9a1f'], parking: ['#0e3a5a', '#2ee6ff'], gotojail: ['#4a0d2a', '#ff3d6e'] }[t.type];
  const g = c.createRadialGradient(0, 0, 10, 0, 0, s * 0.8); g.addColorStop(0, cols[0]); g.addColorStop(1, '#100c2a');
  c.fillStyle = g; c.fillRect(x0, x0, s, s);
  c.strokeStyle = cols[1]; c.lineWidth = 6; c.shadowColor = cols[1]; c.shadowBlur = 25; c.strokeRect(x0 + 6, x0 + 6, s - 12, s - 12); c.shadowBlur = 0;
  c.save(); c.rotate(Math.PI / 4 * (t.type === 'go' ? -1 : -1));
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = cols[1]; c.shadowColor = cols[1]; c.shadowBlur = 30;
  const big = t.type === 'go' ? 0.24 : t.type === 'gotojail' ? 0.1 : 0.14;
  c.font = `900 ${s * big}px "Arial Black", Arial, sans-serif`;
  const lines = t.name.split(' ');
  if (t.type === 'gotojail') { c.fillText('AB IN DEN', 0, -s * 0.12); c.font = `900 ${s * 0.17}px "Arial Black", Arial, sans-serif`; c.fillText('KNAST!', 0, s * 0.06); }
  else lines.forEach((l, j) => c.fillText(l, 0, (j - (lines.length - 1) / 2) * s * big * 1.1 - s * 0.05));
  c.shadowBlur = 0; c.fillStyle = '#fff'; c.font = `700 ${s * 0.065}px Arial, sans-serif`;
  if (t.sub) c.fillText(t.sub, 0, s * 0.2);
  if (t.type === 'go') { c.font = `900 ${s * 0.2}px Arial, sans-serif`; c.fillStyle = '#2bff88'; c.fillText('➜', 0, s * 0.33); }
  c.restore();
  if (t.type === 'jail') { // Gitter
    c.strokeStyle = 'rgba(255,154,31,0.7)'; c.lineWidth = 5;
    for (let i = 0; i < 6; i++) { const x = -s * 0.42 + i * s * 0.06; c.beginPath(); c.moveTo(x, -s * 0.42); c.lineTo(x, -s * 0.1); c.stroke(); }
  }
}
function drawPlane(c, x, y, s) {
  c.save(); c.translate(x, y); c.rotate(-Math.PI / 4); c.fillStyle = '#9fd7ff'; c.shadowColor = '#2ee6ff'; c.shadowBlur = 20;
  c.beginPath(); c.ellipse(0, 0, s * 0.12, s, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.moveTo(0, -s * 0.2); c.lineTo(s * 0.95, s * 0.15); c.lineTo(s * 0.95, s * 0.3); c.lineTo(0, s * 0.1); c.lineTo(-s * 0.95, s * 0.3); c.lineTo(-s * 0.95, s * 0.15); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(0, s * 0.6); c.lineTo(s * 0.4, s * 0.85); c.lineTo(-s * 0.4, s * 0.85); c.closePath(); c.fill();
  c.restore();
}
function drawSun(c, x, y, r) {
  c.save(); c.translate(x, y); c.fillStyle = '#ffd23d'; c.shadowColor = '#ffd23d'; c.shadowBlur = 25;
  c.beginPath(); c.arc(0, 0, r * 0.55, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#ffd23d'; c.lineWidth = r * 0.14; c.lineCap = 'round';
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.beginPath(); c.moveTo(Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); c.stroke(); }
  c.restore();
}
function drawBolt(c, x, y, s) {
  c.save(); c.translate(x, y); c.fillStyle = '#7cff4d'; c.shadowColor = '#7cff4d'; c.shadowBlur = 25;
  c.beginPath(); c.moveTo(s * 0.15, -s); c.lineTo(-s * 0.45, s * 0.1); c.lineTo(-s * 0.02, s * 0.1); c.lineTo(-s * 0.2, s); c.lineTo(s * 0.45, -s * 0.15); c.lineTo(s * 0.03, -s * 0.15); c.closePath(); c.fill();
  c.restore();
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + v * amt)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function windowTexture(lit = 0.6, cols = 4, rows = 10) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, 64, 128);
  const cw = 64 / cols, rh = 128 / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (Math.random() < lit) { const v = 180 + Math.random() * 75; c.fillStyle = `rgb(${v},${v * 0.9},${v * 0.7})`; c.fillRect(x * cw + 3, y * rh + 3, cw - 6, rh - 5); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
}

function dieTexture(n) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#fdfbff'; c.fillRect(0, 0, 128, 128);
  const pos = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
  pos.forEach(([x, y]) => { c.fillStyle = n === 1 ? '#ff2f5b' : '#1b1240'; c.beginPath(); c.arc(x, y, n === 1 ? 17 : 12, 0, Math.PI * 2); c.fill(); });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- Spielfiguren ----------
function makeTokenMesh(kind, color) {
  const col = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({ color: col, metalness: 0.55, roughness: 0.22, emissive: col, emissiveIntensity: 0.35 });
  const g = new THREE.Group();
  const add = (geo, m = mat) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; g.add(me); return me; };
  const extr = (shape, depth = 0.12) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3 }).center();
  switch (kind) {
    case 'rocket': {
      add(new THREE.CylinderGeometry(0.1, 0.12, 0.38, 16)).position.y = 0.3;
      add(new THREE.ConeGeometry(0.1, 0.2, 16)).position.y = 0.59;
      for (let i = 0; i < 3; i++) { const f = add(new THREE.BoxGeometry(0.03, 0.16, 0.14)); const a = i * Math.PI * 2 / 3; f.position.set(Math.cos(a) * 0.12, 0.16, Math.sin(a) * 0.12); f.rotation.y = -a; }
      const flame = add(new THREE.ConeGeometry(0.07, 0.18, 12), new THREE.MeshBasicMaterial({ color: 0xffa020 })); flame.rotation.x = Math.PI; flame.position.y = 0.04; flame.name = 'flame';
      break;
    }
    case 'diamond': { const m = add(new THREE.OctahedronGeometry(0.22)); m.scale.set(1, 1.4, 1); m.position.y = 0.38; break; }
    case 'crown': {
      add(new THREE.CylinderGeometry(0.2, 0.17, 0.16, 20, 1, true)).position.y = 0.22;
      for (let i = 0; i < 6; i++) { const s = add(new THREE.ConeGeometry(0.05, 0.16, 8)); const a = i * Math.PI / 3; s.position.set(Math.cos(a) * 0.18, 0.37, Math.sin(a) * 0.18); }
      add(new THREE.SphereGeometry(0.06, 12, 12), new THREE.MeshStandardMaterial({ color: 0xff2f5b, emissive: 0xff2f5b, emissiveIntensity: 0.6 })).position.y = 0.25;
      break;
    }
    case 'ufo': {
      const d = add(new THREE.SphereGeometry(0.26, 24, 12)); d.scale.set(1, 0.3, 1); d.position.y = 0.3;
      add(new THREE.SphereGeometry(0.12, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xbff8ff, transparent: true, opacity: 0.8, emissive: 0x2ee6ff, emissiveIntensity: 0.5 })).position.y = 0.34;
      break;
    }
    case 'star': {
      const s = new THREE.Shape();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.11 : 0.26, a = i * Math.PI / 5 + Math.PI / 2; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      add(extr(s)).position.y = 0.38; break;
    }
    case 'cube': { const m = add(new THREE.BoxGeometry(0.26, 0.26, 0.26)); m.rotation.set(Math.PI / 4, 0, Math.atan(1 / Math.SQRT2)); m.position.y = 0.36; break; }
    case 'ring': {
      add(new THREE.TorusGeometry(0.17, 0.05, 16, 32)).position.y = 0.3;
      add(new THREE.OctahedronGeometry(0.08), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.2, roughness: 0, emissive: 0x88ccff, emissiveIntensity: 0.8 })).position.y = 0.52;
      break;
    }
    default: { // heart
      const s = new THREE.Shape(); const x = 0, y = 0;
      s.moveTo(x, y - 0.22); s.bezierCurveTo(x - 0.05, y - 0.14, x - 0.27, y - 0.02, x - 0.25, y + 0.1);
      s.bezierCurveTo(x - 0.23, y + 0.24, x - 0.04, y + 0.25, x, y + 0.13);
      s.bezierCurveTo(x + 0.04, y + 0.25, x + 0.23, y + 0.24, x + 0.25, y + 0.1);
      s.bezierCurveTo(x + 0.27, y - 0.02, x + 0.05, y - 0.14, x, y - 0.22);
      add(extr(s)).position.y = 0.36;
    }
  }
  // Sockel
  add(new THREE.CylinderGeometry(0.17, 0.2, 0.06, 24), new THREE.MeshStandardMaterial({ color: 0x15102e, metalness: 0.8, roughness: 0.3, emissive: col, emissiveIntensity: 0.15 })).position.y = 0.03;
  return g;
}

function makeLabel(text, color) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const c = cv.getContext('2d');
  c.font = '800 30px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = Math.min(250, c.measureText(text).width + 30);
  c.fillStyle = 'rgba(10,8,30,0.75)'; roundRect(c, 128 - w / 2, 10, w, 44, 22); c.fill();
  c.strokeStyle = color; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff'; c.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(1.2, 0.3, 1); sp.renderOrder = 10;
  return sp;
}

// ---------- Hauptklasse ----------
export class World {
  constructor(container) {
    this.container = container;
    this.tweens = [];
    this.tokens = new Map();
    this.follow = true;
    this.quality = localStorage.getItem('ct_quality') || (matchMedia('(pointer: coarse)').matches ? 'low' : 'high');
    this.onTileClick = null;
    this.clock = new THREE.Clock();

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, this.quality === 'high' ? 2 : 1.25));
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);

    const sc = this.scene = new THREE.Scene();
    sc.background = new THREE.Color(0x07051a);
    sc.fog = new THREE.FogExp2(0x0a0626, 0.018);

    this.camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 400);
    this.camera.position.set(0, 15, 14);
    const ctl = this.controls = new OrbitControls(this.camera, r.domElement);
    ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.maxPolarAngle = Math.PI / 2.15; ctl.minDistance = 4; ctl.maxDistance = 40;
    ctl.target.set(0, 0, 0);
    this.camTarget = new THREE.Vector3();
    ctl.addEventListener('start', () => { this.userInteracting = true; });
    ctl.addEventListener('end', () => { this.userInteracting = false; this.lastInteract = performance.now(); });

    // Licht
    sc.add(new THREE.HemisphereLight(0x8c7bff, 0x1a0b30, 0.9));
    const sun = new THREE.DirectionalLight(0xfff0dd, 2.2);
    sun.position.set(8, 18, 6); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
    sun.shadow.bias = -0.0005;
    sc.add(sun);
    const p1 = new THREE.PointLight(0xff2fd6, 40, 30); p1.position.set(-8, 5, -8); sc.add(p1);
    const p2 = new THREE.PointLight(0x2ee6ff, 40, 30); p2.position.set(8, 5, 8); sc.add(p2);

    this.buildBoard();
    this.buildEnvironment();
    this.buildDice();
    this.buildFx();

    // Post-Processing (Bloom)
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyQuality();

    // Klick auf Felder
    this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2();
    let down = null;
    r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const i = this.pickTile(e); if (i !== null && this.onTileClick) this.onTileClick(i);
    });
    r.domElement.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const i = this.pickTile(e); this.setHover(i);
      r.domElement.style.cursor = i !== null ? 'pointer' : 'grab';
    });
    addEventListener('resize', () => this.resize());
    this.loop();
  }

  applyQuality() {
    const hi = this.quality === 'high';
    this.renderer.shadowMap.enabled = hi;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 2 : 1.25));
    this.skyline && (this.skyline.visible = true);
    this.resize();
  }
  setQuality(q) { this.quality = q; localStorage.setItem('ct_quality', q); this.applyQuality(); this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    // Hochkant (Handy/iPad): größeres Sichtfeld, damit das ganze Brett passt
    this.camera.fov = this.camera.aspect < 0.8 ? 68 : this.camera.aspect < 1.2 ? 55 : 45;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer?.setSize(innerWidth, innerHeight);
    this.portrait = innerHeight > innerWidth;
    if (this.inGame && this.portrait !== this.wasPortrait) this.fitCamera();
    this.wasPortrait = this.portrait;
  }
  // Kamera so setzen, dass das ganze Brett auf den Bildschirm passt (Handy, Tablet, PC)
  fitCamera() {
    this.inGame = true;
    const a = this.camera.aspect;
    // Auf schmalen Handys Brett etwas nach oben schieben (Platz für Buttons unten)
    this.targetOffset = new THREE.Vector3(0, 0, a < 0.7 ? 1.8 : 0);
    this.controls.target.copy(this.targetOffset); this.camTarget.copy(this.targetOffset);
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * a);
    if (a < 1) {
      const d = Math.max(15, 7.0 / Math.tan(hfov / 2));
      const dir = new THREE.Vector3(0, 0.93, 0.37).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    } else this.camera.position.set(this.controls.target.x, 13, this.controls.target.z + 12.5);
  }

  buildBoard() {
    const sc = this.scene;
    const base = new THREE.Mesh(new THREE.BoxGeometry(S + 0.5, 0.4, S + 0.5), new THREE.MeshStandardMaterial({ color: 0x120c30, metalness: 0.6, roughness: 0.4 }));
    base.position.y = 0; base.receiveShadow = true; sc.add(base);
    // Leuchtende Kante
    this.edgeMat = new THREE.MeshBasicMaterial({ color: 0xff2fd6 });
    const edge = new THREE.Mesh(new THREE.BoxGeometry(S + 0.56, 0.06, S + 0.56), this.edgeMat);
    edge.position.y = -0.12; sc.add(edge);
    const edge2 = new THREE.Mesh(new THREE.BoxGeometry(S + 0.8, 0.5, S + 0.8), new THREE.MeshStandardMaterial({ color: 0x0b0822, metalness: 0.9, roughness: 0.3 }));
    edge2.position.y = -0.45; sc.add(edge2);

    const tex = new THREE.CanvasTexture(drawBoard());
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const top = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.28 }));
    top.rotation.x = -Math.PI / 2; top.position.y = TOP + 0.001; top.receiveShadow = true; sc.add(top);

    // Unsichtbare Klickflächen + Besitz-Marker + Gebäude-Gruppen
    this.hit = []; this.ownerBars = []; this.buildings = []; this.mortgageMarks = [];
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    TILES.forEach((t, i) => {
      const ti = tileInfo(i);
      const w = ti.corner ? CORNER : 1, d = CORNER;
      const hm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), hitMat);
      hm.position.set(ti.x, TOP, ti.z); hm.rotation.y = -ti.rot; hm.userData.index = i;
      sc.add(hm); this.hit.push(hm);
      if (t.price) {
        const [ox, oz] = outward(ti.side);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.14), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.2 }));
        bar.position.set(ti.x + ox * (d / 2 + 0.12), TOP + 0.02, ti.z + oz * (d / 2 + 0.12)); bar.rotation.y = -ti.rot;
        bar.visible = false; sc.add(bar); this.ownerBars[i] = bar;
        const mm = new THREE.Mesh(new THREE.PlaneGeometry(0.96, d - 0.04), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
        mm.rotation.x = -Math.PI / 2; mm.rotation.z = -ti.rot; mm.position.set(ti.x, TOP + 0.01, ti.z); mm.visible = false; sc.add(mm); this.mortgageMarks[i] = mm;
        const bg = new THREE.Group(); bg.position.set(ti.x - ox * 0.52, TOP, ti.z - oz * 0.52); bg.rotation.y = -ti.rot; sc.add(bg);
        bg.userData.level = 0; this.buildings[i] = bg;
      }
    });
    // Hover-Rahmen
    this.hover = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false }));
    this.hover.rotation.x = -Math.PI / 2; this.hover.visible = false; sc.add(this.hover);
    // Ring unter aktivem Spieler
    this.activeRing = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.38, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.activeRing.rotation.x = -Math.PI / 2; this.activeRing.visible = false; sc.add(this.activeRing);
    // Topf-Anzeige in der Chill-Lounge (Münzstapel)
    this.potGroup = new THREE.Group(); const pi = tileInfo(20); this.potGroup.position.set(pi.x, TOP, pi.z); sc.add(this.potGroup);
    this.coinGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.035, 20);
    this.coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: 0.25, emissive: 0xffa000, emissiveIntensity: 0.35 });
  }

  buildEnvironment() {
    const sc = this.scene;
    // Boden mit Neon-Gitter
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x06041a, roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.7; ground.receiveShadow = true; sc.add(ground);
    const grid = new THREE.GridHelper(200, 100, 0x5a2bff, 0x2a1670); grid.position.y = -0.69; grid.material.transparent = true; grid.material.opacity = 0.35; sc.add(grid);
    // Skyline rundherum
    const count = 520;
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const mats = [0.5, 0.35, 0.7].map(l => new THREE.MeshStandardMaterial({ color: 0x0d0a26, emissive: 0xffffff, emissiveMap: windowTexture(l), emissiveIntensity: 0.9, roughness: 0.6, metalness: 0.3 }));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const neon = [0xff2fd6, 0x2ee6ff, 0xffd23d, 0x7cff4d, 0xb36bff];
    this.skyline = new THREE.Group();
    mats.forEach((mat, mi) => {
      const im = new THREE.InstancedMesh(geo, mat, count / 3);
      for (let i = 0; i < count / 3; i++) {
        const a = Math.random() * Math.PI * 2, r = 13 + Math.pow(Math.random(), 0.7) * 45;
        const h = (1.5 + Math.random() * 5) * (1 + (r - 13) / 18) * (Math.random() < 0.08 ? 2.2 : 1);
        const w = 0.8 + Math.random() * 1.8;
        v.set(Math.cos(a) * r, -0.7, Math.sin(a) * r); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI); s.set(w, h, w * (0.7 + Math.random() * 0.6));
        m4.compose(v, q, s); im.setMatrixAt(i, m4);
        im.setColorAt(i, new THREE.Color(neon[(i + mi) % neon.length]).lerp(new THREE.Color(0xffffff), 0.55));
      }
      this.skyline.add(im);
    });
    sc.add(this.skyline);
    // Sterne
    const sg = new THREE.BufferGeometry(); const sp = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) { const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.45, r = 150; sp[i * 3] = r * Math.sin(ph) * Math.cos(th); sp[i * 3 + 1] = r * Math.cos(ph) + 5; sp[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th); }
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, sizeAttenuation: true, fog: false }));
    sc.add(this.stars);
    // Fliegende Flugzeuge (Lichtpunkte)
    this.planes = [];
    for (let i = 0; i < 4; i++) {
      const pg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); body.rotation.z = -Math.PI / 2; pg.add(body);
      const blink = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff3355 : 0x33ff88 })); blink.position.x = -0.3; pg.add(blink);
      pg.userData = { r: 20 + i * 6, h: 10 + i * 2.5, sp: 0.05 + i * 0.015, a: Math.random() * 6, blink };
      sc.add(pg); this.planes.push(pg);
    }
  }

  buildDice() {
    const order = [3, 4, 1, 6, 2, 5]; // +x,-x,+y,-y,+z,-z
    this.faceNormals = { 3: [1, 0, 0], 4: [-1, 0, 0], 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1] };
    const mats = order.map(n => new THREE.MeshStandardMaterial({ map: dieTexture(n), roughness: 0.25, metalness: 0.05 }));
    const geo = new THREE.BoxGeometry(0.62, 0.62, 0.62, 4, 4, 4);
    // Ecken abrunden
    const pos = geo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const c = v.clone().clampScalar(-0.22, 0.22); const d = v.clone().sub(c); if (d.length() > 0) { d.setLength(Math.min(d.length(), 0.09)); v.copy(c).add(d); } pos.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals();
    this.dice = [0, 1].map(i => { const m = new THREE.Mesh(geo, mats); m.castShadow = true; m.position.set(i ? 0.5 : -0.5, TOP + 0.31, 1.2); this.scene.add(m); return m; });
  }

  buildFx() {
    const MAX = 1400;
    this.conf = { mesh: new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.14), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), MAX), parts: [] };
    this.conf.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.conf.mesh.frustumCulled = false; this.conf.mesh.count = 0;
    this.conf.mesh.setColorAt(0, new THREE.Color()); this.scene.add(this.conf.mesh);
    const CM = 260;
    this.coins = { mesh: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16), this.coinMat, CM), parts: [], max: CM };
    this.coins.mesh.frustumCulled = false; this.coins.mesh.count = 0; this.scene.add(this.coins.mesh);
    this.confMax = MAX;
    this.dummy = new THREE.Object3D();
  }

  // ---------- Partikel ----------
  confetti(pos, n = 120, colors = ['#ff3d6e', '#2ee6ff', '#ffd23d', '#7cff4d', '#b36bff', '#ffffff'], power = 1) {
    for (let i = 0; i < n; i++) {
      if (this.conf.parts.length >= this.confMax) this.conf.parts.shift();
      const a = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 3.5) * power;
      this.conf.parts.push({ p: new THREE.Vector3(pos.x, pos.y, pos.z), v: new THREE.Vector3(Math.cos(a) * sp * 0.5, 3 + Math.random() * 5 * power, Math.sin(a) * sp * 0.5), r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), rv: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10), c: new THREE.Color(colors[i % colors.length]), life: 2.5 + Math.random() * 1.5 });
    }
  }
  coinBurst(pos, n = 30, target = null) {
    for (let i = 0; i < n; i++) {
      if (this.coins.parts.length >= this.coins.max) this.coins.parts.shift();
      const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2.5;
      this.coins.parts.push({ p: new THREE.Vector3(pos.x, pos.y + 0.3, pos.z), v: new THREE.Vector3(Math.cos(a) * sp, 4 + Math.random() * 4, Math.sin(a) * sp), r: new THREE.Euler(Math.random() * 6, 0, Math.random() * 6), rv: new THREE.Vector3(5 + Math.random() * 10, 0, Math.random() * 8), life: 1.6 + Math.random() * 0.8, target: target ? target.clone() : null, delay: i * 0.02 });
    }
  }
  firework(pos) {
    const cols = [['#ff3d6e', '#ffd23d'], ['#2ee6ff', '#ffffff'], ['#7cff4d', '#b36bff'], ['#ff8a2e', '#ff5cf0']][Math.floor(Math.random() * 4)];
    for (let i = 0; i < 90; i++) {
      if (this.conf.parts.length >= this.confMax) this.conf.parts.shift();
      const dir = new THREE.Vector3().randomDirection().multiplyScalar(4 + Math.random() * 2);
      this.conf.parts.push({ p: pos.clone(), v: dir, r: new THREE.Euler(), rv: new THREE.Vector3(10, 10, 10), c: new THREE.Color(cols[i % 2]), life: 1.5 + Math.random(), drag: true });
    }
  }
  updateParticles(dt) {
    const d = this.dummy;
    const cp = this.conf.parts;
    for (let i = cp.length - 1; i >= 0; i--) {
      const q = cp[i]; q.life -= dt;
      if (q.life <= 0 || q.p.y < -1) { cp.splice(i, 1); continue; }
      if (q.drag) q.v.multiplyScalar(0.96); q.v.y -= (q.drag ? 3 : 9) * dt;
      if (!q.drag && q.v.y < -1.5) { q.v.y = -1.5; q.v.x *= 0.98; q.v.z *= 0.98; }
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < TOP + 0.02 && Math.abs(q.p.x) < H && Math.abs(q.p.z) < H) { q.p.y = TOP + 0.02; q.v.set(0, 0, 0); q.rv.set(0, 0, 0); }
      q.r.x += q.rv.x * dt; q.r.y += q.rv.y * dt; q.r.z += q.rv.z * dt;
    }
    this.conf.mesh.count = cp.length;
    cp.forEach((q, i) => { d.position.copy(q.p); d.rotation.copy(q.r); const s = Math.min(1, q.life * 2); d.scale.set(s, s, s); d.updateMatrix(); this.conf.mesh.setMatrixAt(i, d.matrix); this.conf.mesh.setColorAt(i, q.c); });
    this.conf.mesh.instanceMatrix.needsUpdate = true; if (this.conf.mesh.instanceColor) this.conf.mesh.instanceColor.needsUpdate = true;

    const co = this.coins.parts;
    for (let i = co.length - 1; i >= 0; i--) {
      const q = co[i];
      if (q.delay > 0) { q.delay -= dt; continue; }
      q.life -= dt;
      if (q.life <= 0) { co.splice(i, 1); continue; }
      if (q.target && q.life < 1.0) { q.p.lerp(q.target, Math.min(1, dt * 5)); }
      else { q.v.y -= 12 * dt; q.p.addScaledVector(q.v, dt); if (q.p.y < TOP + 0.05) { q.p.y = TOP + 0.05; q.v.y *= -0.45; q.v.x *= 0.7; q.v.z *= 0.7; } }
      q.r.x += q.rv.x * dt; q.r.z += q.rv.z * dt;
    }
    this.coins.mesh.count = co.length;
    co.forEach((q, i) => { d.position.copy(q.p); d.rotation.copy(q.r); const s = q.delay > 0 ? 0.001 : Math.min(1, q.life * 3); d.scale.set(s, s, s); d.updateMatrix(); this.coins.mesh.setMatrixAt(i, d.matrix); });
    this.coins.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- Tweens ----------
  tween(dur, update) {
    return new Promise(res => this.tweens.push({ t: 0, dur, update, res }));
  }
  wait(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ---------- Felder ----------
  pickTile(e) {
    this.mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.hit);
    return hits.length ? hits[0].object.userData.index : null;
  }
  setHover(i) {
    if (i === null || i === undefined) { this.hover.visible = false; return; }
    const ti = tileInfo(i);
    this.hover.visible = true; this.hover.position.set(ti.x, TOP + 0.015, ti.z);
    this.hover.scale.set(ti.corner ? CORNER : 1, CORNER, 1); this.hover.rotation.z = -ti.rot;
  }
  tileCenter(i, y = TOP) { const ti = tileInfo(i); return new THREE.Vector3(ti.x, y, ti.z); }

  // ---------- Spielfiguren ----------
  vec(x, y, z) { return new THREE.Vector3(x, y, z); }
  syncPlayers(players, updateCages = true) {
    players.forEach((p, idx) => {
      let tk = this.tokens.get(p.id);
      if (!tk) {
        const mesh = makeTokenMesh(p.token, p.color);
        const g = new THREE.Group(); g.add(mesh);
        const label = makeLabel(p.name, p.color); label.position.y = 1.0; g.add(label);
        const cage = new THREE.Group();
        const barMat = new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 1, roughness: 0.3 });
        for (let k = 0; k < 10; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.75, 6), barMat); const a = k * Math.PI / 5; b.position.set(Math.cos(a) * 0.3, 0.375, Math.sin(a) * 0.3); cage.add(b); }
        const lid = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 6, 30), barMat); lid.rotation.x = Math.PI / 2; lid.position.y = 0.75; cage.add(lid);
        cage.visible = false; g.add(cage);
        g.userData = { mesh, cage, label, pos: p.pos, idx, hop: 0 };
        g.position.copy(this.slotPos(p.pos, idx, players));
        this.scene.add(g); this.tokens.set(p.id, tk = g);
      }
      tk.userData.idx = idx;
      // viele Spieler -> kleinere Figuren
      const sc = players.length <= 8 ? 1 : Math.max(0.5, Math.sqrt(8 / players.length));
      tk.scale.setScalar(sc);
      if (updateCages) tk.userData.cage.visible = !!p.inJail;
      tk.visible = !p.bankrupt;
    });
    // entfernte Spieler
    for (const [id, tk] of this.tokens) if (!players.find(p => p.id === id)) { this.scene.remove(tk); this.tokens.delete(id); }
    this.players = players;
  }
  // Figuren auf einem Feld in einem Raster verteilen (klappt auch mit sehr vielen Spielern)
  slotPos(tile, idx, players = this.players || []) {
    const ti = tileInfo(tile);
    const c = this.tileCenter(tile);
    const here = [];
    players.forEach((p, i) => { if (i === idx || (!p.bankrupt && p.pos === tile)) here.push(i); });
    const k = Math.max(0, here.indexOf(idx)), m = here.length;
    if (m > 1) {
      const W = ti.corner ? 1.15 : 0.62, D = ti.corner ? 1.15 : 1.25;
      const cols = Math.ceil(Math.sqrt(m * W / D)), rows = Math.ceil(m / cols);
      const u = cols === 1 ? 0 : ((k % cols) / (cols - 1) - 0.5) * W;
      const v = rows === 1 ? 0 : (Math.floor(k / cols) / (rows - 1) - 0.5) * D;
      c.add(new THREE.Vector3(u, 0, v).applyAxisAngle(new THREE.Vector3(0, 1, 0), -ti.rot));
    }
    if (tile === JAIL_INDEX && players[idx]?.inJail) { c.x -= 0.2; c.z -= 0.2; }
    return c;
  }
  snapTokens(players) {
    players.forEach((p, idx) => {
      const tk = this.tokens.get(p.id); if (!tk) return;
      tk.userData.pos = p.pos;
      const target = this.slotPos(p.pos, idx, players);
      if (tk.position.distanceTo(target) > 0.01) { const from = tk.position.clone(); this.tween(0.3, k => tk.position.lerpVectors(from, target, ease(k))); }
    });
  }
  async moveToken(pid, from, to, steps, direct, onStep) {
    const tk = this.tokens.get(pid); if (!tk) return;
    const idx = tk.userData.idx;
    if (direct || steps === 0) {
      const a = tk.position.clone(), b = this.slotPos(to, idx);
      await this.tween(0.9, k => { tk.position.lerpVectors(a, b, ease(k)); tk.position.y = a.y + Math.sin(k * Math.PI) * 3; tk.rotation.y = k * Math.PI * 4; });
      tk.rotation.y = 0;
    } else {
      const dir = Math.sign(steps), n = Math.abs(steps);
      let cur = from;
      const stepDur = n > 8 ? 0.17 : 0.21;
      for (let s = 0; s < n; s++) {
        const next = (cur + dir + 40) % 40;
        const a = tk.position.clone(), b = this.slotPos(next, idx);
        await this.tween(stepDur, k => { tk.position.lerpVectors(a, b, k); tk.position.y = a.y + Math.sin(k * Math.PI) * 0.55; const sq = 1 + Math.sin(k * Math.PI) * 0.15; tk.userData.mesh.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); });
        tk.userData.mesh.scale.set(1, 1, 1);
        cur = next; onStep && onStep(s, next);
      }
    }
    tk.userData.pos = to;
    // Landestaub
    this.confetti(tk.position.clone().setY(TOP + 0.05), 14, ['#ffffff', this.players?.find(p => p.id === pid)?.color || '#fff'], 0.4);
  }
  setActive(pid) { this.activePid = pid; }
  tokenPos(pid) { const tk = this.tokens.get(pid); return tk ? tk.position.clone() : new THREE.Vector3(); }
  toScreen(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, visible: p.z < 1 };
  }

  // ---------- Würfel ----------
  async rollDice(d) {
    const up = new THREE.Vector3(0, 1, 0);
    const proms = this.dice.map((die, i) => {
      const n = new THREE.Vector3(...this.faceNormals[d[i]]);
      const target = new THREE.Quaternion().setFromUnitVectors(n, up);
      const yaw = new THREE.Quaternion().setFromAxisAngle(up, (Math.random() - 0.5) * 1.2 - Math.PI / 4);
      target.premultiply(yaw);
      const start = new THREE.Vector3(-3 + i * 0.6, 3.2, 3.5);
      const end = new THREE.Vector3((i ? 0.55 : -0.45) + (Math.random() - 0.5) * 0.4, TOP + 0.31, (Math.random() - 0.5) * 0.6 + 0.2);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const spins = 4 + Math.random() * 3;
      const q = new THREE.Quaternion();
      return this.tween(1.15 + i * 0.1, k => {
        const e = easeOut(k);
        die.position.lerpVectors(start, end, e);
        const bounce = Math.abs(Math.sin(k * Math.PI * 3.2)) * (1 - k) * 1.8;
        die.position.y = end.y + bounce + (1 - e) * 1.2;
        q.setFromAxisAngle(axis, spins * Math.PI * 2 * (1 - e));
        die.quaternion.copy(target).premultiply(q);
      });
    });
    await Promise.all(proms);
    this.dice.forEach(die => this.confetti(die.position, 10, ['#ffffff', '#ffd23d'], 0.35));
  }

  // ---------- Besitz & Gebäude ----------
  syncProps(props, players) {
    props.forEach((pr, i) => {
      if (!pr) return;
      const bar = this.ownerBars[i];
      const owner = pr.owner !== null ? players.find(p => p.id === pr.owner) : null;
      if (owner) { bar.visible = true; bar.material.color.set(owner.color); bar.material.emissive.set(owner.color); }
      else bar.visible = false;
      this.mortgageMarks[i].visible = pr.mortgaged;
      if (TILES[i].type === 'city') this.setBuildings(i, pr.houses, owner?.color || '#ffffff', false);
    });
  }
  setBuildings(i, level, color, animate = true) {
    const g = this.buildings[i];
    if (g.userData.level === level && g.userData.color === color) return;
    const prev = g.userData.level;
    g.userData.level = level; g.userData.color = color;
    while (g.children.length) g.remove(g.children[0]);
    if (level === 0) return;
    const col = new THREE.Color(color);
    const mat = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.25), emissive: col, emissiveMap: windowTexture(0.75), emissiveIntensity: 1.3, metalness: 0.7, roughness: 0.25 });
    const make = (w, h, x) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat); m.position.set(x, h / 2, 0); m.castShadow = true;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(w * 0.45, h * 0.25, 4), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1 }));
      tip.position.set(x, h + h * 0.125, 0); tip.rotation.y = Math.PI / 4;
      const grp = new THREE.Group(); grp.add(m, tip); return grp;
    };
    const items = [];
    if (level === 5) {
      const gold = new THREE.MeshStandardMaterial({ color: 0x3a2a00, emissive: 0xffc83d, emissiveMap: windowTexture(0.9, 5, 16), emissiveIntensity: 1.6, metalness: 1, roughness: 0.2 });
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.3, 0.34), gold); t.position.y = 0.65; t.castShadow = true;
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.4, 0.24), gold); t2.position.y = 1.5;
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff })); ant.position.y = 1.95;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: col })); beacon.position.y = 2.2; beacon.name = 'beacon';
      const grp = new THREE.Group(); grp.add(t, t2, ant, beacon); items.push(grp);
    } else {
      for (let k = 0; k < level; k++) items.push(make(0.17, 0.32 + k * 0.1, -0.33 + k * 0.22));
    }
    items.forEach((it, k) => {
      g.add(it);
      if (animate && (k >= prev || level === 5)) {
        it.scale.set(1, 0.01, 1);
        this.tween(0.7, t => { it.scale.y = Math.max(0.01, easeOutBack(t)); });
      }
    });
    if (animate) {
      const wp = new THREE.Vector3(); g.getWorldPosition(wp); wp.y += 0.5;
      this.confetti(wp, level === 5 ? 160 : 50, level === 5 ? ['#ffd23d', '#fff4a8', '#ffffff'] : [color, '#ffffff'], level === 5 ? 1.2 : 0.7);
      if (level === 5) this.firework(wp.clone().setY(4));
    }
  }
  setPot(amount) {
    const n = Math.min(40, Math.ceil(amount / 25));
    while (this.potGroup.children.length > n) this.potGroup.remove(this.potGroup.children[this.potGroup.children.length - 1]);
    while (this.potGroup.children.length < n) {
      const k = this.potGroup.children.length;
      const c = new THREE.Mesh(this.coinGeo, this.coinMat);
      const stack = k % 4, hgt = Math.floor(k / 4);
      c.position.set([-0.25, 0.25, -0.25, 0.25][stack], 0.02 + hgt * 0.04, [-0.25, -0.25, 0.25, 0.25][stack]);
      c.castShadow = true; this.potGroup.add(c);
    }
  }

  shake(power = 0.3, dur = 0.4) { this.shakeT = dur; this.shakeP = power; }

  // ---------- Kamera ----------
  focus(v, dist = null) { this.camTarget.copy(v); this.focusDist = dist; }

  loop() {
    requestAnimationFrame(() => this.loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i]; tw.t += dt; const k = Math.min(1, tw.t / tw.dur);
      tw.update(k); if (k >= 1) { this.tweens.splice(i, 1); tw.res(); }
    }
    // Figuren idle-Animation
    for (const [id, tk] of this.tokens) {
      const m = tk.userData.mesh;
      m.rotation.y += dt * (id === this.activePid ? 1.6 : 0.4);
      tk.userData.label.visible = this.tokens.size <= 8 || id === this.activePid;
      m.position.y = id === this.activePid ? 0.08 + Math.sin(t * 3) * 0.06 : 0;
      const fl = m.getObjectByName('flame'); if (fl) fl.scale.y = 0.7 + Math.random() * 0.6;
    }
    if (this.activePid && this.tokens.get(this.activePid)) {
      const tk = this.tokens.get(this.activePid);
      this.activeRing.visible = tk.visible; this.activeRing.position.set(tk.position.x, TOP + 0.02, tk.position.z);
      const s = 1 + Math.sin(t * 5) * 0.15; this.activeRing.scale.set(s, s, s);
      const pl = this.players?.find(p => p.id === this.activePid); if (pl) this.activeRing.material.color.set(pl.color);
      if (this.follow && !this.userInteracting && performance.now() - (this.lastInteract || 0) > 2500) { const f = this.portrait ? 0.15 : 0.55; this.camTarget.lerp(new THREE.Vector3(tk.position.x * f, 0, tk.position.z * f).add(this.targetOffset || new THREE.Vector3()), 0.05); }
    }
    // Kamera weich nachführen
    if (this.follow && !this.userInteracting) {
      const delta = this.camTarget.clone().sub(this.controls.target).multiplyScalar(Math.min(1, dt * 2.5));
      this.controls.target.add(delta); this.camera.position.add(delta);
    }
    this.controls.update();
    if (this.shakeT > 0) { this.shakeT -= dt; const p = this.shakeP * (this.shakeT / 0.4); this.camera.position.x += (Math.random() - 0.5) * p; this.camera.position.y += (Math.random() - 0.5) * p; }
    this.edgeMat.color.setHSL((t * 0.05) % 1, 1, 0.55);
    this.stars.rotation.y = t * 0.005;
    this.planes.forEach(p => { const u = p.userData; u.a += dt * u.sp; p.position.set(Math.cos(u.a) * u.r, u.h, Math.sin(u.a) * u.r); p.rotation.y = -u.a - Math.PI / 2 + Math.PI; u.blink.visible = Math.sin(t * 8 + u.r) > 0.3; });
    this.buildings.forEach(b => { const bc = b?.getObjectByName('beacon'); if (bc) bc.visible = Math.sin(t * 6) > 0; });
    this.potGroup.rotation.y = t * 0.5;
    this.updateParticles(dt);
    if (this.quality === 'high') this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
