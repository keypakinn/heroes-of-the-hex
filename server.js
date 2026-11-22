// server.js — Express + Socket.IO · ห้อง รายการห้อง routes /healthz
'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Room, GameError, CONFIG } = require('./game');
const cardsLib = require('./server/cards');

const PORT = process.env.PORT || 3000;
const MIN_PLAYERS = Math.max(2, parseInt(process.env.MIN_PLAYERS || '2', 10) || 2);
const CARDS = cardsLib.load(path.join(__dirname, 'cards'));
const PUBLIC_CARDS = cardsLib.publicCatalog(CARDS);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get('/healthz', (req, res) => res.type('text').send('ok'));
app.get('/api/cards', (req, res) => res.json(PUBLIC_CARDS));
app.get('/preview', (req, res) => res.sendFile(path.join(__dirname, 'public', 'preview.html')));
app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'public', 'sw.js')); });
app.use('/cards', express.static(path.join(__dirname, 'cards'), { maxAge: '30d' }));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

const rooms = new Map(); // code -> Room
const sockRoom = new Map(); // socket.id -> {code, pid}
const listeners = new Set(); // socket ที่ดูรายการห้อง

function newCode() { // R-5-05 ตัวเลข 4 หลัก ตัวแรก 1–9
  for (let i = 0; i < 1000; i++) { const c = String(1000 + crypto.randomInt(9000)); if (!rooms.has(c)) return c; }
  throw new GameError('SERVER_BUSY', 'สร้างห้องไม่ได้ ลองใหม่');
}
const pending = new Set();
function scheduleBroadcast(room) {
  if (pending.has(room.code)) return; pending.add(room.code);
  setImmediate(() => { pending.delete(room.code); broadcast(room); });
}
function broadcast(room) {
  const sn = Date.now();
  for (const [sid, info] of sockRoom) {
    if (info.code !== room.code) continue;
    const s = io.sockets.sockets.get(sid); if (!s) continue;
    try { s.emit('state', Object.assign(room.getState(info.pid), { serverNow: sn })); } catch (e) { console.error('state error', e); }
  }
  roomsDirty = true;
}
function makeRoom(code) {
  const room = new Room(code, { cards: CARDS.ok ? CARDS.byId : {}, minPlayers: MIN_PLAYERS, onChange: (r) => scheduleBroadcast(r) });
  room.idleSince = null; rooms.set(code, room); return room;
}
function socketsOf(code, pid) { let n = 0; for (const v of sockRoom.values()) if (v.code === code && v.pid === pid) n++; return n; }
function attach(socket, code, pid) { detach(socket); sockRoom.set(socket.id, { code, pid }); socket.join(code); const r = rooms.get(code); if (r) r.setConnected(pid, true); }
function detach(socket) {
  const info = sockRoom.get(socket.id); if (!info) return; sockRoom.delete(socket.id); socket.leave(info.code);
  const r = rooms.get(info.code); if (r && socketsOf(info.code, info.pid) === 0) r.setConnected(info.pid, false);
}
function roomCard(r) { // R-5-02 ไม่มีรหัสผ่าน/token
  const host = r.players.get(r.hostPid);
  const count = r.activePlayers().length;
  const status = r.phase !== 'LOBBY' ? 'playing' : count >= CONFIG.MAX_PLAYERS ? 'full' : 'open';
  return { code: r.code, name: r.meta.name, private: r.meta.private, host: host ? host.name : '', count, max: CONFIG.MAX_PLAYERS, mode: r.settings.mode, status };
}
let roomsDirty = true;
function roomList() {
  const rank = { open: 0, full: 1, playing: 2 };
  return [...rooms.values()].filter(r => r.connectedCount() > 0).map(roomCard).sort((a, b) => rank[a.status] - rank[b.status]).slice(0, 100);
}
setInterval(() => { // R-5-01 ตรวจทุก 0.5 วิ
  if (!roomsDirty || !listeners.size) return; roomsDirty = false;
  const list = roomList(); for (const id of listeners) { const s = io.sockets.sockets.get(id); if (s) s.emit('rooms', list); else listeners.delete(id); }
}, 500);
setInterval(() => { // งานเบื้องหลัง: ลบห้องที่ไม่มีใครเชื่อมต่อนาน ROOM_IDLE_CLOSE (10 นาที) · ลบคนหลุดใน lobby เกิน 2 นาที
  try {
    const now = Date.now();
    for (const [code, r] of rooms) {
      if (r.phase === 'LOBBY') for (const p of [...r.players.values()]) if (!p.connected && p.disconnectedAt && now - p.disconnectedAt > 120000) r.leave(p.pid);
      if (r.connectedCount() > 0) r.idleSince = null;
      else if (!r.idleSince) r.idleSince = now;
      else if (now - r.idleSince > 10 * 60000) { r.dispose(); rooms.delete(code); roomsDirty = true; }
    }
  } catch (e) { console.error('sweep error', e); }
}, 5000);

function safe(socket, ack, fn) { // ครอบทุก handler
  const reply = typeof ack === 'function' ? ack : () => {};
  try { const res = fn(); reply(Object.assign({ ok: true }, res || {})); }
  catch (e) {
    if (e instanceof GameError) reply({ ok: false, error: { code: e.code, message: e.message } });
    else { console.error(e); reply({ ok: false, error: { code: 'SERVER_ERROR', message: 'เกิดข้อผิดพลาด ลองใหม่' } }); }
  }
}
function dedupe(socket, msg, ack, fn) { // R-12-02
  const id = msg && msg.reqId; const cache = socket.data.reqs || (socket.data.reqs = new Map());
  if (id && cache.has(id)) { if (typeof ack === 'function') ack(cache.get(id)); return; }
  safe(socket, (res) => { if (id) { cache.set(String(id).slice(0, 40), res); if (cache.size > 50) cache.delete(cache.keys().next().value); } if (typeof ack === 'function') ack(res); }, fn);
}
function joined(socket, room, p) {
  attach(socket, room.code, p.pid);
  return { code: room.code, pid: p.pid, token: p.token, cardsVersion: CARDS.version };
}

io.on('connection', (socket) => {
  socket.on('list_rooms', (m, ack) => safe(socket, ack, () => { listeners.add(socket.id); socket.emit('rooms', roomList()); }));
  socket.on('unlist_rooms', (m, ack) => safe(socket, ack, () => { listeners.delete(socket.id); }));
  socket.on('find_room', (m, ack) => safe(socket, ack, () => { // R-5-03
    const r = rooms.get(String(m && m.code || '')); if (!r) throw new GameError('ROOM_NOT_FOUND', 'ไม่พบห้องนี้'); return { room: roomCard(r) };
  }));
  socket.on('create_room', (m, ack) => dedupe(socket, m, ack, () => {
    m = m || {}; const room = makeRoom(newCode());
    try {
      const p = room.addPlayer(m.name);
      if (m.roomName) room.setMeta(p.pid, { name: m.roomName });
      if (m.private) room.setMeta(p.pid, { private: true, password: m.password });
      return joined(socket, room, p);
    } catch (e) { rooms.delete(room.code); throw e; }
  }));
  socket.on('join_room', (m, ack) => dedupe(socket, m, ack, () => {
    m = m || {}; const room = rooms.get(String(m.code || ''));
    if (!room) throw new GameError('ROOM_NOT_FOUND', 'ไม่พบห้องนี้');
    if (room.meta.private && String(m.password || '') !== room.meta.password) throw new GameError('BAD_PASSWORD', 'รหัสผ่านไม่ถูกต้อง'); // R-5-06
    const p = room.addPlayer(m.name);
    return joined(socket, room, p);
  }));
  socket.on('rejoin', (m, ack) => safe(socket, ack, () => { // R-12-10
    m = m || {}; const room = rooms.get(String(m.code || ''));
    if (!room) throw new GameError('ROOM_NOT_FOUND', 'ห้องหายเพราะเซิร์ฟเวอร์เริ่มใหม่'); // R-12-14
    const p = [...room.players.values()].find(x => x.token === m.token && !x.left);
    if (!p) throw new GameError('BAD_TOKEN', 'เข้าห้องเดิมไม่ได้');
    return joined(socket, room, p);
  }));
  socket.on('leave_room', (m, ack) => safe(socket, ack, () => {
    const info = sockRoom.get(socket.id); if (!info) return;
    const room = rooms.get(info.code); detach(socket); if (room) room.leave(info.pid);
  }));
  socket.on('action', (m, ack) => dedupe(socket, m, ack, () => {
    const info = sockRoom.get(socket.id); if (!info) throw new GameError('BAD_TOKEN', 'ยังไม่ได้อยู่ในห้อง');
    const room = rooms.get(info.code); if (!room) throw new GameError('ROOM_NOT_FOUND', 'ไม่พบห้องนี้');
    const pid = info.pid; m = m || {};
    switch (m.type) {
      case 'room_meta': room.setMeta(pid, m.meta || {}); break;
      case 'update_settings': room.updateSettings(pid, m.settings || {}); break;
      case 'start_game': room.startGame(pid); break;
      case 'pick_hero': room.pickHero(pid, m.heroId); break;
      case 'pick_classes': room.pickClasses(pid, m.classIds, !!m.confirm); break;
      case 'place': room.place(pid, m.placement, !!m.confirm); break;
      case 'suggest_placement': return { placement: room.suggestPlacement(pid) };
      case 'rematch': room.rematch(pid, !!m.want); break;
      case 'back_to_lobby': room.backToLobby(pid); break;
      default: room.act(pid, m);
    }
  }));
  socket.on('disconnect', () => { listeners.delete(socket.id); try { detach(socket); } catch (e) { console.error(e); } });
});

process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));
server.listen(PORT, () => console.log(`Heroes of the Hex on :${PORT} · cards ${CARDS.cards.length} ok=${CARDS.ok} v=${CARDS.version}`));
