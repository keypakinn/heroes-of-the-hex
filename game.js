// game.js — กติกาทั้งหมดของ Heroes of the Hex (spec v1.0) · ไม่ import network
'use strict';
const crypto = require('crypto');
const HEX = require('./shared/hex.js');
const { key, parse, dist } = HEX;

class GameError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// หัวข้อ 3 — ตาราง config (ค่า HP/เดิน/ราคา มาจาก cards.csv)
const CONFIG = {
  MIN_PLAYERS: 2, MAX_PLAYERS: 6, TEAM_PLAYER_COUNTS: [4, 6], ARMY_CLASS_PICK: 4,
  DIE_FACES: [1, 1, 2, 2, 3, 'star'], FREE_ENERGY: 4, ENERGY_CAP: 8, ENERGY_START: 0, SPIRIT_START: 0,
  SPIRIT_CAP: 3, STAR_SPIRIT: 1, KILL_SPIRIT: 1, BOSS_KILL_SPIRIT: 1, CREEP_KILL_ENERGY: 1,
  MOVE_COST: 1, MELEE_COST: 1, HERO_MAX_DMG: 3,
  MAGE_MIN_RANGE: 2, MAGE_MAX_RANGE: 4, RANGER_MIN_RANGE: 1, RANGER_MAX_RANGE: 4,
  HEAL_RANGE: 3, HEAL_AMOUNT: 1, STEALTH_DMG: 2, STEALTH_COOLDOWN: 3, TRAP_MAX: 2, TRAP_DMG: 1,
  BLINK_RANGE: 3, BLINK_FLAG_MIN: 2, SWAP_RANGE: 2, WALL_LENGTH: 3, WALL_RANGE: 3, WALL_TURNS: 2,
  HUNTER_REVEAL_RANGE: 4, HUNTER_SHOT_MIN: 1, HUNTER_SHOT_MAX: 3, HUNTER_SHOT_DMG: 1, BIND_RANGE: 3,
  COMMANDER_ENERGY: 3, TITAN_MAX_TAKEN: 2, PALADIN_EVERY: 3, PALADIN_HEAL: 1, WINDRUNNER_FREE_STEPS: 1,
  CARRIER_ARMOR: 2, COMMON_RESPAWN_WAIT: 1, HERO_RESPAWN_WAIT: 2, RESPAWN_SPIRIT_PER_TURN: 1,
  BOSS_DMG: 1, CREEP_LEASH: 2, CREEP_RESPAWN: 4, SLIME_RESPAWN: 4, CAMP_FRACTION: 0.5,
  SD: { 2: [14, 16, 18, 21], 3: [8, 11, 14, 17], 4: [9, 11, 13, 16], 5: [8, 10, 12, 15], 6: [7, 9, 11, 14] },
  SD_ENERGY_CAP: 10, SD_LANE_WIDTH: 1.1, SD_CORE_RADIUS: 2, SD_PLANT_FRACTION: 0.5, SD_WARN_ROUNDS: 2,
  TURN_TIME: 30, TIME_BANK: 60, HERO_PICK_TIME: 30, CLASS_PICK_TIME: 45, PLACE_TIME: 60, ORDER_ROLL_SHOW: 3,
  NEUTRAL_SHOW_MAX: 2, AFK_TIMEOUTS: 3, NAME_MAX: 16, ROOM_NAME_MAX: 20,
  PLAYER_COLORS: ['#3A86FF', '#E63946', '#2DC653', '#FF9F1C', '#9B5DE5', '#FF4D8D'],
};
const CLASS_IDS = ['mage', 'ranger', 'priest', 'guardian', 'nightblade', 'trapper'];
const HERO_IDS = ['blinker', 'switcher', 'architect', 'hunter', 'hexbinder', 'soulkeeper', 'commander', 'titan', 'paladin', 'windrunner'];
const UNIT_ORDER = ['hero', 'mage', 'ranger', 'priest', 'guardian', 'nightblade', 'trapper'];
const FORMATION = ['hero', 'guardian', 'ranger', 'mage', 'priest', 'nightblade', 'trapper']; // R-5-25
const ALL_IDS = CLASS_IDS.concat(HERO_IDS, ['core-guardian', 'biter', 'bumpkin', 'slime']);

function validateConfig(c) { // หัวข้อ 3.7 ตรวจตอนเริ่ม
  for (const n of [2, 3, 4, 5, 6]) {
    const s = c.SD[n]; if (!s || !(s[0] < s[1] && s[1] < s[2] && s[2] < s[3])) throw new Error('CONFIG SD invalid for ' + n);
  }
  if (!(c.ENERGY_CAP <= c.SD_ENERGY_CAP)) throw new Error('CONFIG energy cap');
  if (!(c.ARMY_CLASS_PICK > 0 && c.ARMY_CLASS_PICK <= 6)) throw new Error('CONFIG ARMY_CLASS_PICK');
}
validateConfig(CONFIG);

class Room {
  constructor(code, opts = {}) {
    this.code = code;
    this.cards = opts.cards || {}; // catalog: id -> {id,name,kind,hp,move,cost,...}
    this.rand = opts.rand || Math.random;
    this.randInt = opts.randInt || ((n) => crypto.randomInt(n)); // R-12-03
    this.onChange = opts.onChange || (() => {});
    this.minPlayers = opts.minPlayers || CONFIG.MIN_PLAYERS;
    this.now = opts.now || (() => Date.now());
    this.useTimers = opts.timers !== false;
    this.players = new Map(); this.joinSeq = 0;
    this.phase = 'LOBBY'; this.hostPid = null;
    this.meta = { name: '', private: false, password: '' };
    this.settings = { mode: 'ffa' };
    this.log = []; this.fxSeq = 0; this.fx = [];
    this._timer = null; this._timerFn = null; this.deadline = null;
    this.result = null;
  }

  // ---------------- ผู้เล่นและห้อง ----------------
  cleanName(name, max) {
    const s = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (s.length < 1 || s.length > max) return null; return s;
  }
  addPlayer(name) {
    const n = this.cleanName(name, CONFIG.NAME_MAX); if (!n) throw new GameError('NAME_INVALID', 'ชื่อต้องยาว 1–' + CONFIG.NAME_MAX + ' ตัว');
    if (this.phase !== 'LOBBY' || this.activePlayers().length >= CONFIG.MAX_PLAYERS) throw new GameError('ROOM_FULL', 'ห้องเต็มหรือเริ่มเกมแล้ว'); // R-5-06
    let nm = n, i = 2; const names = new Set([...this.players.values()].map(p => p.name));
    while (names.has(nm)) nm = `${n} (${i++})`; // R-5-04
    const used = new Set([...this.players.values()].map(p => p.color));
    const color = CONFIG.PLAYER_COLORS.find(c => !used.has(c)) || CONFIG.PLAYER_COLORS[0]; // R-5-09
    const pid = crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(16).toString('hex');
    const p = { pid, name: nm, color, token, connected: true, afk: false, left: false, timeouts: 0, joinSeq: this.joinSeq++, disconnectedAt: null };
    this.players.set(pid, p);
    if (!this.hostPid) { this.hostPid = pid; if (!this.meta.name) this.meta.name = 'ห้องของ ' + nm; }
    this.changed(); return p;
  }
  activePlayers() { return [...this.players.values()].filter(p => !p.left); }
  connectedCount() { return [...this.players.values()].filter(p => p.connected && !p.left).length; }
  setConnected(pid, on) {
    const p = this.players.get(pid); if (!p) return;
    p.connected = on; p.disconnectedAt = on ? null : this.now();
    if (!on && pid === this.hostPid) this.transferHost(); // R-5-10
    this.changed();
  }
  transferHost() {
    const c = [...this.players.values()].filter(p => p.connected && !p.left && p.pid !== this.hostPid).sort((a, b) => a.joinSeq - b.joinSeq)[0];
    if (c) this.hostPid = c.pid;
  }
  requireHost(pid) { if (pid !== this.hostPid) throw new GameError('NOT_HOST', 'เฉพาะหัวห้อง'); }
  setMeta(pid, meta) { // R-5-08
    this.requireHost(pid); if (!['LOBBY', 'GAME_OVER'].includes(this.phase)) throw new GameError('BAD_PHASE');
    if (meta.name != null) { const n = this.cleanName(meta.name, CONFIG.ROOM_NAME_MAX); if (!n) throw new GameError('ROOM_NAME_INVALID', 'ชื่อห้องยาว 1–20 ตัว'); this.meta.name = n; }
    if (meta.private != null) this.meta.private = !!meta.private;
    if (meta.password != null || meta.private != null) {
      const pw = meta.password != null ? String(meta.password) : this.meta.password;
      if (this.meta.private && !/^\d{4}$/.test(pw)) throw new GameError('PASSWORD_INVALID', 'รหัสผ่านต้องเป็นตัวเลข 4 หลัก');
      this.meta.password = this.meta.private ? pw : '';
    }
    this.changed();
  }
  updateSettings(pid, s) {
    this.requireHost(pid); if (!['LOBBY', 'GAME_OVER'].includes(this.phase)) throw new GameError('BAD_PHASE');
    if (s && (s.mode === 'ffa' || s.mode === 'team')) this.settings.mode = s.mode;
    this.changed();
  }
  cardsReady() { return ALL_IDS.every(id => this.cards[id]); } // R-4.1-04

  // ---------------- timer (server) ----------------
  setTimer(seconds, fn) {
    this.clearTimer(); this.deadline = this.now() + seconds * 1000; this._timerFn = fn;
    if (this.useTimers) this._timer = setTimeout(() => this._fire(), seconds * 1000);
  }
  clearTimer() { if (this._timer) clearTimeout(this._timer); this._timer = null; this._timerFn = null; this.deadline = null; }
  _fire() { const fn = this._timerFn; this._timer = null; this._timerFn = null; if (fn) { try { fn(); } catch (e) { console.error('timer error', e); } this.changed(); } }
  endPhaseNow() { this._fire(); }
  dispose() { this.clearTimer(); }

  changed() { try { this.onChange(this); } catch (e) { console.error(e); } }

  // ---------------- เริ่มเกม (R-5-11, หัวข้อ 5.4) ----------------
  startGame(pid) {
    this.requireHost(pid);
    if (this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER') throw new GameError('BAD_PHASE');
    const ps = this.activePlayers().filter(p => p.connected);
    if (ps.length < this.minPlayers) throw new GameError('NOT_ENOUGH_PLAYERS', 'ต้องมีผู้เล่นอย่างน้อย ' + this.minPlayers + ' คน');
    if (this.settings.mode === 'team' && !CONFIG.TEAM_PLAYER_COUNTS.includes(ps.length)) throw new GameError('TEAM_COUNT', 'โหมดทีมต้องมี 4 หรือ 6 คนพอดี');
    if (!this.cardsReady()) throw new GameError('CARDS_NOT_READY', 'ข้อมูลการ์ดไม่ครบ');
    // ผู้เล่นที่ไม่เชื่อมต่อตอนเริ่ม ไม่ได้เล่น
    for (const p of this.players.values()) if (!p.connected) this.players.delete(p.pid);
    this.setupMatch();
  }
  setupMatch() {
    const ps = this.activePlayers();
    const n = ps.length; this.n = n; this.R = HEX.radiusFor(n);
    this.team = this.settings.mode === 'team';
    for (const p of ps) Object.assign(p, { team: null, side: null, heroId: null, classIds: [], classConfirmed: false, placeConfirmed: false,
      energy: CONFIG.ENERGY_START, spirit: CONFIG.SPIRIT_START, kills: 0, deaths: 0, bossDmg: 0, timeBank: CONFIG.TIME_BANK * 1000, timeouts: 0, afk: false, roll: null });
    this.result = null; this.log = []; this.fx = [];
    // R-5-20 ลำดับเล่น
    const d6 = () => 1 + this.randInt(6);
    const orderGroup = (arr) => { // ทอยแล้วเรียง เสมอทอยใหม่ในกลุ่ม
      const rolls = arr.map(x => ({ x, r: d6() })); const hist = rolls.map(o => ({ x: o.x, rolls: [o.r] }));
      const sortTies = (list, depth = 0) => {
        if (depth > 20) return list; // กันวนไม่รู้จบ
        const groups = {}; list.forEach(o => (groups[o.r] = groups[o.r] || []).push(o));
        const keys = Object.keys(groups).map(Number).sort((a, b) => b - a); let out = [];
        for (const k of keys) {
          const g = groups[k];
          if (g.length === 1) out.push(g[0]);
          else { const rr = g.map(o => ({ x: o.x, r: d6() })); rr.forEach(o => hist.find(h => h.x === o.x).rolls.push(o.r)); out = out.concat(sortTies(rr, depth + 1)); }
        }
        return out;
      };
      return { order: sortTies(rolls).map(o => o.x), hist };
    };
    let order;
    if (this.team) {
      const shuffled = this.shuffle(ps.map(p => p.pid)); const half = n / 2;
      const A = shuffled.slice(0, half), B = shuffled.slice(half); // R-5-12 สุ่มแบ่งทีม
      A.forEach(id => (this.players.get(id).team = 'A')); B.forEach(id => (this.players.get(id).team = 'B'));
      const t = orderGroup(['A', 'B']); this.teamRolls = t.hist;
      const oa = orderGroup(A), ob = orderGroup(B);
      [...oa.hist, ...ob.hist].forEach(h => (this.players.get(h.x).roll = h.rolls));
      const first = t.order[0] === 'A' ? oa.order : ob.order, second = t.order[0] === 'A' ? ob.order : oa.order;
      order = []; for (let i = 0; i < half; i++) order.push(first[i], second[i]);
      // R-5-21 ด้านของทีม
      const sidesA = n === 4 ? [0, 1] : [0, 1, 2], sidesB = n === 4 ? [3, 4] : [3, 4, 5];
      this.shuffle(A).forEach((id, i) => (this.players.get(id).side = sidesA[i]));
      this.shuffle(B).forEach((id, i) => (this.players.get(id).side = sidesB[i]));
    } else {
      const o = orderGroup(ps.map(p => p.pid)); order = o.order; o.hist.forEach(h => (this.players.get(h.x).roll = h.rolls));
      const sides = this.shuffle(HEX.SIDES[n].slice()); ps.forEach((p, i) => (p.side = sides[i])); // R-5-21
    }
    this.order = order;
    this.units = []; this.uidSeq = 0; this.neutrals = []; this.traps = []; this.walls = new Map(); this.closed = new Set();
    this.shields = new Map(); this.flag = { pos: [0, 0], holder: null, openAfterTurnNo: null }; this.bossAlive = true;
    this.round = 0; this.turnNo = 0; this.turnIdx = -1; this.currentPid = null; this.local = null;
    this.phase = 'ORDER';
    this.setTimer(CONFIG.ORDER_ROLL_SHOW, () => this.beginHeroPick());
    this.changed();
  }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = this.randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  beginHeroPick() { // R-5-22
    this.phase = 'HERO_PICK'; this.pickOrder = this.order.slice().reverse(); this.pickIdx = -1; this.nextHeroPick();
  }
  nextHeroPick() {
    this.pickIdx++;
    while (this.pickIdx < this.pickOrder.length && this.players.get(this.pickOrder[this.pickIdx]).left) this.pickIdx++;
    if (this.pickIdx >= this.pickOrder.length) return this.beginClassPick();
    this.setTimer(CONFIG.HERO_PICK_TIME, () => {
      const taken = this.takenHeroes(); const left = HERO_IDS.filter(h => !taken.has(h));
      this.players.get(this.pickOrder[this.pickIdx]).heroId = left[this.randInt(left.length)];
      this.nextHeroPick();
    });
  }
  takenHeroes() { return new Set(this.activePlayers().map(p => p.heroId).filter(Boolean)); }
  pickHero(pid, heroId) {
    if (this.phase !== 'HERO_PICK') throw new GameError('BAD_PHASE');
    if (this.pickOrder[this.pickIdx] !== pid) throw new GameError('NOT_YOUR_TURN', 'ยังไม่ถึงตาเลือก');
    if (!HERO_IDS.includes(heroId)) throw new GameError('BAD_REQUEST');
    if (this.takenHeroes().has(heroId)) throw new GameError('HERO_TAKEN', 'ฮีโร่นี้ถูกเลือกแล้ว');
    this.players.get(pid).heroId = heroId; this.nextHeroPick(); this.changed();
  }
  beginClassPick() { // R-5-23
    this.phase = 'CLASS_PICK';
    this.setTimer(CONFIG.CLASS_PICK_TIME, () => this.endClassPick());
  }
  pickClasses(pid, ids, confirm) {
    if (this.phase !== 'CLASS_PICK') throw new GameError('BAD_PHASE');
    const p = this.players.get(pid); if (!p || p.left) throw new GameError('BAD_REQUEST');
    if (p.classConfirmed) throw new GameError('BAD_PHASE', 'ยืนยันแล้ว');
    if (!Array.isArray(ids) || ids.length > CONFIG.ARMY_CLASS_PICK || new Set(ids).size !== ids.length || !ids.every(i => CLASS_IDS.includes(i)))
      throw new GameError('BAD_CLASS_PICK', 'เลือกคลาสไม่ถูกต้อง');
    if (confirm && ids.length !== CONFIG.ARMY_CLASS_PICK) throw new GameError('BAD_CLASS_PICK', 'ต้องเลือกครบ ' + CONFIG.ARMY_CLASS_PICK + ' คลาส');
    p.classIds = ids.slice(); if (confirm) p.classConfirmed = true;
    if (this.activePlayers().every(x => x.classConfirmed)) this.endClassPick();
    this.changed();
  }
  endClassPick() {
    if (this.phase !== 'CLASS_PICK') return;
    for (const p of this.activePlayers()) {
      const left = this.shuffle(CLASS_IDS.filter(c => !p.classIds.includes(c)));
      while (p.classIds.length < CONFIG.ARMY_CLASS_PICK) p.classIds.push(left.shift());
      p.classConfirmed = true;
      // สร้างหน่วย
      this.makeUnit(p.pid, p.heroId, 'hero');
      for (const c of CLASS_IDS) if (p.classIds.includes(c)) this.makeUnit(p.pid, c, 'class');
    }
    this.phase = 'PLACING';
    this.setTimer(CONFIG.PLACE_TIME, () => this.endPlacing());
  }
  makeUnit(owner, cardId, kind) {
    const c = this.cards[cardId];
    const u = { uid: 'u' + (this.uidSeq++), owner, cardId, kind, hp: c.hp, maxHp: c.hp, move: c.move, cost: c.cost, pos: null, alive: true,
      respawnIn: 0, protected: false, rooted: 0, slowed: 0, armor: 0, stealth: false, stealthTurns: 0, stealthCd: 0,
      paladinIn: CONFIG.PALADIN_EVERY, diedOwnTurn: false };
    this.units.push(u); return u;
  }
  zone(pid) { const p = this.players.get(pid); return HEX.startZone(p.side, this.R); }
  base(pid) { return HEX.baseOf(this.players.get(pid).side, this.R); }
  place(pid, placement, confirm) { // R-5-24
    if (this.phase !== 'PLACING') throw new GameError('BAD_PHASE');
    const p = this.players.get(pid); if (!p || p.left) throw new GameError('BAD_REQUEST');
    if (p.placeConfirmed) throw new GameError('BAD_PHASE', 'ยืนยันแล้ว');
    if (!Array.isArray(placement)) throw new GameError('BAD_REQUEST');
    const zone = new Set(this.zone(pid).map(c => key(...c)));
    const mine = this.units.filter(u => u.owner === pid);
    const seen = new Set(); const next = new Map();
    for (const it of placement) {
      const u = mine.find(x => x.uid === it.uid); const k = key(it.q, it.r);
      if (!u || !zone.has(k) || seen.has(k) || next.has(u.uid)) throw new GameError('PLACEMENT_INVALID', 'วางได้เฉพาะในโซนเริ่ม ช่องละ 1 ตัว');
      seen.add(k); next.set(u.uid, [it.q, it.r]);
    }
    for (const u of mine) u.pos = next.get(u.uid) || null;
    if (confirm) {
      if (mine.some(u => !u.pos)) throw new GameError('PLACEMENT_INVALID', 'ต้องวางให้ครบทุกตัว');
      p.placeConfirmed = true;
    }
    if (this.activePlayers().every(x => x.placeConfirmed)) this.endPlacing();
    this.changed();
  }
  suggestPlacement(pid) { // R-5-25
    const zone = this.zone(pid); const mine = this.units.filter(u => u.owner === pid);
    const sorted = FORMATION.map(k => mine.find(u => (k === 'hero' ? u.kind === 'hero' : u.cardId === k))).filter(Boolean);
    return sorted.map((u, i) => ({ uid: u.uid, q: zone[i][0], r: zone[i][1] }));
  }
  endPlacing() {
    if (this.phase !== 'PLACING') return;
    for (const p of this.activePlayers()) {
      const mine = this.units.filter(u => u.owner === p.pid);
      const used = new Set(mine.filter(u => u.pos).map(u => key(...u.pos)));
      const free = this.zone(p.pid).filter(c => !used.has(key(...c)));
      for (const k of FORMATION) {
        const u = mine.find(x => (k === 'hero' ? x.kind === 'hero' : x.cardId === k));
        if (u && !u.pos) u.pos = free.shift();
      }
      p.placeConfirmed = true;
    }
    this.startPlaying();
  }
  startPlaying() {
    // ฝ่ายกลาง (5.2)
    const camps = HEX.camps(this.R, CONFIG.CAMP_FRACTION); let nid = 0;
    camps.forEach((cp, side) => { ['biter', 'bumpkin'].forEach((id, i) => this.neutrals.push(this.makeNeutral('n' + nid++, id, cp[i], side))); });
    HEX.slimeCells().forEach(c => this.neutrals.push(this.makeNeutral('n' + nid++, 'slime', c, null)));
    this.neutrals.push(this.makeNeutral('n' + nid++, 'core-guardian', [0, 0], null));
    this.shrinkList = HEX.shrinkCells(this.n, this.R, CONFIG.SD_LANE_WIDTH, CONFIG.SD_CORE_RADIUS, CONFIG.CAMP_FRACTION);
    this.phase = 'PLAYING';
    this.startRound();
  }
  makeNeutral(nid, cardId, cell, campSide) {
    const c = this.cards[cardId];
    return { nid, cardId, hp: c.hp, maxHp: c.hp, pos: cell.slice(), home: cell.slice(), alive: true, respawnIn: 0, campSide };
  }

  // ---------------- มุมมองและช่อง ----------------
  allied(a, b) { if (a === b) return true; if (!this.team) return false; const pa = this.players.get(a), pb = this.players.get(b); return !!(pa && pb && pa.team === pb.team); }
  canSee(viewer, u) { return !u.stealth || this.allied(viewer, u.owner); }
  livingUnits() { return this.units.filter(u => u.alive && u.pos); }
  occupantAt(k) { // มุม server
    for (const u of this.units) if (u.alive && u.pos && key(...u.pos) === k) return { type: 'unit', o: u };
    for (const n of this.neutrals) if (n.alive && key(...n.pos) === k) return { type: 'neutral', o: n };
    return null;
  }
  blockedCell(k) { return this.walls.has(k) || this.closed.has(k); }
  onBoard(c) { return HEX.onBoard(c, this.R); }
  visibleOccupant(viewer, k) { const oc = this.occupantAt(k); if (!oc) return null; if (oc.type === 'unit' && !this.canSee(viewer, oc.o)) return null; return oc; }
  emptyFor(viewer, c) { const k = key(...c); return this.onBoard(c) && !this.blockedCell(k) && !this.visibleOccupant(viewer, k); }
  emptyServer(c) { const k = key(...c); return this.onBoard(c) && !this.blockedCell(k) && !this.occupantAt(k); }
  passableFor(pid, c) { // R-7-13
    const k = key(...c); if (!this.onBoard(c) || this.blockedCell(k)) return false;
    const oc = this.visibleOccupant(pid, k); if (!oc) return true;
    return oc.type === 'unit' && this.allied(pid, oc.o.owner);
  }
  hiddenEnemyNB(pid, k) { const oc = this.occupantAt(k); return oc && oc.type === 'unit' && oc.o.stealth && !this.allied(pid, oc.o.owner) ? oc.o : null; }
  phaseSD(r = this.round) { const s = CONFIG.SD[this.n]; return [s[0], s[1], s[2]].filter(x => x <= r).length; } // R-7-130
  roundLimit() { return CONFIG.SD[this.n][3]; }
  energyCap() { return this.phaseSD() >= 2 ? CONFIG.SD_ENERGY_CAP : CONFIG.ENERGY_CAP; }
  diceCount() { const ph = this.phaseSD(); return ph >= 3 ? 3 : ph >= 1 ? 2 : 1; }
  moveBonus() { const ph = this.phaseSD(); return ph >= 3 ? 2 : ph >= 1 ? 1 : 0; }
  maxSteps(u) { if (u.rooted > 0) return 0; return Math.max(0, u.move + this.moveBonus() - (u.slowed > 0 ? 1 : 0)); } // R-7-10
  plantOk(pid, c) { // R-9-01, R-7-131
    const bases = this.activePlayers().filter(p => this.allied(pid, p.pid) && !p.left).map(p => this.base(p.pid));
    const rad = this.phaseSD() >= 3 ? Math.floor(this.R * CONFIG.SD_PLANT_FRACTION) : 0;
    return bases.some(b => dist(b, c) <= rad);
  }
  flagPos() { if (this.flag.holder) { const u = this.unitById(this.flag.holder); return u.pos; } return this.flag.pos; }
  flagOpen() { return !this.bossAlive && this.flag.openAfterTurnNo != null && this.turnNo > this.flag.openAfterTurnNo; } // R-7-100, R-8-08
  unitById(uid) { return this.units.find(u => u.uid === uid); }
  neutralById(nid) { return this.neutrals.find(n => n.nid === nid); }
  allBases() { return this.activePlayers().map(p => this.base(p.pid)); }
  allZonesSet() { const s = new Set(); for (const p of this.activePlayers()) this.zone(p.pid).forEach(c => s.add(key(...c))); return s; }

  // ---------------- fx / log (R-4-02) ----------------
  emit(ev, vis) { ev.seq = ++this.fxSeq; ev.vis = vis || null; this.fx.push(ev); if (this.fx.length > 200) this.fx.splice(0, this.fx.length - 200);
    this.log.push(ev); if (this.log.length > 5000) this.log.shift(); } // R-12-04
  visFor(pid) { return [...this.players.keys()].filter(x => this.allied(x, pid)); }

  // ---------------- รอบและเทิร์น ----------------
  startRound() {
    this.round++;
    if (this.phaseSD() >= 2) this.applyShrink(); // R-7-132
    const ph = this.phaseSD();
    if (ph !== this.lastPhaseSD) { if (ph > 0) this.emit({ t: 'sd', phase: ph }); this.lastPhaseSD = ph; }
    this.turnIdx = -1; this.nextTurn();
  }
  applyShrink() {
    const fp = key(...this.flagPos());
    for (const c of this.shrinkList) {
      const k = key(...c);
      if (this.closed.has(k) || k === fp || this.occupantAt(k)) continue;
      this.closed.add(k); this.walls.delete(k); this.traps = this.traps.filter(t => t.cell !== k); // R-7-72
    }
  }
  nextTurn() {
    if (this.phase !== 'PLAYING') return;
    for (;;) {
      this.turnIdx++;
      if (this.turnIdx >= this.order.length) return this.neutralTurn();
      const p = this.players.get(this.order[this.turnIdx]);
      if (p && !p.left) return this.beginTurn(p.pid);
    }
  }
  beginTurn(pid) { // R-7-02
    this.turnNo++; this.currentPid = pid; const p = this.players.get(pid);
    this.local = { moveUsed: {}, actionUsed: {}, powerUsed: false, wrFreeUsed: false, hunterShot: false, firstCmd: true, usingBank: false, bankStart: 0 };
    for (const u of this.units) if (u.owner === pid) { u.protected = false; }
    for (const u of this.units) if (u.owner === pid && !u.alive && u.respawnIn === 0) this.respawn(u); // R-7-112
    // ทอย
    const dice = []; let e = CONFIG.FREE_ENERGY;
    for (let i = 0; i < this.diceCount(); i++) { const f = CONFIG.DIE_FACES[this.randInt(6)]; dice.push(f); if (f === 'star') p.spirit = Math.min(CONFIG.SPIRIT_CAP, p.spirit + CONFIG.STAR_SPIRIT); else e += f; }
    p.energy = Math.min(this.energyCap(), p.energy + e);
    this.lastDice = { pid, dice };
    this.emit({ t: 'dice', pid, dice });
    for (const u of this.units) if (u.owner === pid && u.alive && u.cardId === 'paladin') { // ข้อ 4
      u.paladinIn--;
      if (u.paladinIn <= 0) {
        u.paladinIn = CONFIG.PALADIN_EVERY;
        for (const v of this.livingUnits()) if (this.allied(pid, v.owner) && (v === u || dist(v.pos, u.pos) === 1)) this.heal(v, CONFIG.PALADIN_HEAL, u.uid);
      }
    }
    if (p.afk) { this.endTurn(pid, true); return; } // R-12-06
    this.setTimer(CONFIG.TURN_TIME, () => this.turnTimeout());
  }
  turnTimeout() { // R-12-05
    const p = this.players.get(this.currentPid); if (!p) return;
    if (!this.local.usingBank && p.timeBank > 0) {
      this.local.usingBank = true; this.local.bankStart = this.now();
      this.setTimer(p.timeBank / 1000, () => this.turnTimeout()); return;
    }
    if (this.local.usingBank) p.timeBank = 0;
    p.timeouts++; if (p.timeouts >= CONFIG.AFK_TIMEOUTS) p.afk = true;
    this.endTurn(p.pid, true);
  }
  endTurn(pid, auto) { // R-7-03
    if (this.phase !== 'PLAYING' || this.currentPid !== pid) return;
    const p = this.players.get(pid);
    if (!auto) { p.timeouts = 0; }
    if (this.local.usingBank && !auto) p.timeBank = Math.max(0, p.timeBank - (this.now() - this.local.bankStart));
    this.clearTimer();
    p.energy = Math.min(p.energy, this.energyCap());
    for (const u of this.units) if (u.owner === pid) {
      if (u.rooted > 0) u.rooted--;
      if (u.slowed > 0) u.slowed--;
      if (u.cardId === 'nightblade') {
        if (!u.stealth && u.stealthCd > 0) u.stealthCd--;
        if (u.stealth && u.alive) {
          const adj = HEX.neighbors(u.pos).some(c => { const oc = this.occupantAt(key(...c)); return oc && (oc.type === 'neutral' || (!this.allied(pid, oc.o.owner) && !oc.o.stealth)); });
          u.stealthTurns--; if (u.stealthTurns <= 0 || adj) this.reveal(u);
        }
      }
      if (!u.alive) { if (!u.diedOwnTurn && u.respawnIn > 0) u.respawnIn--; u.diedOwnTurn = false; }
    }
    for (const [k, w] of [...this.walls]) if (w.owner === pid) { w.turnsLeft--; if (w.turnsLeft <= 0) this.walls.delete(k); }
    this.emit({ t: 'end_turn', pid });
    this.nextTurn();
  }
  neutralTurn() { // R-7-120 ถึง R-7-127
    this.currentPid = null; this.local = null; this.clearTimer();
    this.emit({ t: 'neutral_start' });
    const creeps = [];
    for (let side = 0; side < 6; side++) ['biter', 'bumpkin'].forEach(id => creeps.push(this.neutrals.find(n => n.campSide === side && n.cardId === id)));
    const slimes = HEX.slimeCells().map(c => this.neutrals.find(n => n.cardId === 'slime' && key(...n.home) === key(...c)));
    for (const n of creeps.concat(slimes)) { if (this.phase !== 'PLAYING') return; this.creepAct(n); }
    const boss = this.neutrals.find(n => n.cardId === 'core-guardian');
    if (boss.alive && this.phase === 'PLAYING') {
      const tg = this.sortTargets(this.livingUnits().filter(u => !u.stealth && !u.protected && dist(u.pos, boss.pos) === 1));
      for (const u of tg) { this.emit({ t: 'boss_fire', nid: boss.nid, uid: u.uid, cell: u.pos }); this.damage(u, CONFIG.BOSS_DMG, null); }
    }
    this.emit({ t: 'neutral_end' });
    if (this.phase !== 'PLAYING') return;
    if (this.round >= this.roundLimit()) return this.endByKills(); // R-7-127
    this.startRound();
  }
  sortTargets(list, from) {
    const oi = (u) => this.order.indexOf(u.owner);
    const ui = (u) => UNIT_ORDER.indexOf(u.kind === 'hero' ? 'hero' : u.cardId);
    return list.sort((a, b) => (from ? dist(a.pos, from) - dist(b.pos, from) : 0) || oi(a) - oi(b) || ui(a) - ui(b));
  }
  creepAct(n) {
    if (!n.alive) { // R-7-121
      if (n.cardId === 'slime' && !this.bossAlive) return;
      n.respawnIn--;
      if (n.respawnIn <= 0) { if (this.emptyServer(n.home)) { n.alive = true; n.hp = n.maxHp; n.pos = n.home.slice(); this.emit({ t: 'n_respawn', nid: n.nid, cell: n.pos }); } else n.respawnIn = 0; }
      return;
    }
    const cands = this.livingUnits().filter(u => !u.stealth && !u.protected && dist(u.pos, n.home) <= CONFIG.CREEP_LEASH); // R-7-122
    if (!cands.length) return;
    const tgt = this.sortTargets(cands, n.pos)[0];
    if (dist(n.pos, tgt.pos) > 1) { // R-7-123
      const opts = HEX.neighbors(n.pos).filter(c => this.emptyServer(c) && dist(c, n.home) <= CONFIG.CREEP_LEASH)
        .sort((a, b) => dist(a, tgt.pos) - dist(b, tgt.pos) || HEX.cmp(a, b));
      if (opts.length && dist(opts[0], tgt.pos) <= dist(n.pos, tgt.pos)) { this.emit({ t: 'n_move', nid: n.nid, from: n.pos, to: opts[0] }); n.pos = opts[0]; }
    }
    if (dist(n.pos, tgt.pos) !== 1) return;
    if (n.cardId === 'biter') { this.emit({ t: 'bite', nid: n.nid, uid: tgt.uid }); this.damage(tgt, 1, null); }
    else if (n.cardId === 'slime') { tgt.slowed = 1; this.emit({ t: 'slime', nid: n.nid, uid: tgt.uid }); }
    else if (n.cardId === 'bumpkin') { // R-7-124
      const d0 = dist(tgt.pos, [0, 0]);
      const opts = HEX.neighbors(tgt.pos).filter(c => this.emptyServer(c) && dist(c, [0, 0]) > d0)
        .sort((a, b) => dist(b, n.pos) - dist(a, n.pos) || HEX.cmp(a, b));
      if (opts.length) {
        this.emit({ t: 'push', nid: n.nid, uid: tgt.uid, from: tgt.pos, to: opts[0] });
        tgt.pos = opts[0]; this.afterRelocate(tgt);
      }
    }
  }
  afterRelocate(u) { // หลังย้ายตำแหน่งที่ไม่ใช่การเดิน: เก็บธง (ฮีโร่) / ปักธง
    if (u.kind === 'hero' && !this.flag.holder && this.flagOpen() && key(...u.pos) === key(...this.flag.pos)) this.pickupFlag(u);
    if (this.flag.holder === u.uid && this.plantOk(u.owner, u.pos)) this.win(u.owner, 'flag');
  }

  // ---------------- ดาเมจ ความตาย การเกิด ----------------
  damage(target, dmg, src) { // R-8-01 · src = {pid} หรือ null (ฝ่ายกลาง)
    if (this.phase !== 'PLAYING') return 0;
    if (target.nid) { // ฝ่ายกลาง
      const d = Math.min(dmg, target.hp); target.hp -= dmg;
      if (src && target.cardId === 'core-guardian') this.players.get(src.pid).bossDmg += d;
      this.emit({ t: 'dmg', nid: target.nid, amount: dmg, cell: target.pos });
      if (target.hp <= 0) this.killNeutral(target, src);
      return dmg;
    }
    if (target.protected) return 0;
    for (const pid of this.order) { // (2) โล่
      const gUid = this.shields.get(pid); if (!gUid) continue;
      const g = this.unitById(gUid);
      if (g && g.alive && g !== target && this.allied(pid, target.owner) && dist(g.pos, target.pos) === 1) {
        this.shields.delete(pid); this.emit({ t: 'shield_break', uid: target.uid, cell: target.pos }); return 0;
      }
    }
    if (target.cardId === 'titan' && this.flag.holder !== target.uid) dmg = Math.min(dmg, CONFIG.TITAN_MAX_TAKEN); // (3)
    if (target.armor > 0) { const a = Math.min(target.armor, dmg); target.armor -= a; dmg -= a; } // (4)
    target.hp -= dmg; // (5)
    this.emit({ t: 'dmg', uid: target.uid, amount: dmg, cell: target.pos }, target.stealth ? this.visFor(target.owner) : null);
    if (target.hp <= 0) this.killUnit(target, src);
    return dmg;
  }
  killUnit(u, src) { // R-7-110, R-7-111
    const cell = u.pos;
    if (this.flag.holder === u.uid) { this.flag.holder = null; this.flag.pos = cell.slice(); this.emit({ t: 'flag_drop', cell }); }
    if (this.shields.get(u.owner) === u.uid) this.shields.delete(u.owner);
    u.alive = false; u.pos = null; u.stealth = false; u.armor = 0; u.hp = 0; u.rooted = 0; u.slowed = 0;
    u.respawnIn = u.kind === 'hero' ? CONFIG.HERO_RESPAWN_WAIT : CONFIG.COMMON_RESPAWN_WAIT;
    u.diedOwnTurn = this.currentPid === u.owner;
    const owner = this.players.get(u.owner); owner.deaths++;
    this.emit({ t: 'death', uid: u.uid, cell });
    if (src && src.pid && !this.allied(src.pid, u.owner)) {
      const k = this.players.get(src.pid); k.kills++; k.spirit = Math.min(CONFIG.SPIRIT_CAP, k.spirit + CONFIG.KILL_SPIRIT);
      this.emit({ t: 'kill', pid: src.pid, victim: u.uid });
    }
  }
  killNeutral(n, src) {
    n.alive = false; const cell = n.pos; n.pos = n.home.slice();
    this.emit({ t: 'n_death', nid: n.nid, cell });
    if (n.cardId === 'core-guardian') {
      this.bossAlive = false; this.flag.openAfterTurnNo = this.turnNo; // R-8-08
      if (src) { const p = this.players.get(src.pid); p.spirit = Math.min(CONFIG.SPIRIT_CAP, p.spirit + CONFIG.BOSS_KILL_SPIRIT); }
      this.emit({ t: 'boss_dead', pid: src && src.pid });
    } else {
      n.respawnIn = n.cardId === 'slime' ? CONFIG.SLIME_RESPAWN : CONFIG.CREEP_RESPAWN;
      if (src) this.players.get(src.pid).energy += CONFIG.CREEP_KILL_ENERGY; // R-8-05
    }
  }
  respawn(u) { // R-7-112
    const base = this.base(u.owner);
    const tries = [base].concat(this.zone(u.owner).filter(c => key(...c) !== key(...base)))
      .concat(HEX.cells(this.R).sort((a, b) => dist(a, base) - dist(b, base) || HEX.cmp(a, b)));
    for (const c of tries) {
      const k = key(...c);
      if (!this.onBoard(c) || this.blockedCell(k)) continue;
      const oc = this.occupantAt(k);
      if (oc) { if (oc.type === 'unit' && oc.o.stealth && !this.allied(u.owner, oc.o.owner)) this.reveal(oc.o); continue; } // R-7-64
      u.alive = true; u.pos = c.slice(); u.hp = u.maxHp; u.protected = true; u.respawnIn = 0; u.rooted = 0; u.slowed = 0;
      this.emit({ t: 'respawn', uid: u.uid, cell: u.pos });
      return true;
    }
    return false;
  }
  reveal(u) { if (!u.stealth) return; u.stealth = false; u.stealthCd = CONFIG.STEALTH_COOLDOWN; this.emit({ t: 'reveal', uid: u.uid, cell: u.pos }); }
  heal(u, amt, src) { const before = u.hp; u.hp = Math.min(u.maxHp, u.hp + amt); if (u.hp > before) this.emit({ t: 'heal', uid: u.uid, src: src || null, amount: u.hp - before, cell: u.pos }, u.stealth ? this.visFor(u.owner) : null); }
  pickupFlag(u) { this.flag.holder = u.uid; u.armor = CONFIG.CARRIER_ARMOR; this.emit({ t: 'flag_pick', uid: u.uid, cell: u.pos }); } // R-7-101
  win(pid, reason) {
    if (this.phase !== 'PLAYING') return;
    const p = this.players.get(pid);
    this.finish({ winners: this.team ? this.activePlayers().filter(x => x.team === p.team).map(x => x.pid) : [pid], team: this.team ? p.team : null, reason });
  }
  endByKills() { // R-9-02, R-7-145
    const ps = this.activePlayers();
    if (this.team) {
      const sum = (t) => ps.filter(p => p.team === t).reduce((s, p) => s + p.kills, 0);
      const a = sum('A'), b = sum('B');
      if (a === b) return this.finish({ winners: [], team: null, reason: 'draw' });
      const t = a > b ? 'A' : 'B'; return this.finish({ winners: ps.filter(p => p.team === t).map(p => p.pid), team: t, reason: 'kills' });
    }
    const best = Math.max(...ps.map(p => p.kills)); const tops = ps.filter(p => p.kills === best);
    if (tops.length !== 1) return this.finish({ winners: [], team: null, reason: 'draw' });
    this.finish({ winners: [tops[0].pid], team: null, reason: 'kills' });
  }
  finish(res) {
    this.clearTimer(); this.phase = 'GAME_OVER'; this.currentPid = null; this.local = null;
    this.result = Object.assign(res, { round: this.round });
    for (const p of this.players.values()) p.rematch = false;
    this.emit({ t: 'game_over', reason: res.reason });
    this.telemetrySummary();
  }
  telemetrySummary() { // หัวข้อ 15
    try {
      const winnerSeat = this.result.winners.length ? this.order.indexOf(this.result.winners[0]) : null;
      console.log('[telemetry] game_end', JSON.stringify({ n: this.n, mode: this.settings.mode, reason: this.result.reason, rounds: this.round,
        winnerSeatOrder: winnerSeat, heroes: this.activePlayers().map(p => p.heroId), kills: this.activePlayers().map(p => p.kills) }));
    } catch (e) { /* ignore */ }
  }

  // ---------------- action ของผู้เล่น ----------------
  requireTurn(pid, turnNo) {
    if (this.phase !== 'PLAYING') throw new GameError('BAD_PHASE');
    if (this.currentPid !== pid) throw new GameError('NOT_YOUR_TURN', 'ยังไม่ถึงตาของคุณ');
    if (turnNo != null && turnNo !== this.turnNo) throw new GameError('STALE_TURN');
    const p = this.players.get(pid); p.afk = false; p.timeouts = 0;
  }
  myUnit(pid, uid) { const u = this.unitById(uid); if (!u || u.owner !== pid || !u.alive || !u.pos) throw new GameError('BAD_UNIT'); return u; }
  needEnergy(pid, n) { if (this.players.get(pid).energy < n) throw new GameError('NO_ENERGY', 'Energy ไม่พอ'); }
  needAction(u) { if (this.local.actionUsed[u.uid]) throw new GameError('ACTION_USED', 'ตัวนี้ใช้การกระทำไปแล้วเทิร์นนี้'); }
  spend(pid, n) { this.players.get(pid).energy -= n; }

  act(pid, a) {
    if (!a || typeof a.type !== 'string') throw new GameError('BAD_REQUEST');
    if (a.type === 'end_turn') { this.requireTurn(pid, a.turnNo); this.endTurn(pid, false); this.changed(); return; }
    this.requireTurn(pid, a.turnNo);
    const first = this.local.firstCmd; this.local.firstCmd = false;
    try {
      switch (a.type) {
        case 'move': this.doMove(pid, a); break;
        case 'melee': this.doMelee(pid, a); break;
        case 'shoot': this.doShoot(pid, a); break;
        case 'cast': this.doCast(pid, a); break;
        case 'heal': this.doHeal(pid, a); break;
        case 'shield': this.doShield(pid, a); break;
        case 'stealth': this.doStealth(pid, a); break;
        case 'trap': this.doTrap(pid, a); break;
        case 'power': this.doPower(pid, a); break;
        case 'hunter_shot': this.doHunterShot(pid, a); break;
        case 'respawn_hero': if (!first) throw new GameError('RESPAWN_TOO_LATE', 'เกิดทันทีได้เฉพาะคำสั่งแรกของเทิร์น'); this.doRespawnHero(pid); break;
        default: throw new GameError('BAD_REQUEST');
      }
    } catch (e) { if (e instanceof GameError && first && a.type !== 'respawn_hero') this.local.firstCmd = true; throw e; }
    this.changed();
  }
  cell(c) { if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isInteger)) throw new GameError('BAD_REQUEST'); return c; }

  doMove(pid, a) { // R-7-12, R-7-15
    const u = this.myUnit(pid, a.uid); const to = this.cell(a.to);
    if (u.rooted > 0) throw new GameError('ROOTED', 'ตัวนี้ถูกตรึง');
    if (!this.emptyFor(pid, to)) throw new GameError('BAD_TARGET', 'ช่องนี้หยุดไม่ได้');
    const path = HEX.path(u.pos, to, (c) => this.passableFor(pid, c));
    if (!path || !path.length) throw new GameError('NO_PATH', 'ไปไม่ถึง');
    const left = this.maxSteps(u) - (this.local.moveUsed[u.uid] || 0);
    if (path.length > left) throw new GameError('TOO_FAR', 'ไกลเกินระยะเดิน');
    const free = (u.cardId === 'windrunner' && !this.local.wrFreeUsed) ? CONFIG.WINDRUNNER_FREE_STEPS : 0;
    this.needEnergy(pid, Math.max(0, path.length - free) * CONFIG.MOVE_COST);
    const hiddenMove = u.stealth; const walked = [u.pos];
    const fk = key(...this.flag.pos);
    let carrying = this.flag.holder === u.uid; let pickAt = -1;
    let stop = path.length, lastEmpty = 0, trapped = null, bumped = null;
    for (let i = 0; i < path.length; i++) {
      const k = key(...path[i]);
      const nb = this.hiddenEnemyNB(pid, k);
      if (nb) { bumped = nb; stop = lastEmpty; break; } // R-7-15 ข้อ 1
      if (this.occupantAt(k)) continue; // ผ่านเพื่อน
      lastEmpty = i + 1;
      const enemyTraps = this.traps.filter(t => t.cell === k && !this.allied(t.owner, pid));
      if (enemyTraps.length) { trapped = enemyTraps; stop = i + 1; break; } // ข้อ 3
      if (u.kind === 'hero' && !carrying && !this.flag.holder && this.flagOpen() && k === fk) { carrying = true; pickAt = i; } // ข้อ 4
      if (carrying && this.plantOk(pid, path[i])) { stop = i + 1; break; } // ข้อ 5
    }
    const charged = Math.max(0, stop - (free && stop > 0 ? 1 : 0));
    if (free && stop > 0) this.local.wrFreeUsed = true;
    for (let i = 0; i < stop; i++) walked.push(path[i]);
    if (stop > 0) u.pos = path[stop - 1].slice();
    this.local.moveUsed[u.uid] = (this.local.moveUsed[u.uid] || 0) + stop;
    this.spend(pid, charged * CONFIG.MOVE_COST);
    this.emit({ t: 'move', uid: u.uid, path: walked }, hiddenMove ? this.visFor(pid) : null);
    if (bumped) { this.reveal(bumped); this.emit({ t: 'notice', text: 'พบ Nightblade ซ่อนอยู่', cell: bumped.pos }); }
    if (pickAt >= 0 && pickAt < stop) this.pickupFlag(u);
    if (trapped) { // R-7-71
      const ordered = trapped.slice().sort((x, y) => this.order.indexOf(x.owner) - this.order.indexOf(y.owner));
      this.traps = this.traps.filter(t => !ordered.includes(t));
      if (u.stealth) this.reveal(u); // กับดักเปิดตำแหน่ง จึงเผยตัวด้วย
      this.emit({ t: 'trap', cell: u.pos, uid: u.uid });
      u.rooted = 2;
      for (const t of ordered) { if (!u.alive) break; this.damage(u, CONFIG.TRAP_DMG, { pid: t.owner }); }
    }
    if (!u.alive) return;
    if (this.flag.holder === u.uid && this.plantOk(pid, u.pos)) this.win(pid, 'flag');
  }
  targetFrom(pid, a) {
    if (a.target && a.target.nid) { const n = this.neutralById(a.target.nid); if (!n || !n.alive) throw new GameError('BAD_TARGET'); return n; }
    const uid = a.target && a.target.uid || a.target;
    const u = this.unitById(uid); if (!u || !u.alive || !u.pos || !this.canSee(pid, u)) throw new GameError('BAD_TARGET', 'ไม่มีเป้านี้'); return u;
  }
  isEnemy(pid, t) { return t.nid ? true : !this.allied(pid, t.owner); }
  doMelee(pid, a) { // R-7-20
    const u = this.myUnit(pid, a.uid);
    if (!(u.kind === 'hero' || u.cardId === 'guardian' || u.cardId === 'nightblade')) throw new GameError('BAD_UNIT', 'ตัวนี้ตีประชิดไม่ได้');
    this.needAction(u);
    const t = this.targetFrom(pid, a);
    if (!this.isEnemy(pid, t) || dist(t.pos, u.pos) !== 1) throw new GameError('BAD_TARGET', 'ต้องเป็นศัตรูที่ยืนติดกัน');
    if (t.protected) throw new GameError('TARGET_PROTECTED', 'เป้าเพิ่งเกิด ตียังไม่ได้');
    let dmg = 1, cost = CONFIG.MELEE_COST;
    if (u.kind === 'hero') { dmg = a.dmg == null ? 1 : a.dmg; if (!Number.isInteger(dmg) || dmg < 1 || dmg > CONFIG.HERO_MAX_DMG) throw new GameError('BAD_DAMAGE', 'ดาเมจ 1–3'); cost = dmg; }
    this.needEnergy(pid, cost);
    if (u.cardId === 'nightblade' && u.stealth) dmg = CONFIG.STEALTH_DMG;
    this.spend(pid, cost); this.local.actionUsed[u.uid] = true;
    this.emit({ t: 'melee', uid: u.uid, cell: t.pos });
    const wasStealth = u.stealth;
    this.damage(t, dmg, { pid });
    if (wasStealth) this.reveal(u);
  }
  rayTarget(pid, from, dir, minR, maxR) { // R-7-21
    if (!Number.isInteger(dir) || dir < 0 || dir > 5) throw new GameError('BAD_REQUEST');
    const cells = HEX.ray(from, dir, maxR);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], k = key(...c), r = i + 1;
      if (!this.onBoard(c) || this.blockedCell(k)) return null;
      const oc = this.occupantAt(k); if (!oc) continue;
      if (oc.type === 'unit' && !this.canSee(pid, oc.o)) continue; // ทะลุ Nightblade ล่องหน
      if (r < minR) continue;
      if (oc.type === 'unit' && this.allied(pid, oc.o.owner)) throw new GameError('BLOCKED_BY_ALLY', 'มีพวกเดียวกันบังทาง');
      if (oc.o.protected) throw new GameError('TARGET_PROTECTED', 'เป้าเพิ่งเกิด ตียังไม่ได้');
      return oc.o;
    }
    return null;
  }
  doShoot(pid, a) {
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'ranger') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    const t = this.rayTarget(pid, u.pos, a.dir, CONFIG.RANGER_MIN_RANGE, CONFIG.RANGER_MAX_RANGE);
    if (!t) throw new GameError('NO_TARGET', 'ทิศนี้ไม่มีเป้า');
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true;
    this.emit({ t: 'shoot', uid: u.uid, from: u.pos, cell: t.pos });
    this.damage(t, 1, { pid });
  }
  doCast(pid, a) { // R-7-22
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'mage') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    if (!Array.isArray(a.cells)) throw new GameError('BAD_REQUEST');
    const cs = a.cells.map(c => this.cell(c));
    if (!HEX.isTriangle(cs) || !cs.every(c => this.onBoard(c) && dist(c, u.pos) >= CONFIG.MAGE_MIN_RANGE && dist(c, u.pos) <= CONFIG.MAGE_MAX_RANGE))
      throw new GameError('BAD_AREA', 'พื้นที่ร่ายไม่ถูกต้อง');
    const tg = cs.slice().sort(HEX.cmp).map(c => this.visibleOccupant(pid, key(...c))).filter(oc => oc && (oc.type === 'neutral' || !this.allied(pid, oc.o.owner)) && !oc.o.protected).map(oc => oc.o);
    if (!tg.length) throw new GameError('NO_TARGET', 'ไม่มีศัตรูในพื้นที่');
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true;
    this.emit({ t: 'cast', uid: u.uid, cells: cs });
    for (const t of tg) { if ((t.nid && t.alive) || (!t.nid && t.alive)) this.damage(t, 1, { pid }); } // R-8-03
  }
  doHeal(pid, a) { // R-7-23
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'priest') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    const t = this.unitById(a.target && a.target.uid || a.target);
    if (!t || !t.alive || !t.pos || !this.allied(pid, t.owner) || dist(t.pos, u.pos) > CONFIG.HEAL_RANGE) throw new GameError('BAD_TARGET', 'ฮีลได้เฉพาะพวกเดียวกันในระยะ 3');
    if (t.hp >= t.maxHp) throw new GameError('FULL_HP', 'เลือดเต็มแล้ว');
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true; this.heal(t, CONFIG.HEAL_AMOUNT, u.uid);
  }
  doShield(pid, a) {
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'guardian') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    const g = this.shields.get(pid); if (g && this.unitById(g).alive) throw new GameError('SHIELD_ACTIVE', 'มีโล่อยู่แล้ว');
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true; this.shields.set(pid, u.uid);
    this.emit({ t: 'shield', uid: u.uid, cell: u.pos });
  }
  doStealth(pid, a) { // R-7-60
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'nightblade') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    if (u.stealth) throw new GameError('ALREADY_STEALTHED', 'ล่องหนอยู่แล้ว');
    if (u.stealthCd > 0) throw new GameError('ON_COOLDOWN', 'ยังติดคูลดาวน์อีก ' + u.stealthCd + ' เทิร์น');
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true;
    u.stealth = true; u.stealthTurns = 2; // R-7-62 นับจบเทิร์นของเจ้าของ 2 ครั้ง
    this.emit({ t: 'stealth', uid: u.uid, pid, cell: u.pos }, this.visFor(pid));
    this.emit({ t: 'notice', text: this.players.get(pid).name + ' ใช้ล่องหน' });
  }
  doTrap(pid, a) { // R-7-70
    const u = this.myUnit(pid, a.uid); if (u.cardId !== 'trapper') throw new GameError('BAD_UNIT');
    this.needAction(u); this.needEnergy(pid, u.cost);
    const c = this.cell(a.cell), k = key(...c);
    if (dist(c, u.pos) !== 1 || !this.onBoard(c) || this.blockedCell(k) || this.visibleOccupant(pid, k)) throw new GameError('BAD_TARGET', 'วางได้เฉพาะช่องว่างที่ติดกัน');
    if (this.traps.some(t => t.cell === k && this.allied(pid, t.owner))) throw new GameError('BAD_TARGET', 'ช่องนี้มีกับดักของฝ่ายคุณแล้ว');
    if (this.traps.filter(t => t.owner === pid).length >= CONFIG.TRAP_MAX) throw new GameError('TRAP_LIMIT', 'วางได้สูงสุด 2 อัน');
    const nb = this.hiddenEnemyNB(pid, k);
    if (nb) { this.reveal(nb); this.emit({ t: 'notice', text: 'พบ Nightblade ซ่อนอยู่', cell: nb.pos }); return; } // R-7-64 ไม่เสียอะไร
    this.spend(pid, u.cost); this.local.actionUsed[u.uid] = true;
    this.traps.push({ cell: k, owner: pid });
    this.emit({ t: 'trap_set', uid: u.uid, cell: c, pid }, this.visFor(pid));
    this.emit({ t: 'notice', text: this.players.get(pid).name + ' วางกับดัก' });
  }
  hero(pid) { return this.units.find(u => u.owner === pid && u.kind === 'hero'); }
  doPower(pid, a) { // R-7-80 ถึง R-7-86
    const h = this.hero(pid);
    if (!h.alive) throw new GameError('HERO_DEAD', 'ฮีโร่ตายอยู่');
    if (this.local.powerUsed) throw new GameError('POWER_USED', 'ใช้พลังไปแล้วเทิร์นนี้');
    if (!h.cost) throw new GameError('BAD_REQUEST', 'ฮีโร่นี้มีแต่พลังแฝง');
    const p = this.players.get(pid);
    if (p.spirit < h.cost) throw new GameError('NO_SPIRIT', 'Spirit ไม่พอ');
    const pay = () => { p.spirit -= h.cost; this.local.powerUsed = true; };
    const id = h.cardId;
    if (id === 'blinker') {
      if (this.flag.holder === h.uid) throw new GameError('CARRIER_FORBIDDEN', 'แบกธงอยู่ วาร์ปไม่ได้');
      const to = this.cell(a.to);
      if (!this.emptyFor(pid, to) || dist(to, h.pos) > CONFIG.BLINK_RANGE || dist(to, this.flagPos()) < CONFIG.BLINK_FLAG_MIN) throw new GameError('BAD_TARGET', 'วาร์ปไปช่องนี้ไม่ได้');
      const nb = this.hiddenEnemyNB(pid, key(...to)); if (nb) { this.reveal(nb); this.emit({ t: 'notice', text: 'พบ Nightblade ซ่อนอยู่', cell: nb.pos }); return; }
      pay(); this.emit({ t: 'blink', uid: h.uid, from: h.pos, to }, h.stealth ? this.visFor(pid) : null); h.pos = to.slice(); this.afterRelocate(h);
    } else if (id === 'switcher') {
      if (this.flag.holder === h.uid) throw new GameError('CARRIER_FORBIDDEN', 'แบกธงอยู่');
      const t = this.unitById(a.target && a.target.uid || a.target);
      if (!t || !t.alive || !t.pos || t === h || !this.canSee(pid, t) || dist(t.pos, h.pos) > CONFIG.SWAP_RANGE) throw new GameError('BAD_TARGET', 'สลับกับตัวนี้ไม่ได้');
      if (this.flag.holder === t.uid) throw new GameError('CARRIER_FORBIDDEN', 'สลับกับคนแบกธงไม่ได้');
      pay(); const a1 = h.pos, b1 = t.pos; h.pos = b1.slice(); t.pos = a1.slice();
      this.emit({ t: 'swap', uid: h.uid, other: t.uid, a: a1, b: b1 });
      this.afterRelocate(h); this.afterRelocate(t);
    } else if (id === 'architect') {
      if (!Array.isArray(a.cells) || a.cells.length !== CONFIG.WALL_LENGTH) throw new GameError('BAD_AREA');
      const cs = a.cells.map(c => this.cell(c));
      const line = HEX.wallLines(cs[0]).some(l => l.every((c, i) => key(...c) === key(...cs[i]))) ||
        HEX.wallLines(cs[2]).some(l => l.every((c, i) => key(...c) === key(...cs[2 - i])));
      const bases = this.allBases(), zones = this.allZonesSet(), fk = key(...this.flagPos());
      const ok = (c) => this.onBoard(c) && dist(c, h.pos) <= CONFIG.WALL_RANGE && this.emptyFor(pid, c) && key(...c) !== fk &&
        !bases.some(b => dist(b, c) <= 1) && !zones.has(key(...c));
      if (!line || !cs.every(ok)) throw new GameError('BAD_AREA', 'สร้างกำแพงตรงนี้ไม่ได้');
      const placed = [];
      for (const c of cs) { const nb = this.hiddenEnemyNB(pid, key(...c)); if (nb) { this.reveal(nb); this.emit({ t: 'notice', text: 'พบ Nightblade ซ่อนอยู่', cell: nb.pos }); } else placed.push(c); }
      if (!placed.length) return;
      pay(); const wid = 'w' + this.fxSeq;
      for (const c of placed) this.walls.set(key(...c), { owner: pid, turnsLeft: CONFIG.WALL_TURNS + 1, wid }); // +1: นับลดตอนจบเทิร์นที่สร้างด้วย
      this.emit({ t: 'wall', uid: h.uid, cells: placed });
    } else if (id === 'hunter') {
      pay();
      for (const u of this.livingUnits()) if (u.stealth && !this.allied(pid, u.owner) && dist(u.pos, h.pos) <= CONFIG.HUNTER_REVEAL_RANGE) this.reveal(u);
      this.local.hunterShot = true; this.emit({ t: 'hunt', uid: h.uid, cell: h.pos });
    } else if (id === 'hexbinder') {
      const t = this.unitById(a.target && a.target.uid || a.target);
      if (!t || !t.alive || !t.pos || !this.canSee(pid, t) || this.allied(pid, t.owner) || dist(t.pos, h.pos) > CONFIG.BIND_RANGE) throw new GameError('BAD_TARGET', 'ตรึงตัวนี้ไม่ได้');
      pay(); t.rooted = Math.max(t.rooted, 1); this.emit({ t: 'bind', uid: t.uid, src: h.uid, cell: t.pos });
    } else if (id === 'soulkeeper') {
      const d = this.unitById(a.unitId); const to = this.cell(a.to);
      if (!d || d.owner !== pid || d.alive || d.kind !== 'class') throw new GameError('BAD_TARGET', 'เลือกหน่วยทั่วไปที่ตายแล้ว');
      if (dist(to, h.pos) !== 1 || !this.emptyFor(pid, to)) throw new GameError('BAD_TARGET', 'ต้องเป็นช่องว่างติดตัว');
      const nb = this.hiddenEnemyNB(pid, key(...to)); if (nb) { this.reveal(nb); this.emit({ t: 'notice', text: 'พบ Nightblade ซ่อนอยู่', cell: nb.pos }); return; }
      pay(); Object.assign(d, { alive: true, pos: to.slice(), hp: d.maxHp, respawnIn: 0, protected: false, rooted: 0, slowed: 0, diedOwnTurn: false });
      this.local.moveUsed[d.uid] = 0; this.local.actionUsed[d.uid] = false;
      this.emit({ t: 'revive', uid: d.uid, src: h.uid, cell: to });
    } else if (id === 'commander') {
      pay(); p.energy += CONFIG.COMMANDER_ENERGY; this.emit({ t: 'rally', uid: h.uid, cell: h.pos });
    } else throw new GameError('BAD_REQUEST');
  }
  doHunterShot(pid, a) {
    if (!this.local.hunterShot) throw new GameError('BAD_PHASE', 'ยังไม่ได้ใช้พลัง Hunter');
    const h = this.hero(pid); if (!h.alive) throw new GameError('HERO_DEAD');
    const t = this.rayTarget(pid, h.pos, a.dir, CONFIG.HUNTER_SHOT_MIN, CONFIG.HUNTER_SHOT_MAX);
    if (!t) throw new GameError('NO_TARGET', 'ทิศนี้ไม่มีเป้า');
    this.local.hunterShot = false;
    this.emit({ t: 'shoot', uid: h.uid, from: h.pos, cell: t.pos });
    this.damage(t, CONFIG.HUNTER_SHOT_DMG, { pid });
  }
  doRespawnHero(pid) { // R-7-114
    const h = this.hero(pid); const p = this.players.get(pid);
    if (h.alive || h.respawnIn <= 0) throw new GameError('BAD_REQUEST', 'ฮีโร่ไม่ได้รอเกิด');
    const cost = h.respawnIn * CONFIG.RESPAWN_SPIRIT_PER_TURN;
    if (p.spirit < cost) throw new GameError('NO_SPIRIT', 'Spirit ไม่พอ');
    p.spirit -= cost; this.respawn(h);
  }

  // ---------------- ออกจากเกม / เล่นอีก ----------------
  leave(pid) { // R-12-11, R-12-12
    const p = this.players.get(pid); if (!p) return;
    if (this.phase === 'LOBBY') { this.players.delete(pid); if (this.hostPid === pid) { this.hostPid = null; this.transferHostAny(); } this.changed(); return; }
    if (this.phase === 'GAME_OVER') { this.players.delete(pid); if (this.hostPid === pid) { this.hostPid = null; this.transferHostAny(); } this.changed(); return; }
    p.left = true; p.connected = false;
    if (this.hostPid === pid) this.transferHost();
    if (this.phase === 'PLAYING') {
      for (const u of this.units) if (u.owner === pid && u.alive) {
        if (this.flag.holder === u.uid) { this.flag.holder = null; this.flag.pos = u.pos.slice(); this.emit({ t: 'flag_drop', cell: u.pos }); }
        u.alive = false; u.pos = null; u.stealth = false;
      }
      this.traps = this.traps.filter(t => t.owner !== pid); this.shields.delete(pid);
      this.emit({ t: 'notice', text: p.name + ' ออกจากเกม' });
      if (this.checkLastStanding()) return this.changed();
      if (this.currentPid === pid) { this.clearTimer(); this.nextTurn(); }
    } else {
      const remain = this.activePlayers();
      const teamsLeft = new Set(remain.map(x => x.team));
      if (remain.length < 2 || (this.team && teamsLeft.size < 2)) { this.clearTimer(); this.backToLobbyInternal(); return this.changed(); }
      if (this.phase === 'HERO_PICK' && this.pickOrder[this.pickIdx] === pid) { p.heroId = null; this.nextHeroPick(); }
      if (this.phase === 'CLASS_PICK' && remain.every(x => x.classConfirmed)) this.endClassPick();
      if (this.phase === 'PLACING' && remain.every(x => x.placeConfirmed)) this.endPlacing();
      this.units = (this.units || []).filter(u => u.owner !== pid);
    }
    this.changed();
  }
  transferHostAny() { const c = [...this.players.values()].sort((a, b) => a.joinSeq - b.joinSeq)[0]; this.hostPid = c ? c.pid : null; }
  checkLastStanding() { // R-9-03, R-7-146
    const remain = this.activePlayers();
    if (remain.length === 0) { this.finish({ winners: [], team: null, reason: 'abandoned' }); return true; }
    if (this.team) { const ts = new Set(remain.map(p => p.team)); if (ts.size === 1) { this.finish({ winners: remain.map(p => p.pid), team: remain[0].team, reason: 'others_left' }); return true; } }
    else if (remain.length === 1) { this.finish({ winners: [remain[0].pid], team: null, reason: 'others_left' }); return true; }
    return false;
  }
  backToLobbyInternal() {
    this.phase = 'LOBBY'; this.clearTimer();
    for (const [id, p] of this.players) if (p.left) this.players.delete(id);
    if (!this.players.has(this.hostPid)) this.transferHostAny();
  }
  backToLobby(pid) { this.requireHost(pid); if (this.phase !== 'GAME_OVER') throw new GameError('BAD_PHASE'); this.backToLobbyInternal(); this.changed(); }
  rematch(pid, want) {
    if (this.phase !== 'GAME_OVER') throw new GameError('BAD_PHASE');
    const p = this.players.get(pid); p.rematch = !!want;
    const here = [...this.players.values()].filter(x => !x.left && x.connected);
    if (here.length >= this.minPlayers && here.every(x => x.rematch) && (this.settings.mode !== 'team' || CONFIG.TEAM_PLAYER_COUNTS.includes(here.length))) {
      for (const [id, x] of this.players) if (x.left || !x.connected) this.players.delete(id);
      this.setupMatch(); return;
    }
    this.changed();
  }

  // ---------------- state ต่อผู้เล่น (R-4-01) ----------------
  getState(pid) {
    const me = this.players.get(pid);
    const st = {
      code: this.code, phase: this.phase, you: pid, hostPid: this.hostPid,
      meta: { name: this.meta.name, private: this.meta.private, password: me ? this.meta.password : undefined },
      settings: this.settings, deadline: this.deadline, config: { TURN_TIME: CONFIG.TURN_TIME, SD_WARN_ROUNDS: CONFIG.SD_WARN_ROUNDS },
      players: [...this.players.values()].sort((a, b) => a.joinSeq - b.joinSeq).map(p => {
        const o = { pid: p.pid, name: p.name, color: p.color, connected: p.connected, afk: p.afk, left: p.left, team: p.team || null, side: p.side,
          heroId: p.heroId || null, energy: p.energy, spirit: p.spirit, kills: p.kills, deaths: p.deaths, bossDmg: p.bossDmg,
          timeBank: p.timeBank, roll: p.roll || null, classConfirmed: !!p.classConfirmed, placeConfirmed: !!p.placeConfirmed, rematch: !!p.rematch };
        const showClasses = p.pid === pid || !['CLASS_PICK'].includes(this.phase); // R-5-23
        o.classIds = showClasses ? (p.classIds || []) : [];
        return o;
      }),
    };
    if (this.phase === 'LOBBY') return st;
    Object.assign(st, { n: this.n, R: this.R, team: this.team, order: this.order, teamRolls: this.teamRolls || null });
    if (this.phase === 'HERO_PICK') st.pick = { pid: this.pickOrder[this.pickIdx], order: this.pickOrder };
    if (['ORDER', 'HERO_PICK', 'CLASS_PICK'].includes(this.phase)) return st;
    const placing = this.phase === 'PLACING';
    st.units = this.units.filter(u => {
      if (placing) return u.owner === pid; // R-5-24
      if (u.alive && u.stealth && !this.allied(pid, u.owner)) return false; // R-7-60
      return true;
    }).map(u => ({ uid: u.uid, owner: u.owner, cardId: u.cardId, kind: u.kind, hp: u.hp, maxHp: u.maxHp, move: u.move, cost: u.cost,
      pos: u.pos, alive: u.alive, respawnIn: u.respawnIn, protected: u.protected, rooted: u.rooted, slowed: u.slowed, armor: u.armor,
      stealth: u.stealth, stealthCd: u.stealthCd, paladinIn: u.paladinIn }));
    if (placing) { st.zone = this.zone(pid); return st; }
    st.neutrals = this.neutrals.map(n => ({ nid: n.nid, cardId: n.cardId, hp: n.hp, maxHp: n.maxHp, pos: n.alive ? n.pos : null, home: n.home, alive: n.alive, respawnIn: n.respawnIn }));
    st.traps = this.traps.filter(t => this.allied(pid, t.owner)).map(t => ({ cell: parse(t.cell), owner: t.owner })); // R-7-73
    st.walls = [...this.walls].map(([k, w]) => ({ cell: parse(k), owner: w.owner }));
    st.closed = [...this.closed].map(parse);
    st.shrink = this.shrinkList;
    st.flag = { pos: this.flagPos(), holder: this.flag.holder, open: this.flagOpen(), bossAlive: this.bossAlive };
    st.shields = [...this.shields].map(([p, g]) => ({ pid: p, uid: g }));
    st.round = this.round; st.sdPhase = this.phaseSD(); st.sd = CONFIG.SD[this.n]; st.energyCap = this.energyCap();
    st.moveBonus = this.moveBonus(); st.plantRadius = this.phaseSD() >= 3 ? Math.floor(this.R * CONFIG.SD_PLANT_FRACTION) : 0;
    st.turn = this.phase === 'PLAYING' ? { pid: this.currentPid, turnNo: this.turnNo, usingBank: this.local ? this.local.usingBank : false,
      local: this.local ? { moveUsed: this.local.moveUsed, actionUsed: this.local.actionUsed, powerUsed: this.local.powerUsed,
        wrFreeUsed: this.local.wrFreeUsed, hunterShot: this.currentPid === pid && this.local.hunterShot, firstCmd: this.local.firstCmd } : null } : null;
    st.lastDice = this.lastDice || null;
    st.fx = this.fx.filter(e => !e.vis || e.vis.includes(pid)).slice(-60).map(e => { const o = Object.assign({}, e); delete o.vis; return o; }); // R-4-02
    st.result = this.result;
    return st;
  }
}

module.exports = { Room, GameError, CONFIG, CLASS_IDS, HERO_IDS, ALL_IDS };
