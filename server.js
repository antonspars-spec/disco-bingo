const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const BINGO_GOAL = 5;

const DEFAULT_SONGS = [
  ["Dancing Queen","ABBA"],["Gimme! Gimme! Gimme!","ABBA"],["Stayin' Alive","Bee Gees"],["Night Fever","Bee Gees"],
  ["I Will Survive","Gloria Gaynor"],["Le Freak","Chic"],["Good Times","Chic"],["September","Earth, Wind & Fire"],
  ["Boogie Wonderland","Earth, Wind & Fire"],["Disco Inferno","The Trammps"],["Y.M.C.A.","Village People"],["Macho Man","Village People"],
  ["Funkytown","Lipps Inc."],["Super Freak","Rick James"],["Play That Funky Music","Wild Cherry"],["Hot Stuff","Donna Summer"],
  ["I Feel Love","Donna Summer"],["Bad Girls","Donna Summer"],["We Are Family","Sister Sledge"],["He's the Greatest Dancer","Sister Sledge"],
  ["Blame It on the Boogie","The Jacksons"],["Shake Your Body","The Jacksons"],["Billie Jean","Michael Jackson"],["Beat It","Michael Jackson"],
  ["Thriller","Michael Jackson"],["Don't Stop 'Til You Get Enough","Michael Jackson"],["Rock with You","Michael Jackson"],["I Wanna Dance with Somebody","Whitney Houston"],
  ["Girls Just Want to Have Fun","Cyndi Lauper"],["Take On Me","a-ha"],["Tainted Love","Soft Cell"],["Sweet Dreams","Eurythmics"],
  ["Blue Monday","New Order"],["Bette Davis Eyes","Kim Carnes"],["Karma Chameleon","Culture Club"],["Wake Me Up Before You Go-Go","Wham!"],
  ["Careless Whisper","George Michael"],["Like a Virgin","Madonna"],["Material Girl","Madonna"],["Into the Groove","Madonna"],
  ["Vogue","Madonna"],["Rhythm Is a Dancer","Snap!"],["What Is Love","Haddaway"],["Pump Up the Jam","Technotronic"],
  ["Show Me Love","Robin S."],["Be My Lover","La Bouche"],["Blue (Da Ba Dee)","Eiffel 65"],["Believe","Cher"],
  ["Music Sounds Better with You","Stardust"],["One More Time","Daft Punk"],["Get Lucky","Daft Punk"],["Around the World","Daft Punk"],
  ["Harder, Better, Faster, Stronger","Daft Punk"],["Can't Get You Out of My Head","Kylie Minogue"],["Murder on the Dancefloor","Sophie Ellis-Bextor"],["Toxic","Britney Spears"],
  ["Hung Up","Madonna"],["Crazy in Love","Beyoncé"],["Single Ladies","Beyoncé"],["Uptown Funk","Mark Ronson ft. Bruno Mars"],
  ["24K Magic","Bruno Mars"],["Treasure","Bruno Mars"],["Can't Stop the Feeling!","Justin Timberlake"],["Happy","Pharrell Williams"],
  ["Blinding Lights","The Weeknd"],["Save Your Tears","The Weeknd"],["Levitating","Dua Lipa"],["Don't Start Now","Dua Lipa"],
  ["Physical","Dua Lipa"],["Flowers","Miley Cyrus"],["As It Was","Harry Styles"],["Watermelon Sugar","Harry Styles"],
  ["About Damn Time","Lizzo"],["Juice","Lizzo"],["Say So","Doja Cat"],["Kiss Me More","Doja Cat"],
  ["I'm Good (Blue)","David Guetta & Bebe Rexha"],["Titanium","David Guetta ft. Sia"],["Levels","Avicii"],["Wake Me Up","Avicii"],
  ["Don't You Worry Child","Swedish House Mafia"],["We Found Love","Rihanna"],["Umbrella","Rihanna"],["Only Girl (In the World)","Rihanna"],
  ["Poker Face","Lady Gaga"],["Bad Romance","Lady Gaga"],["Just Dance","Lady Gaga"],["Firework","Katy Perry"],
  ["Teenage Dream","Katy Perry"],["Call Me Maybe","Carly Rae Jepsen"],["Shake It Off","Taylor Swift"],["Blank Space","Taylor Swift"],
  ["Mr. Brightside","The Killers"],["Seven Nation Army","The White Stripes"],["Valerie","Amy Winehouse"],["Rehab","Amy Winehouse"],
  ["Macarena","Los del Río"],["Cotton Eye Joe","Rednex"],["Major Tom","Peter Schilling"],["99 Luftballons","Nena"]
];

const WIN_LINES = [
  [0,1,2,3,4],[5,6,7,8,9],[10,11,12,13,14],[15,16,17,18,19],[20,21,22,23,24],
  [0,5,10,15,20],[1,6,11,16,21],[2,7,12,17,22],[3,8,13,18,23],[4,9,14,19,24],
  [0,6,12,18,24],[4,8,12,16,20]
];

function checkBingo(marks) {
  return WIN_LINES.some(line => line.every(i => Boolean(marks[i])));
}

function defaultPoolSizeFor(count) {
  const n = Math.max(20, Math.min(100, Number(count) || 20));
  if (n <= 50) return 70;
  if (n <= 80) return 80;
  return 100;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeRoom(pin) {
  return {
    pin,
    hostToken: crypto.randomBytes(12).toString("hex"),
    locked: false,
    gameOver: false,
    participants: 20,
    poolSize: 70,
    duration: 60,
    spotifyUrl: "",
    songs: DEFAULT_SONGS.map(([title, artist], i) => ({ id: i + 1, title, artist, played: false, spotifyUri: null })),
    poolSongIds: [],
    currentSongId: null,
    sheets: {},
    players: {},
    bingoOrder: [],
    lastEvent: null,
    clients: new Set()
  };
}

const rooms = new Map();

function generatePin() {
  let pin = "";
  do {
    pin = String(Math.floor(100000 + Math.random() * 900000));
  } while (rooms.has(pin));
  return pin;
}

function hostRoomState(room) {
  const playersList = Object.values(room.players).map(p => ({
    id: p.id,
    name: p.name,
    sheetNum: p.sheetNum,
    marksCount: p.marks.filter(Boolean).length,
    bingo: p.bingo,
    bingoOrderNum: p.bingoOrderNum || null
  }));
  return {
    pin: room.pin,
    locked: room.locked,
    gameOver: room.gameOver,
    bingoGoal: BINGO_GOAL,
    participants: room.participants,
    duration: room.duration,
    poolSize: Math.min(room.poolSize || defaultPoolSizeFor(room.participants), room.songs.length),
    poolSongIds: room.poolSongIds || [],
    spotifyUrl: room.spotifyUrl || "",
    songs: room.songs,
    currentSongId: room.currentSongId,
    players: playersList,
    bingoOrder: room.bingoOrder,
    lastEvent: room.lastEvent
  };
}

function playerRoomState(room) {
  // Players do NOT receive bingo counts, bingo winners, or played flags (so they can't cheat or see auto-bingos)
  return {
    pin: room.pin,
    locked: room.locked,
    gameOver: room.gameOver,
    bingoGoal: BINGO_GOAL
  };
}

function send(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function broadcastRoom(room) {
  const hostBase = hostRoomState(room);
  const playerBase = playerRoomState(room);
  for (const client of room.clients) {
    if (client.role === "player" && client.playerId && room.players[client.playerId]) {
      const p = room.players[client.playerId];
      const sheetIds = room.sheets[p.sheetNum] || [];
      send(client.ws, {
        type: "ROOM_STATE",
        room: playerBase,
        me: {
          id: p.id,
          name: p.name,
          sheetNum: p.sheetNum,
          marks: p.marks,
          sheetSongs: sheetIds.map(id => {
            const s = room.songs.find(x => x.id === id);
            return s ? { id: s.id, title: s.title, artist: s.artist } : null;
          }).filter(Boolean)
        }
      });
    } else {
      send(client.ws, { type: "ROOM_STATE", room: hostBase });
    }
  }
}

async function fetchSpotifyPlaylistSongs(playlistUrl) {
  const m = String(playlistUrl || "").match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/([a-zA-Z0-9]+)/);
  if (!m) throw new Error("Ungültiger Spotify-Playlist-Link.");
  const playlistId = m[1];
  const embedRes = await fetch(`https://open.spotify.com/embed/playlist/${playlistId}`, {
    headers: { "User-Agent": "Mozilla/5.0" }
  });
  if (!embedRes.ok) throw new Error("Spotify-Playlist konnte nicht abgerufen werden (ist sie öffentlich?).");
  const html = await embedRes.text();

  const nextMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!nextMatch) throw new Error("Trackliste konnte auf der Spotify-Seite nicht gefunden werden.");

  const data = JSON.parse(nextMatch[1]);
  const trackList =
    data?.props?.pageProps?.state?.data?.entity?.trackList ||
    data?.props?.pageProps?.state?.data?.entity?.tracks?.items ||
    [];

  if (!Array.isArray(trackList) || !trackList.length) {
    throw new Error("Keine Tracks in dieser Playlist gefunden.");
  }

  return trackList.map((t, i) => ({
    id: i + 1,
    title: String(t.title || t.name || `Track ${i + 1}`).trim(),
    artist: String(t.subtitle || (Array.isArray(t.artists) ? t.artists.map(a => a.name).join(", ") : "Artist")).trim(),
    played: false
  }));
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const urlPath = parsed.pathname;

  if (urlPath === "/api/spotify-playlist" && req.method === "GET") {
    try {
      const targetUrl = parsed.searchParams.get("url") || "";
      const songs = await fetchSpotifyPlaylistSongs(targetUrl);
      const txt = songs.map(s => `${s.title};${s.artist}`).join("\n");
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, count: songs.length, songs, txt }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err.message || "Fehler beim Laden der Playlist." }));
    }
    return;
  }

  if (urlPath === "/api/audio-preview" && req.method === "GET") {
    try {
      const title = parsed.searchParams.get("title") || "";
      const artist = parsed.searchParams.get("artist") || "";
      const q = encodeURIComponent(`${title} ${artist}`.trim());
      const r = await fetch(`https://itunes.apple.com/search?term=${q}&media=music&entity=song&limit=1`);
      const json = await r.json();
      const item = json?.results?.[0] || null;
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({
        ok: true,
        previewUrl: item?.previewUrl || null,
        trackViewUrl: item?.trackViewUrl || null,
        trackName: item?.trackName || title,
        artistName: item?.artistName || artist
      }));
    } catch {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, previewUrl: null }));
    }
    return;
  }

  if (urlPath === "/" || urlPath === "/index.html") {
    const filePath = path.join(__dirname, "public", "index.html");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(500);
        res.end("Error loading UI");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  let boundClient = null;
  let boundRoom = null;

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.type === "HOST_CREATE") {
      const pin = generatePin();
      const room = makeRoom(pin);
      rooms.set(pin, room);
      boundRoom = room;
      boundClient = { ws, role: "host", playerId: null };
      room.clients.add(boundClient);
      send(ws, { type: "HOST_CREATED", pin, hostToken: room.hostToken });
      broadcastRoom(room);
      return;
    }

    if (msg.type === "HOST_REJOIN") {
      const room = rooms.get(String(msg.pin || "").trim());
      if (!room || room.hostToken !== msg.hostToken) {
        send(ws, { type: "ERROR", message: "Host-Raum nicht gefunden oder Token ungültig." });
        return;
      }
      boundRoom = room;
      boundClient = { ws, role: "host", playerId: null };
      room.clients.add(boundClient);
      broadcastRoom(room);
      return;
    }

    if (msg.type === "PLAYER_JOIN") {
      const pin = String(msg.pin || "").trim();
      const name = String(msg.name || "").trim().slice(0, 28);
      const room = rooms.get(pin);
      if (!room) {
        send(ws, { type: "ERROR", message: "PIN ungültig. Prüfe den Game-PIN vom Host." });
        return;
      }
      if (!room.locked) {
        send(ws, { type: "ERROR", message: "Der Host hat die Runde noch nicht mit SET gestartet." });
        return;
      }
      if (!name) {
        send(ws, { type: "ERROR", message: "Bitte einen Namen eingeben." });
        return;
      }

      let player = Object.values(room.players).find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!player) {
        const usedSheets = new Set(Object.values(room.players).map(p => p.sheetNum));
        let assigned = 1;
        for (let s = 1; s <= room.participants; s++) {
          if (!usedSheets.has(s)) { assigned = s; break; }
        }
        const id = crypto.randomBytes(6).toString("hex");
        player = {
          id,
          name,
          sheetNum: assigned,
          marks: Array(25).fill(false),
          bingo: false,
          bingoOrderNum: null
        };
        room.players[id] = player;
      }

      boundRoom = room;
      boundClient = { ws, role: "player", playerId: player.id };
      room.clients.add(boundClient);
      broadcastRoom(room);
      return;
    }

    if (!boundRoom || !boundClient) return;

    if (boundClient.role === "host") {
      if (msg.type === "HOST_ROLL_POOL") {
        const requestedPool = Number(msg.poolSize) || boundRoom.poolSize || 70;
        const poolSize = Math.max(25, Math.min(requestedPool, boundRoom.songs.length));
        if (boundRoom.songs.length < 25) {
          send(ws, { type: "ERROR", message: "Mindestens 25 Songs benötigt." });
          return;
        }
        boundRoom.poolSize = poolSize;
        const rolled = shuffleArray(boundRoom.songs).slice(0, poolSize);
        boundRoom.poolSongIds = rolled.map(s => s.id);
        boundRoom.songs.forEach(s => (s.played = false));
        boundRoom.currentSongId = null;
        boundRoom.lastEvent = { kind: "POOL", text: `Pool neu ausgewürfelt (${poolSize} Songs)`, ts: Date.now() };
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_SET_ROUND") {
        const n = Math.max(20, Math.min(100, Number(msg.participants) || 20));
        const requestedPool = Number(msg.poolSize) || boundRoom.poolSize || defaultPoolSizeFor(n);
        const poolSize = Math.max(25, Math.min(requestedPool, boundRoom.songs.length));
        if (boundRoom.songs.length < 25) {
          send(ws, { type: "ERROR", message: "Mindestens 25 Songs benötigt." });
          return;
        }
        boundRoom.participants = n;
        boundRoom.poolSize = poolSize;
        boundRoom.duration = Math.max(15, Math.min(240, Number(msg.duration) || 60));
        boundRoom.sheets = {};
        boundRoom.players = {};
        boundRoom.bingoOrder = [];
        boundRoom.gameOver = false;
        boundRoom.currentSongId = null;
        boundRoom.songs.forEach(s => (s.played = false));

        let pool = [];
        if (boundRoom.poolSongIds && boundRoom.poolSongIds.length === poolSize) {
          const idSet = new Set(boundRoom.poolSongIds);
          pool = boundRoom.songs.filter(s => idSet.has(s.id));
        }
        if (pool.length !== poolSize) {
          pool = shuffleArray(boundRoom.songs).slice(0, poolSize);
          boundRoom.poolSongIds = pool.map(x => x.id);
        }

        for (let s = 1; s <= n; s++) {
          boundRoom.sheets[s] = shuffleArray(pool).slice(0, 25).map(x => x.id);
        }
        boundRoom.locked = true;
        boundRoom.lastEvent = { kind: "SET", text: `Runde gestartet (${n} Sheets, Pool ${poolSize})`, ts: Date.now() };
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_RESET_ROUND") {
        boundRoom.locked = false;
        boundRoom.gameOver = false;
        boundRoom.bingoOrder = [];
        boundRoom.currentSongId = null;
        boundRoom.poolSongIds = [];
        boundRoom.sheets = {};
        boundRoom.players = {};
        boundRoom.songs.forEach(s => (s.played = false));
        boundRoom.lastEvent = { kind: "RESET", text: "Runde zurückgesetzt", ts: Date.now() };
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_SET_SPOTIFY") {
        boundRoom.spotifyUrl = String(msg.url || "").trim();
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_IMPORT_SONGS") {
        const lines = Array.isArray(msg.songs) ? msg.songs : [];
        const clean = lines
          .map((item, i) => ({
            id: i + 1,
            title: String(item.title || `Track ${i + 1}`).trim(),
            artist: String(item.artist || "Artist").trim(),
            played: false,
            spotifyUri: item.spotifyUri || null
          }))
          .slice(0, 100);
        if (clean.length < 25) {
          send(ws, { type: "ERROR", message: "Mindestens 25 Songs benötigt." });
          return;
        }
        boundRoom.songs = msg.replaceAll ? clean : [...boundRoom.songs, ...clean].slice(0, 100).map((s, i) => ({ ...s, id: i + 1 }));
        boundRoom.poolSize = Math.min(boundRoom.poolSize || 70, boundRoom.songs.length);
        boundRoom.locked = false;
        boundRoom.poolSongIds = [];
        boundRoom.sheets = {};
        boundRoom.currentSongId = null;
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_TOGGLE_SONG") {
        const song = boundRoom.songs.find(s => s.id === Number(msg.songId));
        if (!song) return;
        song.played = !song.played;
        if (song.played) boundRoom.currentSongId = song.id;
        else if (boundRoom.currentSongId === song.id) boundRoom.currentSongId = null;
        broadcastRoom(boundRoom);
      }

      if (msg.type === "HOST_SET_SONG_SPOTIFY_URI") {
        const song = boundRoom.songs.find(s => s.id === Number(msg.songId));
        if (!song) return;
        song.spotifyUri = msg.spotifyUri || null;
        broadcastRoom(boundRoom);
      }
    }

    if (boundClient.role === "player" && boundClient.playerId) {
      if (msg.type === "PLAYER_TOGGLE_CELL") {
        if (boundRoom.gameOver) return;
        const player = boundRoom.players[boundClient.playerId];
        const idx = Number(msg.index);
        if (!player || idx < 0 || idx >= 25) return;
        player.marks[idx] = !player.marks[idx];

        if (!player.bingo && checkBingo(player.marks)) {
          player.bingo = true;
          boundRoom.bingoOrder.push({ name: player.name, sheetNum: player.sheetNum });
          const count = boundRoom.bingoOrder.length;
          player.bingoOrderNum = count;
          const isFinal = count >= BINGO_GOAL;
          if (isFinal) boundRoom.gameOver = true;
          // Event is sent ONLY to the host (playerRoomState omits lastEvent)
          boundRoom.lastEvent = {
            kind: isFinal ? "GAME_OVER" : "BINGO",
            playerName: player.name,
            sheetNum: player.sheetNum,
            bingoCount: count,
            isFinal,
            ts: Date.now()
          };
        }
        broadcastRoom(boundRoom);
      }
    }
  });

  ws.on("close", () => {
    if (boundRoom && boundClient) {
      boundRoom.clients.delete(boundClient);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Disco Bingo Live (created by Anton) läuft auf http://localhost:${PORT}`);
});
