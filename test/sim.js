// test/sim.js — จำลองกติกา (spec หัวข้อ 14) · node test/sim.js
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { Room, GameError, CONFIG } = require('../game');
const cardsLib = require('../server/cards');
const { parseCSV } = require('../server/parse-csv');
const HEX = require('../shared/hex');
const { key } = HEX;

const CARDS = cardsLib.load(path.join(__dirname, '..', 'cards'), () => {});
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + '\n     ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n     ')); } }
const throwsCode = (fn, code) => { try { fn(); } catch (e) { assert.ok(e instanceof GameError, 'not GameError: ' + e); assert.strictEqual(e.code, code); return; } assert.fail('expected ' + code); };

function newRoom(opts = {}) {
  const q = []; let ctr = 0; const room = new Room('1234', Object.assign({ cards: CARDS.byId, timers: false, randInt: (n) => (q.length ? q.shift() % n : (ctr++ * 7 + 3) % n) }, opts));
  room.q = q; return room;
}
// เตรียมเกมถึง PLAYING
function setup(n, o = {}) {
  const room = newRoom(o.room);
  const ps = []; for (let i = 0; i < n; i++) ps.push(room.addPlayer('P' + i));
  if (o.mode) room.updateSettings(ps[0].pid, { mode: o.mode });
  room.startGame(ps[0].pid);
  room.endPhaseNow(); // ORDER → HERO_PICK
  const heroes = o.heroes || ['titan', 'paladin', 'windrunner', 'commander', 'hunter', 'blinker'];
  for (let i = 0; i < n; i++) { const pid = room.pick.pid || room.pickOrder[room.pickIdx]; room.pickHero(pid, heroes[room.pickOrder.indexOf(pid)]); }
  for (const p of room.activePlayers()) room.pickClasses(p.pid, (o.classes || ['mage', 'ranger', 'guardian', 'priest']), true);
  for (const p of room.activePlayers()) room.place(p.pid, room.suggestPlacement(p.pid), true);
  return { room, pids: room.order.slice() };
}
Room.prototype.__defineGetter__('pick', function () { return { pid: this.pickOrder ? this.pickOrder[this.pickIdx] : null }; });
// บังคับให้เป็นตาของ pid (ไม่ทอย)
function turnOf(room, pid, energy = 8) {
  room.clearTimer(); room.turnNo++; room.currentPid = pid; room.turnIdx = room.order.indexOf(pid);
  room.local = { moveUsed: {}, actionUsed: {}, powerUsed: false, wrFreeUsed: false, hunterShot: false, firstCmd: true, usingBank: false, bankStart: 0 };
  room.players.get(pid).energy = energy;
}
function clearNeutrals(room, keep = []) { for (const n of room.neutrals) if (!keep.includes(n.cardId)) { n.alive = false; n.respawnIn = 999; } }
function unit(room, pid, cardId) { return room.units.find(u => u.owner === pid && (cardId === 'hero' ? u.kind === 'hero' : u.cardId === cardId)); }
function park(room) { // ย้ายทุกหน่วยไปช่องขอบที่ไม่รบกวน
  const z = room.allZonesSet(); room.allBases().forEach(b => z.add(key(...b)));
  const far = HEX.cells(room.R).filter(c => HEX.dist(c, [0, 0]) === room.R && !z.has(key(...c)));
  let i = 0; for (const u of room.units) if (u.alive) u.pos = far[i++ * 3 % far.length];
}
function put(u, c) { u.pos = c.slice(); u.alive = true; }
function addUnit(room, pid, cardId, kind) { return room.makeUnit(pid, cardId, kind || (CARDS.byId[cardId].kind === 'hero' ? 'hero' : 'class')); }

console.log('การ์ด');
test('T-01 data.csv ครบ 20 · catalog ไม่มี image', () => {
  assert.strictEqual(CARDS.cards.length, 20); assert.ok(CARDS.ok);
  assert.ok(cardsLib.publicCatalog(CARDS).cards.every(c => !('image' in c)));
});
test('T-02 แถวผิดถูกข้าม + ภาษาไทยมีจุลภาค', () => {
  const logs = [];
  const csv = 'id,name,kind,hp,move,cost,ability,tip\nmage,Mage,class,1,1,2,"ร่าย, ไกล",x\nmage,Mage2,class,1,1,2,a,\nranger,R,class,x,1,2,a,\nguardian,G,hero,3,2,1,a,\n';
  const r = cardsLib.validate(parseCSV(csv), (m) => logs.push(m));
  assert.strictEqual(r.cards.length, 1); assert.strictEqual(r.byId.mage.ability, 'ร่าย, ไกล');
  assert.strictEqual(logs.length, 3); assert.ok(logs[0].includes('แถว 3'));
});
test('parseCSV: BOM, "" ใน field, ขึ้นบรรทัดใน field, CRLF, แถวว่าง', () => {
  const rows = parseCSV('﻿a,b\r\n"x ""y""","1\n2"\r\n\r\n');
  assert.deepStrictEqual(rows, [['a', 'b'], ['x "y"', '1\n2']]);
});
test('T-67 ขาดคอลัมน์ cost = ใช้ไม่ได้ทั้งไฟล์', () => {
  const r = cardsLib.validate(parseCSV('id,name,kind,hp,move,ability\nmage,M,class,1,1,a\n'), () => {});
  assert.strictEqual(r.ok, false); assert.strictEqual(r.cards.length, 0);
});
test('T-03 ขาด nightblade → CARDS_NOT_READY', () => {
  const c = Object.assign({}, CARDS.byId); delete c.nightblade;
  const room = new Room('1', { cards: c, timers: false }); const a = room.addPlayer('A'); room.addPlayer('B');
  throwsCode(() => room.startGame(a.pid), 'CARDS_NOT_READY');
});
test('T-04 HP อ่านจาก CSV', () => {
  const c = JSON.parse(JSON.stringify(CARDS.byId)); c.mage.hp = 2;
  const { room, pids } = setup(2, { room: { cards: c } });
  assert.strictEqual(unit(room, pids[0], 'mage').maxHp, 2);
});
test('template ทุก slot.column มีใน schema', () => {
  const tpl = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards', 'template.json'), 'utf8'));
  const schema = require('../shared/card-schema');
  assert.ok(tpl.slots.every(s => schema.columns[s.column]));
});

console.log('กระดานและการเตรียม');
test('T-05 4 คน รัศมี 6 ด้าน [0,1,3,4] โซน 7 ช่อง', () => {
  const { room } = setup(4);
  assert.strictEqual(room.R, 6); assert.deepStrictEqual(room.activePlayers().map(p => p.side).sort(), [0, 1, 3, 4]);
  for (const p of room.activePlayers()) assert.strictEqual(room.zone(p.pid).length, 7);
  assert.deepStrictEqual(HEX.baseOf(0, 6), [6, -3]); assert.strictEqual(room.neutrals.filter(n => ['biter', 'bumpkin'].includes(n.cardId)).length, 12);
});
test('T-06 6 คน รัศมี 8 · 217 ช่อง · โซน 11', () => {
  const { room } = setup(6); assert.strictEqual(room.R, 8); assert.strictEqual(HEX.cells(8).length, 217); assert.strictEqual(room.zone(room.order[0]).length, 11);
});
test('T-07 ทอยเท่ากันทอยใหม่ในกลุ่ม', () => {
  const room = newRoom(); const a = room.addPlayer('A'), b = room.addPlayer('B'), c = room.addPlayer('C');
  room.q.push(4, 4, 1, /*reroll a,b*/ 2, 5, /*shuffle sides*/ 0, 0);
  room.startGame(a.pid);
  assert.strictEqual(room.order[2], c.pid); assert.strictEqual(room.order[0], b.pid);
});
test('T-08 เลือกฮีโร่ลำดับย้อนกลับ · HERO_TAKEN', () => {
  const room = newRoom(); const ps = [room.addPlayer('A'), room.addPlayer('B'), room.addPlayer('C')];
  room.startGame(ps[0].pid); room.endPhaseNow();
  assert.strictEqual(room.pickOrder[0], room.order[2]);
  room.pickHero(room.order[2], 'titan');
  throwsCode(() => room.pickHero(room.order[1], 'titan'), 'HERO_TAKEN');
  throwsCode(() => room.pickHero(room.order[0], 'paladin'), 'NOT_YOUR_TURN');
});
test('T-09 คลาสไม่ยืนยัน → สุ่มเติม · state ไม่รั่วก่อนเปิด', () => {
  const room = newRoom(); const a = room.addPlayer('A'), b = room.addPlayer('B');
  room.startGame(a.pid); room.endPhaseNow(); room.endPhaseNow(); room.endPhaseNow();
  assert.strictEqual(room.phase, 'CLASS_PICK');
  room.pickClasses(b.pid, ['mage', 'trapper'], false);
  assert.deepStrictEqual(room.getState(a.pid).players.find(p => p.pid === b.pid).classIds, []);
  room.endPhaseNow();
  const bc = room.players.get(b.pid).classIds; assert.strictEqual(bc.length, 4); assert.ok(bc.includes('mage') && bc.includes('trapper'));
});
test('T-10 วางไม่ครบ → วางให้ · state ไม่รั่ว', () => {
  const room = newRoom(); const a = room.addPlayer('A'), b = room.addPlayer('B');
  room.startGame(a.pid); for (let i = 0; i < 3; i++) room.endPhaseNow(); room.endPhaseNow();
  assert.strictEqual(room.phase, 'PLACING');
  assert.ok(room.getState(b.pid).units.every(u => u.owner === b.pid));
  room.place(a.pid, room.suggestPlacement(a.pid).slice(0, 2), false);
  room.endPhaseNow();
  assert.strictEqual(room.phase, 'PLAYING'); assert.ok(room.units.every(u => u.pos));
});

console.log('ทรัพยากรและการเดิน');
test('T-11 เริ่มเทิร์น Energy +4+เต๋า ตัดที่ 8', () => {
  const { room, pids } = setup(2); const p = room.players.get(pids[1]); p.energy = 5;
  room.q.push(2); room.endTurn(room.currentPid, false); // เต๋าหน้า index 2 = 2
  assert.strictEqual(room.currentPid, pids[1]); assert.strictEqual(p.energy, 8);
});
test('T-12 SD ช่วง 1 ทอย 2 ลูก [⭐,3]', () => {
  const { room, pids } = setup(3); room.round = 8; const p = room.players.get(pids[1]); p.energy = 0; p.spirit = 0;
  room.q.push(5, 4); room.endTurn(room.currentPid, false);
  assert.strictEqual(p.spirit, 1); assert.strictEqual(p.energy, 7);
});
test('T-13 Ranger เดิน 2 ยิง แล้วเดินอีก 2 = TOO_FAR', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const r = unit(room, a, 'ranger'); put(r, [0, 0]); const e = unit(room, pids[1], 'mage'); put(e, [3, 2]);
  turnOf(room, a);
  room.act(a, { type: 'move', uid: r.uid, to: [0, 2] });
  room.act(a, { type: 'shoot', uid: r.uid, dir: 0 }) ;
  throwsCode(() => room.act(a, { type: 'move', uid: r.uid, to: [-2, 2] }), 'TOO_FAR');
  room.act(a, { type: 'move', uid: r.uid, to: [-1, 2] });
});
test('T-14 ร่ายซ้ำ = ACTION_USED', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const m = unit(room, a, 'mage'); put(m, [0, 0]); put(unit(room, pids[1], 'guardian'), [2, 0]);
  turnOf(room, a);
  room.act(a, { type: 'cast', uid: m.uid, cells: [[2, 0], [3, 0], [2, 1]] });
  throwsCode(() => room.act(a, { type: 'cast', uid: m.uid, cells: [[2, 0], [3, 0], [2, 1]] }), 'ACTION_USED');
});
test('T-15 ใช้พลังซ้ำ = POWER_USED', () => {
  const { room, pids } = setup(2, { heroes: ['commander', 'titan'] }); const a = pids[0];
  if (unit(room, a, 'hero').cardId !== 'commander') return; // ลำดับเลือกขึ้นกับลำดับเล่น
  room.players.get(a).spirit = 3; turnOf(room, a);
  room.act(a, { type: 'power' }); throwsCode(() => room.act(a, { type: 'power' }), 'POWER_USED');
});
test('T-16 เดินผ่านเพื่อนได้ หยุดบนเพื่อนไม่ได้', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const r = unit(room, a, 'ranger'), g = unit(room, a, 'guardian'); put(r, [0, 0]); put(g, [1, 0]);
  turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'move', uid: r.uid, to: [1, 0] }), 'BAD_TARGET');
  room.act(a, { type: 'move', uid: r.uid, to: [2, 0] }); assert.deepStrictEqual(r.pos, [2, 0]);
});
test('T-17 ชน Nightblade ล่องหน → หยุดก่อน จ่ายเฉพาะที่เดิน · เผยตัว', () => {
  const { room, pids } = setup(2, { classes: ['nightblade', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room);
  const [a, b] = pids; const r = unit(room, a, 'ranger'), nb = unit(room, b, 'nightblade');
  put(r, [0, 0]); put(nb, [2, 0]); nb.stealth = true; nb.stealthTurns = 2;
  turnOf(room, a, 8);
  room.act(a, { type: 'move', uid: r.uid, to: [3, 0] });
  assert.deepStrictEqual(r.pos, [1, 0]); assert.strictEqual(room.players.get(a).energy, 7);
  assert.strictEqual(nb.stealth, false); assert.strictEqual(nb.stealthCd, 3);
});
test('T-18 เหยียบกับดัก: −1 หยุด ตรึงเทิร์นถัดไป กับดักหาย', () => {
  const { room, pids } = setup(2, { classes: ['trapper', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room);
  const [a, b] = pids; const r = unit(room, a, 'ranger'); put(r, [0, 0]);
  room.traps.push({ cell: key(1, 0), owner: b });
  turnOf(room, a); room.act(a, { type: 'move', uid: r.uid, to: [3, 0] });
  assert.deepStrictEqual(r.pos, [1, 0]); assert.strictEqual(r.hp, 1); assert.strictEqual(room.traps.length, 0);
  room.endTurn(a, false); turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'move', uid: r.uid, to: [2, 0] }), 'ROOTED');
});
test('T-19 Windrunner ช่องแรกฟรีครั้งเดียว', () => {
  const { room, pids } = setup(2);
  const a = pids[0]; clearNeutrals(room); park(room);
  const w = addUnit(room, a, 'windrunner'); put(w, [0, 0]); turnOf(room, a, 8);
  room.act(a, { type: 'move', uid: w.uid, to: [1, 0] }); assert.strictEqual(room.players.get(a).energy, 8);
  room.act(a, { type: 'move', uid: w.uid, to: [2, 0] }); assert.strictEqual(room.players.get(a).energy, 7);
});
test('T-70 move ผิดแบบต่าง ๆ', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const r = unit(room, a, 'ranger'); put(r, [0, 0]); turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'move', uid: unit(room, b, 'ranger').uid, to: [1, 0] }), 'BAD_UNIT');
  throwsCode(() => room.act(a, { type: 'move', uid: r.uid, to: [20, 0] }), 'BAD_TARGET');
  throwsCode(() => room.act(b, { type: 'move', uid: r.uid, to: [1, 0] }), 'NOT_YOUR_TURN');
  room.walls.set(key(1, 0), { owner: b, turnsLeft: 9 }); room.walls.set(key(1, -1), { owner: b, turnsLeft: 9 });
  room.walls.set(key(0, -1), { owner: b, turnsLeft: 9 }); room.walls.set(key(-1, 0), { owner: b, turnsLeft: 9 });
  room.walls.set(key(-1, 1), { owner: b, turnsLeft: 9 }); room.walls.set(key(0, 1), { owner: b, turnsLeft: 9 });
  throwsCode(() => room.act(a, { type: 'move', uid: r.uid, to: [2, 0] }), 'NO_PATH');
});
test('T-71 เส้นทาง BFS ได้ผลเดียวกันทุกครั้ง', () => {
  const p1 = HEX.path([0, 0], [3, -2], () => true), p2 = HEX.path([0, 0], [3, -2], () => true);
  assert.deepStrictEqual(p1, p2); assert.strictEqual(p1.length, 3);
});
test('T-72 สลับหน่วยไปมาในเทิร์นเดียว', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const r = unit(room, a, 'ranger'), g = unit(room, a, 'guardian'); put(r, [0, 0]); put(g, [-2, 2]); put(unit(room, b, 'mage'), [-2, 1]);
  turnOf(room, a, 6);
  room.act(a, { type: 'move', uid: r.uid, to: [1, 0] });
  room.act(a, { type: 'melee', uid: g.uid, target: { uid: unit(room, b, 'mage').uid } });
  room.act(a, { type: 'move', uid: r.uid, to: [2, 0] });
});

console.log('การโจมตี');
test('T-20 ยิงทิศที่มีเพื่อนบัง = BLOCKED_BY_ALLY', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const r = unit(room, a, 'ranger'); put(r, [0, 0]); put(unit(room, a, 'guardian'), [2, 0]); put(unit(room, pids[1], 'mage'), [3, 0]);
  turnOf(room, a); throwsCode(() => room.act(a, { type: 'shoot', uid: r.uid, dir: 0 }), 'BLOCKED_BY_ALLY');
});
test('T-21 ลูกธนูทะลุ Nightblade ล่องหน โดน Biter · Energy +1', () => {
  const { room, pids } = setup(2, { classes: ['nightblade', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room);
  const [a, b] = pids; const r = unit(room, a, 'ranger'), nb = unit(room, b, 'nightblade'); put(r, [0, 0]); put(nb, [1, 0]); nb.stealth = true;
  const biter = room.neutrals.find(n => n.cardId === 'biter'); biter.alive = true; biter.hp = 1; biter.pos = [3, 0];
  turnOf(room, a, 8); room.act(a, { type: 'shoot', uid: r.uid, dir: 0 });
  assert.strictEqual(biter.alive, false); assert.strictEqual(room.players.get(a).energy, 7); assert.strictEqual(nb.stealth, true);
});
test('T-98 ยิงทิศที่มีแต่ Nightblade ล่องหน = NO_TARGET', () => {
  const { room, pids } = setup(2, { classes: ['nightblade', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room);
  const [a, b] = pids; const r = unit(room, a, 'ranger'), nb = unit(room, b, 'nightblade'); put(r, [0, 0]); put(nb, [2, 0]); nb.stealth = true;
  turnOf(room, a); throwsCode(() => room.act(a, { type: 'shoot', uid: r.uid, dir: 0 }), 'NO_TARGET');
});
test('T-22 สามเหลี่ยมมีช่องห่าง 1 = BAD_AREA', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const m = unit(room, a, 'mage'); put(m, [0, 0]); turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'cast', uid: m.uid, cells: [[1, 0], [2, 0], [1, 1]] }), 'BAD_AREA');
});
test('T-23 AOE โดนศัตรู 2 ไม่โดนเพื่อนและ Nightblade', () => {
  const { room, pids } = setup(2, { classes: ['mage', 'nightblade', 'guardian', 'priest'] }); clearNeutrals(room); park(room); const [a, b] = pids;
  const m = unit(room, a, 'mage'); put(m, [0, 0]);
  const e1 = unit(room, b, 'guardian'), e2 = unit(room, b, 'priest'), nb = unit(room, b, 'nightblade'), f = unit(room, a, 'guardian');
  put(e1, [2, 0]); put(e2, [3, 0]); put(f, [2, 1]); nb.stealth = true; put(nb, [3, -1]);
  turnOf(room, a); room.act(a, { type: 'cast', uid: m.uid, cells: [[2, 0], [3, 0], [2, 1]] });
  assert.strictEqual(e1.hp, 2); assert.strictEqual(e2.hp, 1); assert.strictEqual(f.hp, 3); assert.strictEqual(nb.hp, 1);
});
test('T-73 Mage ไม่มีเป้า / Priest ฮีลตัวเต็ม', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const m = unit(room, a, 'mage'), p = unit(room, a, 'priest'); put(m, [0, 0]); put(p, [0, 1]); turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'cast', uid: m.uid, cells: [[2, 0], [3, 0], [2, 1]] }), 'NO_TARGET');
  throwsCode(() => room.act(a, { type: 'heal', uid: p.uid, target: m.uid }), 'FULL_HP');
});
test('T-24 ฮีโร่ตีดาเมจ 4 = BAD_DAMAGE', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const h = unit(room, a, 'hero'); put(h, [0, 0]); put(unit(room, b, 'mage'), [1, 0]); turnOf(room, a, 5);
  throwsCode(() => room.act(a, { type: 'melee', uid: h.uid, target: unit(room, b, 'mage').uid, dmg: 4 }), 'BAD_DAMAGE');
});
test('T-25/26 ล่องหน: ตีเทิร์นถัดไป ดาเมจ 2 เผยตัว · ไม่ตี = เผยเองจบเทิร์นถัดไป', () => {
  const { room, pids } = setup(2, { classes: ['nightblade', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room); const [a, b] = pids;
  const nb = unit(room, a, 'nightblade'), t = unit(room, b, 'guardian'); put(nb, [0, 0]); put(t, [3, 0]);
  turnOf(room, a); room.act(a, { type: 'stealth', uid: nb.uid });
  throwsCode(() => room.act(a, { type: 'melee', uid: nb.uid, target: t.uid }), 'ACTION_USED');
  room.endTurn(a, false); assert.strictEqual(nb.stealth, true);
  turnOf(room, a); room.act(a, { type: 'move', uid: nb.uid, to: [2, 0] }); room.act(a, { type: 'melee', uid: nb.uid, target: t.uid });
  assert.strictEqual(t.hp, 1); assert.strictEqual(nb.stealth, false); assert.strictEqual(nb.stealthCd, 3);
  room.endTurn(a, false); assert.strictEqual(nb.stealthCd, 2);
  // ไม่ตี
  nb.stealthCd = 0; turnOf(room, a); put(nb, [-3, 0]); room.act(a, { type: 'stealth', uid: nb.uid }); room.endTurn(a, false);
  turnOf(room, a); room.endTurn(a, false); assert.strictEqual(nb.stealth, false);
});
test('T-27 Nightblade ล่องหนไม่อยู่ใน state ของศัตรู', () => {
  const { room, pids } = setup(2, { classes: ['nightblade', 'ranger', 'guardian', 'priest'] }); const [a, b] = pids;
  const nb = unit(room, a, 'nightblade'); nb.stealth = true;
  assert.ok(!room.getState(b).units.some(u => u.uid === nb.uid)); assert.ok(room.getState(a).units.some(u => u.uid === nb.uid));
});
test('T-28 โล่กันดาเมจ 1 ครั้ง · SHIELD_ACTIVE', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const g = unit(room, a, 'guardian'), m = unit(room, a, 'mage'); put(g, [0, 0]); put(m, [1, 0]);
  turnOf(room, a); room.act(a, { type: 'shield', uid: g.uid });
  const h = unit(room, b, 'hero'); put(h, [2, 0]); turnOf(room, b);
  room.act(b, { type: 'melee', uid: h.uid, target: m.uid, dmg: 3 }); assert.strictEqual(m.hp, 1); assert.strictEqual(room.shields.size, 0);
  turnOf(room, a); room.act(a, { type: 'shield', uid: g.uid }); room.local.actionUsed = {};
  throwsCode(() => room.act(a, { type: 'shield', uid: g.uid }), 'SHIELD_ACTIVE');
});
test('T-29 Titan รับไม่เกิน 2 · แบกธงไม่มีเพดาน (เกราะ 2 + HP −1)', () => {
  const { room, pids } = setup(2); const [a, b] = pids;
  const t = addUnit(room, a, 'titan'); put(t, [0, 3]); room.damage(t, 3, { pid: b }); assert.strictEqual(t.hp, 1);
  t.hp = 3; room.flag.holder = t.uid; t.armor = 2; room.damage(t, 3, { pid: b }); assert.strictEqual(t.armor, 0); assert.strictEqual(t.hp, 2);
});
test('T-80 Guardian ตาย โล่หาย', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const g = unit(room, a, 'guardian'), m = unit(room, a, 'mage'); put(g, [0, 0]); put(m, [1, 0]); room.shields.set(a, g.uid);
  room.damage(g, 3, { pid: b }); assert.strictEqual(g.alive, false); room.damage(m, 1, { pid: b }); assert.strictEqual(m.alive, false);
});
test('T-81 AOE 2 ตัวในวงโล่เดียว', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const g = unit(room, b, 'guardian'), m = unit(room, b, 'mage'), r = unit(room, b, 'ranger'); put(g, [3, -1]); put(m, [2, 0]); put(r, [3, 0]);
  room.shields.set(b, g.uid); const mm = unit(room, a, 'mage'); put(mm, [0, 0]); turnOf(room, a);
  room.act(a, { type: 'cast', uid: mm.uid, cells: [[2, 0], [3, 0], [2, 1]] });
  assert.strictEqual(m.hp, 1); assert.strictEqual(r.hp, 1);
});
test('T-82 ฮีลไม่เกิน HP สูงสุด', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const p = unit(room, a, 'priest'), g = unit(room, a, 'guardian'); put(p, [0, 0]); put(g, [2, 0]); g.hp = 2;
  turnOf(room, a); room.act(a, { type: 'heal', uid: p.uid, target: g.uid }); assert.strictEqual(g.hp, 3);
  turnOf(room, a); throwsCode(() => room.act(a, { type: 'heal', uid: p.uid, target: g.uid }), 'FULL_HP');
});

console.log('กับดัก');
test('T-74 กับดัก: ครบ 2 / ช่องตัวเองมีแล้ว / ซ้อนกับศัตรู', () => {
  const { room, pids } = setup(2, { classes: ['trapper', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room); const [a, b] = pids;
  const t = unit(room, a, 'trapper'); put(t, [0, 0]);
  room.traps.push({ cell: key(1, 0), owner: b });
  turnOf(room, a); room.act(a, { type: 'trap', uid: t.uid, cell: [1, 0] }); assert.strictEqual(room.traps.length, 2);
  turnOf(room, a); throwsCode(() => room.act(a, { type: 'trap', uid: t.uid, cell: [1, 0] }), 'BAD_TARGET');
  room.act(a, { type: 'trap', uid: t.uid, cell: [0, 1] });
  turnOf(room, a); throwsCode(() => room.act(a, { type: 'trap', uid: t.uid, cell: [-1, 1] }), 'TRAP_LIMIT');
});
test('T-75 กับดักในช่องที่ปิด หาย · Trapper ตายกับดักยังอยู่', () => {
  const { room, pids } = setup(2, { classes: ['trapper', 'ranger', 'guardian', 'priest'] }); const [a] = pids;
  const c = room.shrinkList[0]; room.traps.push({ cell: key(...c), owner: a }, { cell: key(0, 1), owner: a });
  room.killUnit(unit(room, a, 'trapper'), null); assert.strictEqual(room.traps.length, 2);
  room.round = 15; room.applyShrink(); assert.strictEqual(room.traps.length, 1);
});
test('T-76 กับดักทำงาน → ทุกคนเห็นตำแหน่งใน fx', () => {
  const { room, pids } = setup(3); clearNeutrals(room); park(room); const [a, b, c] = pids;
  const r = unit(room, b, 'ranger'); put(r, [0, 0]); room.traps.push({ cell: key(1, 0), owner: a });
  assert.strictEqual(room.getState(c).traps.length, 0);
  turnOf(room, b); room.act(b, { type: 'move', uid: r.uid, to: [2, 0] });
  assert.ok(room.getState(c).fx.some(e => e.t === 'trap' && key(...e.cell) === key(1, 0)));
});
test('T-84 กับดักฆ่าในตาของผู้เหยียบ → เจ้าของได้คิล', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const m = unit(room, b, 'mage'); put(m, [0, 0]); room.traps.push({ cell: key(1, 0), owner: a });
  turnOf(room, b); room.act(b, { type: 'move', uid: m.uid, to: [1, 0] });
  assert.strictEqual(m.alive, false); assert.strictEqual(room.players.get(a).kills, 1); assert.strictEqual(room.players.get(a).spirit, 1);
});
test('T-61 state ของศัตรูไม่มีกับดัก/พิกัด', () => {
  const { room, pids } = setup(2, { classes: ['trapper', 'ranger', 'guardian', 'priest'] }); clearNeutrals(room); park(room); const [a, b] = pids;
  const t = unit(room, a, 'trapper'); put(t, [0, 0]); turnOf(room, a); room.act(a, { type: 'trap', uid: t.uid, cell: [1, 0] });
  const s = room.getState(b); assert.strictEqual(s.traps.length, 0);
  assert.ok(!JSON.stringify(s.fx).includes('trap_set'));
});

console.log('พลังฮีโร่');
function heroGame(heroId) {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const old = unit(room, a, 'hero'); old.alive = false; old.pos = null; old.kind = 'x';
  const h = addUnit(room, a, heroId); put(h, [0, 0]); room.players.get(a).spirit = 3; turnOf(room, a);
  return { room, a, b: pids[1], h };
}
test('T-30 Blinker ห่างธง 1 = BAD_TARGET', () => {
  const { room, a, h } = heroGame('blinker'); put(h, [0, 3]);
  throwsCode(() => room.act(a, { type: 'power', to: [1, 0] }), 'BAD_TARGET');
  room.act(a, { type: 'power', to: [0, 2] }); assert.deepStrictEqual(h.pos, [0, 2]); assert.strictEqual(room.players.get(a).spirit, 1);
});
test('T-31 Switcher กับคนแบกธง = CARRIER_FORBIDDEN', () => {
  const { room, a, b, h } = heroGame('switcher'); const e = unit(room, b, 'hero'); put(e, [1, 0]); room.flag.holder = e.uid;
  throwsCode(() => room.act(a, { type: 'power', target: e.uid }), 'CARRIER_FORBIDDEN');
});
test('T-32 Architect ติดฐาน = BAD_AREA · กำแพงหายตอนจบเทิร์นที่ 2', () => {
  const { room, a, h } = heroGame('architect'); const base = room.base(a); put(h, [base[0] - 3, base[1]]);
  throwsCode(() => room.act(a, { type: 'power', cells: [[base[0] - 1, base[1]], [base[0] - 2, base[1]], [base[0] - 3, base[1] ]] }), 'BAD_AREA');
  put(h, [0, 2]); room.act(a, { type: 'power', cells: [[1, 2], [2, 2], [3, 2]] }); assert.strictEqual(room.walls.size, 3);
  room.endTurn(a, false); turnOf(room, a); room.endTurn(a, false); assert.strictEqual(room.walls.size, 3);
  turnOf(room, a); room.endTurn(a, false); assert.strictEqual(room.walls.size, 0);
});
test('T-33 กำแพงช่องกลางมี Nightblade ล่องหน', () => {
  const { room, a, b, h } = heroGame('architect'); put(h, [0, 2]);
  const nb = addUnit(room, b, 'nightblade'); put(nb, [2, 2]); nb.stealth = true;
  room.act(a, { type: 'power', cells: [[1, 2], [2, 2], [3, 2]] });
  assert.strictEqual(room.walls.size, 2); assert.strictEqual(room.players.get(a).spirit, 2); assert.strictEqual(nb.stealth, false);
});
test('T-34 Hunter เผย 2 ตัว + ยิงฟรี', () => {
  const { room, a, b, h } = heroGame('hunter'); put(h, [0, 3]);
  const n1 = addUnit(room, b, 'nightblade'), n2 = addUnit(room, b, 'nightblade'); put(n1, [2, 3]); put(n2, [0, 6]); n1.stealth = n2.stealth = true;
  room.act(a, { type: 'power' }); assert.ok(!n1.stealth && !n2.stealth);
  const e = room.players.get(a).energy; room.act(a, { type: 'hunter_shot', dir: 0 }); assert.strictEqual(n1.alive, false); assert.strictEqual(room.players.get(a).energy, e);
});
test('T-78 Hunter เผย Nightblade → อยู่ใน state ของ Hunter', () => {
  const { room, a, b, h } = heroGame('hunter'); put(h, [0, 3]); const n1 = addUnit(room, b, 'nightblade'); put(n1, [0, 7]); n1.stealth = true;
  room.act(a, { type: 'power' }); assert.ok(room.getState(a).units.some(u => u.uid === n1.uid)); assert.strictEqual(n1.stealthCd, 3);
});
test('T-35 Hexbinder ตรึงคนแบกธง → เดินไม่ได้ แต่ตีได้', () => {
  const { room, a, b, h } = heroGame('hexbinder'); const e = unit(room, b, 'hero'); put(e, [2, 0]); room.flag.holder = e.uid; e.armor = 2;
  room.act(a, { type: 'power', target: e.uid }); room.endTurn(a, false);
  turnOf(room, b); throwsCode(() => room.act(b, { type: 'move', uid: e.uid, to: [3, 0] }), 'ROOTED');
  put(h, [1, 0]); room.act(b, { type: 'melee', uid: e.uid, target: h.uid, dmg: 1 });
});
test('T-77 Hexbinder เลือก Nightblade ที่มองไม่เห็น = BAD_TARGET', () => {
  const { room, a, b } = heroGame('hexbinder'); const nb = addUnit(room, b, 'nightblade'); put(nb, [2, 0]); nb.stealth = true;
  throwsCode(() => room.act(a, { type: 'power', target: nb.uid }), 'BAD_TARGET');
});
test('T-36 SoulKeeper ชุบ Mage แล้วร่ายได้', () => {
  const { room, a, b, h } = heroGame('soulkeeper'); const m = unit(room, a, 'mage'); room.killUnit(m, null);
  room.act(a, { type: 'power', unitId: m.uid, to: [1, 0] }); assert.ok(m.alive); assert.strictEqual(m.hp, m.maxHp);
  put(unit(room, b, 'guardian'), [3, 0]); room.act(a, { type: 'cast', uid: m.uid, cells: [[3, 0], [4, 0], [3, 1]] });
});
test('T-37 Commander 8 → 11 · จบเทิร์น ≤ 8', () => {
  const { room, a } = heroGame('commander'); room.players.get(a).energy = 8; room.act(a, { type: 'power' });
  assert.strictEqual(room.players.get(a).energy, 11); room.endTurn(a, false); assert.ok(room.players.get(a).energy <= 8);
});
test('T-38 Paladin ฟื้นทุกเทิร์นที่ 3', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const p = addUnit(room, a, 'paladin'); put(p, [0, 0]); p.hp = 1; const g = unit(room, a, 'guardian'); put(g, [1, 0]); g.hp = 1;
  for (let i = 0; i < 3; i++) { room.currentPid = null; room.turnIdx = room.order.indexOf(a) - 1; room.q.length = 0; room.beginTurn(a); if (i < 2) room.endTurn(a, false); }
  assert.strictEqual(p.hp, 2); assert.strictEqual(g.hp, 2);
});
test('T-79 Blinker แบกธง = CARRIER_FORBIDDEN', () => {
  const { room, a, h } = heroGame('blinker'); room.flag.holder = h.uid;
  throwsCode(() => room.act(a, { type: 'power', to: [3, 3] }), 'CARRIER_FORBIDDEN');
});

console.log('ธง ความตาย ชนะ');
test('T-39/40/86 ตีบอสตาย เก็บไม่ได้เทิร์นเดียวกัน · เทิร์นถัดไปเก็บได้', () => {
  const { room, pids } = setup(2); clearNeutrals(room, ['core-guardian']); park(room); const [a, b] = pids;
  const boss = room.neutrals.find(n => n.cardId === 'core-guardian'); boss.hp = 1;
  const h = unit(room, a, 'hero'); put(h, [1, 0]); turnOf(room, a);
  room.act(a, { type: 'melee', uid: h.uid, target: { nid: boss.nid }, dmg: 1 });
  assert.strictEqual(room.players.get(a).spirit, 1); assert.strictEqual(room.players.get(a).kills, 0);
  room.act(a, { type: 'move', uid: h.uid, to: [0, 0] }); assert.strictEqual(room.flag.holder, null);
  const hb = unit(room, b, 'hero'); put(h, [3, 0]); put(hb, [0, 1]); turnOf(room, b);
  room.act(b, { type: 'move', uid: hb.uid, to: [0, 0] }); assert.strictEqual(room.flag.holder, hb.uid); assert.strictEqual(hb.armor, 2);
});
test('T-41/85 คนแบกธงเข้าฐาน = ชนะทันที', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const h = unit(room, a, 'hero'); const base = room.base(a); const p = HEX.path(base, [0, 0], () => true);
  put(h, p[1]); room.flag.holder = h.uid; room.bossAlive = false; turnOf(room, a);
  room.act(a, { type: 'move', uid: h.uid, to: base }); assert.strictEqual(room.phase, 'GAME_OVER'); assert.deepStrictEqual(room.result.winners, [a]);
  throwsCode(() => room.act(a, { type: 'end_turn' }), 'BAD_PHASE');
});
test('T-42 ช่วง 3 ห่างฐาน 3 = ชนะ', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  room.round = 18; const base = room.base(a); const p = HEX.path(base, [0, 0], () => true);
  const h = unit(room, a, 'hero'); put(h, p[3]); room.flag.holder = h.uid; room.bossAlive = false; turnOf(room, a);
  room.act(a, { type: 'move', uid: h.uid, to: p[2] }); assert.strictEqual(room.phase, 'GAME_OVER');
});
test('T-43 คนแบกธงตาย ธงตก เกราะหาย', () => {
  const { room, pids } = setup(2); const [a, b] = pids; const h = unit(room, a, 'hero'); put(h, [2, 2]); room.flag.holder = h.uid;
  room.damage(h, 99, { pid: b }); assert.deepStrictEqual(room.flag.pos, [2, 2]); assert.strictEqual(room.flag.holder, null);
});
test('T-44 คลาสตายในเทิร์นคนอื่น: เทิร์น 1 ยังไม่เกิด เทิร์น 2 เกิดที่ฐาน protected', () => {
  const { room, pids } = setup(2); const [a, b] = pids; const m = unit(room, a, 'mage'); const base = room.base(a);
  for (const u of room.units) if (u.pos && key(...u.pos) === key(...base)) u.pos = [0, 4];
  turnOf(room, b); room.killUnit(m, { pid: b }); room.endTurn(b, false);
  room.endTurn(a, false); room.endTurn(b, false);
  assert.ok(m.alive); assert.deepStrictEqual(m.pos, base); assert.ok(m.protected);
});
test('T-45 ฮีโร่เกิดทันที จ่าย 2 · หลังคำสั่งอื่น = RESPAWN_TOO_LATE', () => {
  const { room, pids } = setup(2); clearNeutrals(room); const [a, b] = pids; const h = unit(room, a, 'hero');
  room.killUnit(h, { pid: b }); room.players.get(a).spirit = 3; turnOf(room, a);
  room.act(a, { type: 'respawn_hero' }); assert.ok(h.alive); assert.strictEqual(room.players.get(a).spirit, 1);
  room.killUnit(h, { pid: b }); turnOf(room, a); const g = unit(room, a, 'guardian');
  room.act(a, { type: 'shield', uid: g.uid }); throwsCode(() => room.act(a, { type: 'respawn_hero' }), 'RESPAWN_TOO_LATE');
});
test('T-46 protected ตีไม่ได้ · บอสไม่พ่นใส่', () => {
  const { room, pids } = setup(2); clearNeutrals(room, ['core-guardian']); park(room); const [a, b] = pids;
  const m = unit(room, b, 'mage'); put(m, [1, 0]); m.protected = true; const h = unit(room, a, 'hero'); put(h, [2, 0]); turnOf(room, a);
  throwsCode(() => room.act(a, { type: 'melee', uid: h.uid, target: m.uid }), 'TARGET_PROTECTED');
  room.neutralTurn(); assert.strictEqual(m.hp, 1);
});
test('T-47 Biter ขยับแล้วกัด', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const a = pids[0];
  const bt = room.neutrals.find(n => n.cardId === 'biter' && n.campSide === 0); bt.alive = true; bt.pos = bt.home.slice();
  const g = unit(room, a, 'guardian'); put(g, [bt.home[0], bt.home[1] + 2]); room.round = 1;
  room.creepAct(bt); assert.strictEqual(g.hp, 2);
});
test('T-48 Bumpkin ดันออกห่างกลาง ไม่ทำให้กับดักทำงาน', () => {
  const { room, pids } = setup(2); clearNeutrals(room); park(room); const [a, b] = pids;
  const bp = room.neutrals.find(n => n.cardId === 'bumpkin' && n.campSide === 0); bp.alive = true; bp.pos = bp.home.slice();
  const g = unit(room, a, 'guardian'); const nb = HEX.neighbors(bp.home).find(c => HEX.dist(c, [0, 0]) === HEX.dist(bp.home, [0, 0]) + 1); put(g, nb);
  const d0 = HEX.dist(g.pos, [0, 0]); room.creepAct(bp); assert.strictEqual(HEX.dist(g.pos, [0, 0]), d0 + 1);
});
test('T-49 Slime ทำให้ช้า', () => {
  const { room, pids } = setup(2); clearNeutrals(room, ['slime']); park(room); const a = pids[0];
  const s = room.neutrals.find(n => n.cardId === 'slime'); const g = unit(room, a, 'ranger'); put(g, HEX.neighbors(s.pos).find(c => HEX.dist(c, [0, 0]) === 2));
  room.creepAct(s); assert.strictEqual(g.slowed, 1); assert.strictEqual(room.maxSteps(g), 2);
});
test('T-50 บอสตายแล้ว Slime ไม่เกิดใหม่', () => {
  const { room } = setup(2); const s = room.neutrals.find(n => n.cardId === 'slime'); room.killNeutral(s, null);
  room.bossAlive = false; for (let i = 0; i < 6; i++) room.creepAct(s); assert.strictEqual(s.alive, false);
});
test('T-51 4 คน รอบ 11: ปิด 40 ช่องที่ว่าง เพดาน 10', () => {
  const { room } = setup(4); room.round = 11; room.applyShrink();
  const occ = room.shrinkList.filter(c => room.occupantAt(key(...c))).length;
  assert.strictEqual(room.closed.size, 40 - occ); assert.strictEqual(room.energyCap(), 10);
});
test('T-87 ธงตกในช่องปิด ช่องนั้นไม่ปิด', () => {
  const { room } = setup(2); const c = room.shrinkList[5]; room.flag.pos = c.slice(); room.round = 16; room.applyShrink();
  assert.ok(!room.closed.has(key(...c)));
});
test('T-52 จบรอบสุดท้าย คิลเท่ากัน = เสมอ', () => {
  const { room, pids } = setup(2); clearNeutrals(room); room.round = 21; room.players.get(pids[0]).kills = 3; room.players.get(pids[1]).kills = 3;
  room.neutralTurn(); assert.strictEqual(room.phase, 'GAME_OVER'); assert.strictEqual(room.result.reason, 'draw');
});
test('T-90 จบรอบสุดท้าย คิลมากสุดชนะ', () => {
  const { room, pids } = setup(2); clearNeutrals(room); room.round = 21; room.players.get(pids[1]).kills = 2;
  room.neutralTurn(); assert.strictEqual(room.result.reason, 'kills'); assert.deepStrictEqual(room.result.winners, [pids[1]]);
});
test('T-91 ช่วง SD ของ 3 คน', () => {
  const { room } = setup(3); const ph = (r) => room.phaseSD(r);
  assert.deepStrictEqual([7, 8, 11, 14].map(ph), [0, 1, 2, 3]);
});
test('T-92 รายการปิดตรงภาคผนวก A (จำนวน)', () => {
  const exp = { 2: 44, 3: 42, 4: 40, 5: 78, 6: 72 };
  for (const n of [2, 3, 4, 5, 6]) assert.strictEqual(HEX.shrinkCells(n, HEX.radiusFor(n), 1.1, 2, 0.5).length, exp[n]);
});
test('T-89 Biter กัดคนแบกธง เกราะรับ', () => {
  const { room, pids } = setup(2); const h = unit(room, pids[0], 'hero'); room.flag.holder = h.uid; h.armor = 2; room.damage(h, 1, null);
  assert.strictEqual(h.armor, 1); assert.strictEqual(room.flag.holder, h.uid);
});

console.log('โหมดทีม');
test('T-53 ทีม 4 คน ลำดับสลับทีม ด้านติดกัน', () => {
  const { room } = setup(4, { mode: 'team' }); const t = room.order.map(id => room.players.get(id).team);
  assert.notStrictEqual(t[0], t[1]); assert.strictEqual(t[0], t[2]);
  const A = room.activePlayers().filter(p => p.team === 'A').map(p => p.side).sort(); assert.deepStrictEqual(A, [0, 1]);
});
test('T-54 ปักที่ฐานเพื่อนร่วมทีม = ทีมชนะ', () => {
  const { room } = setup(4, { mode: 'team' }); clearNeutrals(room); park(room);
  const ps = room.activePlayers(); const a1 = ps.find(p => p.team === 'A'), a2 = ps.find(p => p.team === 'A' && p !== a1);
  const h = unit(room, a1.pid, 'hero'); const base = room.base(a2.pid); const p = HEX.path(base, [0, 0], () => true);
  put(h, p[1]); room.flag.holder = h.uid; room.bossAlive = false; turnOf(room, a1.pid);
  room.act(a1.pid, { type: 'move', uid: h.uid, to: base }); assert.strictEqual(room.result.team, 'A'); assert.strictEqual(room.result.winners.length, 2);
});
test('T-55/93 ทีม: AOE ไม่โดนเพื่อน · ฮีลเพื่อนได้ · กับดักไม่ทำงานกับเพื่อน · Energy แยก', () => {
  const { room } = setup(4, { mode: 'team', classes: ['mage', 'priest', 'trapper', 'guardian'] }); clearNeutrals(room); park(room);
  const ps = room.activePlayers(); const a1 = ps.find(p => p.team === 'A'), a2 = ps.find(p => p.team === 'A' && p !== a1);
  const m = unit(room, a1.pid, 'mage'), f = unit(room, a2.pid, 'guardian'), e = unit(room, ps.find(p => p.team === 'B').pid, 'guardian');
  put(m, [0, 0]); put(f, [2, 0]); put(e, [3, 0]); turnOf(room, a1.pid);
  room.act(a1.pid, { type: 'cast', uid: m.uid, cells: [[2, 0], [3, 0], [2, 1]] }); assert.strictEqual(f.hp, 3); assert.strictEqual(e.hp, 2);
  f.hp = 2; const pr = unit(room, a1.pid, 'priest'); put(pr, [1, 1]); room.act(a1.pid, { type: 'heal', uid: pr.uid, target: f.uid }); assert.strictEqual(f.hp, 3);
  room.traps.push({ cell: key(-1, 0), owner: a1.pid }); const r2 = unit(room, a2.pid, 'mage'); put(r2, [-2, 0]); turnOf(room, a2.pid);
  room.act(a2.pid, { type: 'move', uid: r2.uid, to: [-1, 0] }); assert.strictEqual(r2.hp, 1); assert.strictEqual(room.traps.length, 1);
  assert.notStrictEqual(room.players.get(a1.pid), room.players.get(a2.pid));
});
test('T-94 ทีม: รวมคิล · ทั้งทีมออก = อีกทีมชนะ', () => {
  const { room } = setup(4, { mode: 'team' }); const ps = room.activePlayers();
  const A = ps.filter(p => p.team === 'A'), B = ps.filter(p => p.team === 'B');
  A[0].kills = 3; A[1].kills = 2; B[0].kills = 4; room.endByKills(); assert.strictEqual(room.result.team, 'A');
  const r2 = setup(4, { mode: 'team' }).room; const B2 = r2.activePlayers().filter(p => p.team === 'B');
  r2.leave(B2[0].pid); r2.leave(B2[1].pid); assert.strictEqual(r2.result.team, 'A');
});

console.log('ออนไลน์');
test('T-56 หมดเวลา 3 ครั้ง → afk · เทิร์นถัดไปจบทันที · ส่ง intent แล้วหาย', () => {
  const { room } = setup(2); const a = room.currentPid; const p = room.players.get(a); p.timeBank = 0;
  for (let i = 0; i < 3; i++) { while (room.currentPid !== a) room.endTurn(room.currentPid, false); room.endPhaseNow(); }
  assert.ok(p.afk);
  room.currentPid = null; room.turnIdx = room.order.indexOf(a) - 1; room.beginTurn(a); assert.notStrictEqual(room.currentPid, a);
  turnOf(room, a); room.act(a, { type: 'end_turn' }); assert.strictEqual(p.afk, false);
});
test('T-57 หมดเวลา + เวลาสำรอง → จบเทิร์นเอง', () => {
  const { room } = setup(2); const a = room.currentPid; room.endPhaseNow(); assert.strictEqual(room.currentPid, a);
  room.endPhaseNow(); assert.notStrictEqual(room.currentPid, a); assert.strictEqual(room.players.get(a).timeBank, 0);
});
test('T-58 แบกธงแล้วออก: หน่วยหาย ธงตก ข้ามตา', () => {
  const { room, pids } = setup(3); const b = pids[1]; const h = unit(room, b, 'hero'); put(h, [2, 2]); room.flag.holder = h.uid;
  room.leave(b); assert.deepStrictEqual(room.flag.pos, [2, 2]); assert.ok(room.units.filter(u => u.owner === b).every(u => !u.alive));
  assert.strictEqual(room.players.get(pids[0]).kills + room.players.get(pids[2]).kills, 0);
});
test('T-59 2 คน คนหนึ่งออก อีกคนชนะ', () => {
  const { room, pids } = setup(2); room.leave(pids[1]); assert.strictEqual(room.result.reason, 'others_left'); assert.deepStrictEqual(room.result.winners, [pids[0]]);
});
test('T-60 turnNo เก่า = STALE_TURN', () => {
  const { room } = setup(2); throwsCode(() => room.act(room.currentPid, { type: 'end_turn', turnNo: room.turnNo - 1 }), 'STALE_TURN');
});
test('T-68 เริ่มเกม: โหมดทีม 3 คน / 1 คน', () => {
  const r = newRoom(); const a = r.addPlayer('A'); throwsCode(() => r.startGame(a.pid), 'NOT_ENOUGH_PLAYERS');
  r.addPlayer('B'); r.addPlayer('C'); r.updateSettings(a.pid, { mode: 'team' }); throwsCode(() => r.startGame(a.pid), 'TEAM_COUNT');
});
test('T-69 ชื่อซ้ำ (2) · host ย้าย · สีไม่ซ้ำ · รหัสผ่าน 4 หลัก', () => {
  const r = newRoom(); const a = r.addPlayer('A'), b = r.addPlayer('A');
  assert.strictEqual(b.name, 'A (2)'); assert.notStrictEqual(a.color, b.color);
  throwsCode(() => r.setMeta(a.pid, { private: true, password: '12' }), 'PASSWORD_INVALID');
  r.setConnected(a.pid, false); assert.strictEqual(r.hostPid, b.pid);
});
test('T-95 ออก 2 ใน 3 ระหว่าง CLASS_PICK → LOBBY', () => {
  const r = newRoom(); const ps = [r.addPlayer('A'), r.addPlayer('B'), r.addPlayer('C')]; r.startGame(ps[0].pid);
  for (let i = 0; i < 4; i++) r.endPhaseNow(); assert.strictEqual(r.phase, 'CLASS_PICK');
  r.leave(ps[1].pid); r.leave(ps[2].pid); assert.strictEqual(r.phase, 'LOBBY');
});
test('T-96 3 คน ออก 1 เล่นต่อ ออกอีก 1 ชนะ', () => {
  const { room, pids } = setup(3); room.leave(pids[2]); assert.strictEqual(room.phase, 'PLAYING'); room.leave(pids[1]); assert.strictEqual(room.result.winners[0], pids[0]);
});
test('getState ไม่มี token ของคนอื่น', () => {
  const { room, pids } = setup(2); const s = JSON.stringify(room.getState(pids[0]));
  for (const p of room.players.values()) assert.ok(!s.includes(p.token));
});
test('เล่นจนจบเกมโดยกดจบเทิร์นอย่างเดียว ไม่ค้าง', () => {
  const { room } = setup(6); let guard = 0;
  while (room.phase === 'PLAYING' && guard++ < 1000) room.endTurn(room.currentPid, false);
  assert.strictEqual(room.phase, 'GAME_OVER'); assert.strictEqual(room.round, 14);
});

console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
process.exit(fail ? 1 : 0);
