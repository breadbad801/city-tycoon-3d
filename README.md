# 🏙️ City Tycoon 3D

Ein 3D-Brettspiel im Browser: Kauf echte Städte (Berlin, Tokio, New York, Paris, …), bau Wolkenkratzer und zock deine Freunde ab – **online im Multiplayer**, lokal am selben Gerät oder gegen Bots.

Läuft auf **PC, Handy und iPad** direkt im Browser, ohne Installation.

## ✨ Features

- 🎲 Komplettes 3D-Spielbrett (Three.js) mit Neon-Skyline, fliegenden Flugzeugen, Glow-Effekten und 3D-Würfeln
- 🌍 **Online-Multiplayer** für bis zu 8 Spieler: Raum erstellen, Code oder Link teilen, fertig (Peer-to-Peer über WebRTC, kein eigener Server nötig)
- 🤖 Bots mit eigener KI (kaufen, bauen, handeln, machen dir Angebote)
- 🏢 Wolkenkratzer wachsen in 3D hoch, Mega-Tower mit Feuerwerk
- 💸 Konfetti, Münzregen, Jackpot-Topf, Screen-Shake, Sounds und Musik (alles live synthetisiert)
- 🤝 Handeln zwischen Spielern, Hypotheken, Knast, Ereignis- & Jackpot-Karten
- 💬 Chat und Emoji-Reaktionen
- 🔁 Verbindung weg? Seite neu laden – du bist automatisch wieder im Spiel. Wer offline bleibt, wird nach 20 s vom Autopiloten gespielt.
- 💾 Der Host kann ein Spiel nach dem Neuladen fortsetzen
- 📱 Am Handy/iPad zum Home-Bildschirm hinzufügen und im Vollbild spielen

## 🚀 Spielen über GitHub Pages

1. Repository auf GitHub öffnen → **Settings** → **Pages**
2. Bei *Source*: **Deploy from a branch**, Branch **main**, Ordner **/ (root)** → **Save**
3. Nach ca. 1 Minute läuft das Spiel unter `https://<dein-name>.github.io/<repo-name>/`
4. Link an Freunde schicken: **Online-Spiel erstellen** → Code teilen → Freunde tippen den Code ein (oder öffnen den Einladungslink)

## 💻 Lokal starten

Wegen der JavaScript-Module muss das Spiel über einen kleinen Webserver laufen (nicht per Doppelklick auf `index.html`):

```bash
python3 -m http.server 8080
```

Dann <http://localhost:8080> öffnen.

## 🛠️ Technik

| Datei | Inhalt |
|---|---|
| `js/board.js` | Spielfelder, Städte, Karten |
| `js/game.js` | Spielregeln (läuft beim Host) |
| `js/bot.js` | Bot-KI |
| `js/net.js` | Multiplayer (PeerJS/WebRTC) |
| `js/scene.js` | 3D-Welt (Three.js) |
| `js/audio.js` | Sounds & Musik (WebAudio) |
| `js/main.js` | Menü, Lobby, HUD, Animationen |

Der Host-Browser verwaltet den Spielstand; alle anderen schicken nur ihre Aktionen. Für den Verbindungsaufbau wird der kostenlose öffentliche PeerJS-Server genutzt. In sehr strengen Netzwerken (z. B. manche Firmen-/Schul-WLANs) kann die direkte Verbindung blockiert sein – dann hilft meist mobiles Internet.

Eigener PeerJS-Server (optional): `?peerhost=mein.server.de&peerport=443` an die URL hängen.

Bibliotheken liegen in `lib/` (Three.js r170, PeerJS 1.5.4, beide MIT-Lizenz).
