// Spielbrett: 40 Felder mit echten Städten aus aller Welt
export const GROUPS = {
  brown:    { name: 'Afrika & Indien', color: '#a0522d', houseCost: 50 },
  sky:      { name: 'Lateinamerika',  color: '#3ec7ff', houseCost: 50 },
  pink:     { name: 'Mittelmeer',     color: '#ff4fb8', houseCost: 100 },
  orange:   { name: 'Europa West',    color: '#ff9a1f', houseCost: 100 },
  red:      { name: 'Deutschland',    color: '#ff3b3b', houseCost: 150 },
  yellow:   { name: 'Pazifik',        color: '#ffe11f', houseCost: 150 },
  green:    { name: 'Weltmetropolen', color: '#22e07a', houseCost: 200 },
  blue:     { name: 'Megacitys',      color: '#4d6bff', houseCost: 200 },
};

const P = (name, country, group, price, rent) => ({ type: 'city', name, country, group, price, rent });

export const TILES = [
  { type: 'go', name: 'START', sub: '+200 € beim Überqueren' },
  P('Kairo', 'Ägypten', 'brown', 60, [2, 10, 30, 90, 160, 250]),
  { type: 'jackpot', name: 'JACKPOT' },
  P('Mumbai', 'Indien', 'brown', 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Einkommen-Steuer', amount: 200 },
  { type: 'airport', name: 'Flughafen Frankfurt', code: 'FRA', price: 200 },
  P('Rio de Janeiro', 'Brasilien', 'sky', 100, [6, 30, 90, 270, 400, 550]),
  { type: 'event', name: 'EREIGNIS' },
  P('Buenos Aires', 'Argentinien', 'sky', 100, [6, 30, 90, 270, 400, 550]),
  P('Mexiko-Stadt', 'Mexiko', 'sky', 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'KNAST', sub: 'Nur zu Besuch' },
  P('Istanbul', 'Türkei', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  { type: 'utility', name: 'Solarpark', icon: '☀', price: 150 },
  P('Athen', 'Griechenland', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  P('Rom', 'Italien', 'pink', 160, [12, 60, 180, 500, 700, 900]),
  { type: 'airport', name: 'Flughafen Dubai', code: 'DXB', price: 200 },
  P('Barcelona', 'Spanien', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  { type: 'jackpot', name: 'JACKPOT' },
  P('Amsterdam', 'Niederlande', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  P('Wien', 'Österreich', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'parking', name: 'CHILL-LOUNGE', sub: 'Kassiere den Topf!' },
  P('Hamburg', 'Deutschland', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'event', name: 'EREIGNIS' },
  P('München', 'Deutschland', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  P('Berlin', 'Deutschland', 'red', 240, [20, 100, 300, 750, 925, 1100]),
  { type: 'airport', name: 'Flughafen Singapur', code: 'SIN', price: 200 },
  P('Sydney', 'Australien', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  P('Toronto', 'Kanada', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  { type: 'utility', name: 'Glasfaser-Netz', icon: '⚡', price: 150 },
  P('Los Angeles', 'USA', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gotojail', name: 'AB IN DEN KNAST', sub: '' },
  P('Paris', 'Frankreich', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  P('London', 'Großbritannien', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'jackpot', name: 'JACKPOT' },
  P('Seoul', 'Südkorea', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
  { type: 'airport', name: 'Flughafen New York JFK', code: 'JFK', price: 200 },
  { type: 'event', name: 'EREIGNIS' },
  P('Tokio', 'Japan', 'blue', 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Luxus-Steuer', amount: 100 },
  P('New York', 'USA', 'blue', 400, [50, 200, 600, 1400, 1700, 2000]),
];

TILES.forEach((t, i) => { t.index = i; });

export const JAIL_INDEX = 10;
export const BUYABLE = new Set(['city', 'airport', 'utility']);
export const groupTiles = (g) => TILES.filter(t => t.group === g).map(t => t.index);

// Karten. Aktionstypen werden in game.js ausgewertet.
export const EVENT_CARDS = [
  { text: 'Rücke vor bis START und kassiere 200 €!', a: 'moveTo', to: 0 },
  { text: 'First-Class-Flug nach New York! Rücke vor.', a: 'moveTo', to: 39 },
  { text: 'Techno-Wochenende in Berlin! Rücke vor bis Berlin.', a: 'moveTo', to: 24 },
  { text: 'Pizza in Rom! Rücke vor bis Rom.', a: 'moveTo', to: 14 },
  { text: 'Rücke vor zum nächsten Flughafen. Gehört er jemandem, zahlst du die doppelte Miete.', a: 'nearest', kind: 'airport' },
  { text: 'Rücke vor zum nächsten Flughafen. Gehört er jemandem, zahlst du die doppelte Miete.', a: 'nearest', kind: 'airport' },
  { text: 'Rücke vor zum nächsten Versorger. Gehört er jemandem, zahlst du 10× die Augenzahl.', a: 'nearest', kind: 'utility' },
  { text: 'Deine Aktien gehen durch die Decke! Kassiere 50 €.', a: 'money', amount: 50 },
  { text: 'Frei-aus-dem-Knast-Karte! Behalte sie, bis du sie brauchst.', a: 'jailCard' },
  { text: 'Falsche Abfahrt genommen! Gehe 3 Felder zurück.', a: 'back', steps: 3 },
  { text: 'Erwischt beim Schwarzfahren! Ab in den Knast!', a: 'jail' },
  { text: 'Sanierung deiner Wolkenkratzer: 25 € pro Tower, 100 € pro Mega-Tower.', a: 'repairs', house: 25, hotel: 100 },
  { text: 'Blitzer! Strafzettel über 15 € (geht in den Topf).', a: 'money', amount: -15 },
  { text: 'Last-Minute-Flug nach Frankfurt! Rücke vor zum Flughafen Frankfurt.', a: 'moveTo', to: 5 },
  { text: 'Du wurdest zum Bürgermeister gewählt! Zahle jedem Spieler 50 €.', a: 'payEach', amount: 50 },
  { text: 'KRYPTO-RAKETE 🚀 Dein Coin ist explodiert! Kassiere 150 €.', a: 'money', amount: 150 },
];

export const JACKPOT_CARDS = [
  { text: 'Rücke vor bis START und kassiere 200 €!', a: 'moveTo', to: 0 },
  { text: 'Bankfehler zu deinen Gunsten! Kassiere 200 €.', a: 'money', amount: 200 },
  { text: 'Zahnarztrechnung. Zahle 50 €.', a: 'money', amount: -50 },
  { text: 'Dein Startup wurde gekauft! Kassiere 50 €.', a: 'money', amount: 50 },
  { text: 'Frei-aus-dem-Knast-Karte! Behalte sie, bis du sie brauchst.', a: 'jailCard' },
  { text: 'Steuerfahndung! Ab in den Knast!', a: 'jail' },
  { text: 'Dein Video geht VIRAL! Jeder Spieler zahlt dir 10 €.', a: 'collectEach', amount: 10 },
  { text: 'Steuerrückzahlung. Kassiere 20 €.', a: 'money', amount: 20 },
  { text: 'Lebensversicherung wird fällig. Kassiere 100 €.', a: 'money', amount: 100 },
  { text: 'Krankenhausrechnung. Zahle 100 €.', a: 'money', amount: -100 },
  { text: 'Studiengebühren. Zahle 50 €.', a: 'money', amount: -50 },
  { text: 'Beratungshonorar. Kassiere 25 €.', a: 'money', amount: 25 },
  { text: 'Straßenbau vor deinen Towern: 40 € pro Tower, 115 € pro Mega-Tower.', a: 'repairs', house: 40, hotel: 115 },
  { text: 'Du hast den Influencer-Award gewonnen! Kassiere 10 €.', a: 'money', amount: 10 },
  { text: 'Erbschaft von Tante Gisela! Kassiere 100 €.', a: 'money', amount: 100 },
  { text: 'LOTTOGEWINN! Kassiere 100 €.', a: 'money', amount: 100 },
];

export const TOKENS = [
  { id: 'rocket', label: 'Rakete', emoji: '🚀' },
  { id: 'diamond', label: 'Diamant', emoji: '💎' },
  { id: 'crown', label: 'Krone', emoji: '👑' },
  { id: 'ufo', label: 'UFO', emoji: '🛸' },
  { id: 'star', label: 'Stern', emoji: '⭐' },
  { id: 'cube', label: 'Würfel', emoji: '🧊' },
  { id: 'ring', label: 'Ring', emoji: '💍' },
  { id: 'heart', label: 'Herz', emoji: '❤️' },
];

export const COLORS = ['#ff3d6e', '#2ee6ff', '#ffd23d', '#7cff4d', '#b36bff', '#ff8a2e', '#ff5cf0', '#3dffb8'];
