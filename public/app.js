// public/app.js — Heroes of the Hex · render ทั้งหน้าจาก state (หัวข้อ 10)
(function () {
  'use strict';
  const socket = io();
  const $app = document.getElementById('app');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } } };
  const { key, dist } = HEX;
  const CLASS_IDS = ['mage', 'ranger', 'priest', 'guardian', 'nightblade', 'trapper'];
  const HERO_IDS = ['blinker', 'switcher', 'architect', 'hunter', 'hexbinder', 'soulkeeper', 'commander', 'titan', 'paladin', 'windrunner'];
  const ACT_LABEL = { mage: 'ร่าย', ranger: 'ยิง', priest: 'ฮีล', guardian: 'ตี', nightblade: 'ตี', trapper: 'วางกับดัก' };

  const S = {
    st: null, offset: 0, name: LS.get('hh_name', ''), session: LS.get('hh_session', null), rooms: [], cards: {}, catalogReady: false,
    view: 'home', err: '', invite: null, found: null, create: false, ui: freshUi(), book: null, pop: null, toast: null,
    lastFx: 0, zoom: 1, pan: [0, 0], animMode: LS.get('hh_anim', 'normal'), threat: false, sheet: null, confirmEnd: 0, log: [], away: [], placeSel: null, classSel: [], installEvt: null, hideIos: LS.get('hh_ios_hint', false),
  };
  function freshUi() { return { sel: null, prev: null, aim: null, dmg: 1, tri: 0, line: 0, inspect: null, revive: null }; }
  let reqN = 0; const rid = () => 'r' + Date.now().toString(36) + (reqN++);

  // ---------- การ์ด ----------
  CardKit.load().then(cards => { cards.forEach(c => (S.cards[c.id] = c)); S.catalogReady = true; render(); }).catch(() => {});
  const cardName = (id) => (S.cards[id] ? S.cards[id].name : id);
  const art = (id) => `/cards/art/${encodeURIComponent(id)}.webp`;
  function hydrateCards(root) { // วาดการ์ดเฉพาะช่องที่ยังไม่ได้วาด หรือเปลี่ยนใบ (P-01)
    root.querySelectorAll('[data-card]').forEach(el => {
      const c = S.cards[el.dataset.card]; if (!c) return; const sig = el.dataset.card + '|' + (el.dataset.mode || 'thumb');
      if (el.dataset.hy === sig && el.firstChild) return;
      el.innerHTML = ''; el.appendChild(CardKit.render(c, { mode: el.dataset.mode || 'thumb' })); el.dataset.hy = sig;
    });
  }

  // ---------- morph: อัปเดต DOM เฉพาะส่วนที่เปลี่ยน ไม่สร้างใหม่ทั้งหน้า (P-01 · M3) ----------
  // element ที่มี id / data-k / data-ent ถูกจับคู่ด้วย key · data-keep = ลูกข้างในจัดการด้วย JS (ไม่แตะ)
  const keyOf = (n) => (n.nodeType === 1 ? (n.getAttribute('data-k') || n.getAttribute('data-ent') || n.id || null) : null);
  function morphAttrs(a, b) {
    for (let i = a.attributes.length - 1; i >= 0; i--) { const n = a.attributes[i].name; if (n !== 'data-hy' && !b.hasAttribute(n)) a.removeAttribute(n); }
    for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
  function morphNode(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    morphAttrs(a, b);
    const tag = a.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
      else if (document.activeElement !== a) { const v = tag === 'SELECT' ? (b.querySelector('option[selected]') || b.querySelector('option') || {}).value : (b.getAttribute('value') || ''); if (v != null && a.value !== v) a.value = v; }
      if (tag !== 'SELECT') return;
    }
    if (a.hasAttribute('data-keep')) return;
    if (a.hasAttribute('data-card') && a.dataset.hy === a.dataset.card + '|' + (a.dataset.mode || 'thumb') && a.firstChild) return;
    morphChildren(a, b);
  }
  function morphChildren(a, b) {
    const keyed = new Map();
    for (let c = a.firstChild; c; c = c.nextSibling) { const k = keyOf(c); if (k) keyed.set(c.nodeName + '#' + k, c); }
    const want = new Set(); for (let c = b.firstChild; c; c = c.nextSibling) { const k = keyOf(c); if (k) want.add(c.nodeName + '#' + k); }
    let cur = a.firstChild;
    for (const bn of Array.from(b.childNodes)) {
      const k = keyOf(bn); let m = null;
      if (k) while (cur && (!keyOf(cur) || !want.has(cur.nodeName + '#' + keyOf(cur)))) { const nx = cur.nextSibling; a.removeChild(cur); cur = nx; } // ทิ้งของเก่าที่ไม่ใช้แล้ว เพื่อไม่ต้องย้ายตัวที่มี key
      if (k) { const kk = bn.nodeName + '#' + k; m = keyed.get(kk) || null; if (m) keyed.delete(kk); }
      else if (cur && !keyOf(cur) && cur.nodeType === bn.nodeType && cur.nodeName === bn.nodeName) m = cur;
      if (m) { if (m === cur) cur = cur.nextSibling; else a.insertBefore(m, cur); morphNode(m, bn); }
      else a.insertBefore(bn, cur);
    }
    while (cur) { const nx = cur.nextSibling; a.removeChild(cur); cur = nx; }
  }
  const tplEl = document.createElement('template');
  function morph(root, html) { tplEl.innerHTML = html; morphChildren(root, tplEl.content); tplEl.innerHTML = ''; }

  // ---------- socket ----------
  function send(ev, msg, cb) { socket.emit(ev, Object.assign({ reqId: rid() }, msg || {}), (res) => { if (!res || !res.ok) { toast(res && res.error ? res.error.message : 'ผิดพลาด'); handleErr(res); } if (cb) cb(res || {}); }); }
  function act(type, extra, cb) { const t = S.st && S.st.turn; send('action', Object.assign({ type, turnNo: t ? t.turnNo : undefined }, extra || {}), cb); }
  function handleErr(res) { const c = res && res.error && res.error.code; if (c === 'ROOM_NOT_FOUND' || c === 'BAD_TOKEN') { leaveLocal(); } }
  socket.on('connect', () => {
    document.getElementById('conn').classList.add('hidden');
    if (S.session) socket.emit('rejoin', S.session, (res) => { if (!res || !res.ok) { toast(res && res.error ? res.error.message : 'เข้าห้องเดิมไม่ได้'); leaveLocal(); } });
    else socket.emit('list_rooms', {}, () => {});
  });
  socket.on('disconnect', () => document.getElementById('conn').classList.remove('hidden'));
  socket.on('rooms', (list) => { S.rooms = list || []; if (!S.st) render(); });
  socket.on('state', (st) => {
    const prev = S.st; S.offset = st.serverNow - Date.now(); S.st = st;
    if (prev && prev.phase !== st.phase) { S.ui = freshUi(); S.placeSel = null; }
    if (st.phase === 'CLASS_PICK' && (!prev || prev.phase !== 'CLASS_PICK')) S.classSel = (me() && me().classIds) || [];
    const wasMine = !!(prev && prev.phase === 'PLAYING' && prev.turn && prev.turn.pid === prev.you);
    onFx(prev, st); validatePlan(prev);
    if ((st.phase === 'PLACING' || st.phase === 'PLAYING') && (!prev || (prev.phase !== 'PLACING' && prev.phase !== 'PLAYING'))) initCamera();
    if (myTurn() && !wasMine && prev && prev.phase === 'PLAYING') onMyTurn();
    if (S.ui.sel && !selUnit()) S.ui = freshUi();
    if (S.pendingNext) { const id = S.pendingNext; S.pendingNext = null; autoNext(id); }
    render();
  });
  function onMyTurn() { // U-09 + U-13
    try { navigator.vibrate && navigator.vibrate([90, 60, 90]); } catch (e) { /* ignore */ }
    S.ytUntil = Date.now() + 1400; setTimeout(render, 1450); sfx('turn');
    if (S.away && S.away.length) { const items = S.away.slice(-3); S.summary = { items, until: Date.now() + 7000 }; setTimeout(render, 7050); }
    S.away = []; const h = hero(); if (h && h.pos) centerOn(h.pos);
  }
  function leaveLocal() { S.session = null; LS.set('hh_session', null); S.st = null; S.ui = freshUi(); socket.emit('list_rooms', {}, () => {}); render(); }
  function joinedOk(res) { if (!res.ok) return; S.session = { code: res.code, token: res.token }; LS.set('hh_session', S.session); socket.emit('unlist_rooms', {}, () => {}); S.create = false; S.found = null; S.invite = null; }

  // ---------- helpers ----------
  const me = () => S.st && S.st.players.find(p => p.pid === S.st.you);
  const player = (pid) => S.st.players.find(p => p.pid === pid);
  const allied = (a, b) => a === b || (S.st.team && player(a) && player(b) && player(a).team === player(b).team);
  const myTurn = () => S.st && S.st.phase === 'PLAYING' && S.st.turn && S.st.turn.pid === S.st.you;
  const now = () => Date.now() + S.offset;
  function toast(text, ms) { S.toast = text; render(); clearTimeout(toast.t); toast.t = setTimeout(() => { S.toast = null; render(); }, ms || 1500); }
  function unitsAll() { return (S.st.units || []).filter(u => u.alive && u.pos); }
  function neutralsAll() { return (S.st.neutrals || []).filter(n => n.alive && n.pos); }
  function occAt(k) {
    for (const u of unitsAll()) if (key(...u.pos) === k) return { type: 'unit', o: u };
    for (const n of neutralsAll()) if (key(...n.pos) === k) return { type: 'neutral', o: n };
    return null;
  }
  function blocked(k) { return S._walls.has(k) || S._closed.has(k); }
  function cacheBoard() {
    S._walls = new Set((S.st.walls || []).map(w => key(...w.cell))); S._closed = new Set((S.st.closed || []).map(c => key(...c)));
  }
  const onBoard = (c) => HEX.onBoard(c, S.st.R);
  const isEnemyObj = (oc) => oc && (oc.type === 'neutral' || !allied(S.st.you, oc.o.owner));
  const emptyCell = (c) => onBoard(c) && !blocked(key(...c)) && !occAt(key(...c));
  function passable(c) { const k = key(...c); if (!onBoard(c) || blocked(k)) return false; const oc = occAt(k); return !oc || (oc.type === 'unit' && allied(S.st.you, oc.o.owner)); }
  function stepsLeft(u) {
    if (u.rooted > 0) return 0;
    const used = (S.st.turn && S.st.turn.local && S.st.turn.pid === S.st.you && S.st.turn.local.moveUsed[u.uid]) || 0;
    return Math.max(0, u.move + (S.st.moveBonus || 0) - (u.slowed > 0 ? 1 : 0) - used);
  }
  function freeStep(u) { return u.cardId === 'windrunner' && !(S.st.turn && S.st.turn.local && S.st.turn.pid === S.st.you && S.st.turn.local.wrFreeUsed) ? 1 : 0; }
  function reach(u) { // ช่องที่เดินถึง (เส้นทางตาม R-7-14)
    const max = stepsLeft(u), out = new Map(); if (!max) return out;
    const en = me().energy + freeStep(u);
    const seen = new Map([[key(...u.pos), 0]]); const q = [u.pos];
    while (q.length) {
      const c = q.shift(); const d = seen.get(key(...c)); if (d >= max) continue;
      for (const n of HEX.neighbors(c)) { const k = key(...n); if (seen.has(k) || !passable(n)) continue; seen.set(k, d + 1); q.push(n); if (!occAt(k) && d + 1 <= en) out.set(k, d + 1); }
    }
    return out;
  }
  function actionUsed(u) { const t = S.st.turn; return !!(t && t.local && t.pid === S.st.you && t.local.actionUsed[u.uid]); }
  function rayFirst(from, dir, minR, maxR) {
    let c = from;
    for (let r = 1; r <= maxR; r++) {
      c = HEX.add(c, HEX.DIRS[dir]); const k = key(...c);
      if (!onBoard(c) || blocked(k)) return null; const oc = occAt(k); if (!oc) continue; if (r < minR) continue;
      return oc;
    }
    return null;
  }
  function attackTargets(u) { // เป้าที่โจมตีได้ของหน่วยที่เลือก
    const out = new Map(); if (actionUsed(u)) return out;
    const en = me().energy;
    if (u.kind === 'hero' || u.cardId === 'guardian' || u.cardId === 'nightblade') {
      if (en < 1) return out;
      for (const n of HEX.neighbors(u.pos)) { const oc = occAt(key(...n)); if (isEnemyObj(oc) && !oc.o.protected) out.set(key(...n), { kind: 'melee', oc }); }
    } else if (u.cardId === 'ranger' && en >= u.cost) {
      for (let d = 0; d < 6; d++) { const oc = rayFirst(u.pos, d, 1, 4); if (isEnemyObj(oc) && !oc.o.protected) out.set(key(...oc.o.pos), { kind: 'shoot', oc, dir: d }); }
    } else if (u.cardId === 'mage' && en >= u.cost) {
      for (const oc of [...unitsAll().map(o => ({ type: 'unit', o })), ...neutralsAll().map(o => ({ type: 'neutral', o }))])
        if (isEnemyObj(oc) && !oc.o.protected && dist(oc.o.pos, u.pos) >= 2 && dist(oc.o.pos, u.pos) <= 4) out.set(key(...oc.o.pos), { kind: 'cast', oc });
    } else if (u.cardId === 'priest' && en >= u.cost) {
      for (const v of unitsAll()) if (allied(S.st.you, v.owner) && v.hp < v.maxHp && dist(v.pos, u.pos) <= 3) out.set(key(...v.pos), { kind: 'heal', oc: { type: 'unit', o: v } });
    }
    return out;
  }
  function triangles(u, cell) { return HEX.trianglesAt(cell).filter(t => t.every(c => onBoard(c) && dist(c, u.pos) >= 2 && dist(c, u.pos) <= 4)); }
  function hero() { return (S.st.units || []).find(u => u.owner === S.st.you && u.kind === 'hero'); }
  function flagPos() { return S.st.flag ? S.st.flag.pos : [0, 0]; }

  // ---------- aim (โหมดเล็งพลัง/กับดัก) ----------
  function aimCells() {
    const a = S.ui.aim; if (!a) return new Map(); const out = new Map(); const h = hero();
    if (a === 'trap') { const u = selUnit(); for (const n of HEX.neighbors(u.pos)) if (emptyCell(n)) out.set(key(...n), 1); }
    if (a === 'blinker') for (const c of HEX.cells(S.st.R)) if (emptyCell(c) && dist(c, h.pos) <= 3 && dist(c, flagPos()) >= 2) out.set(key(...c), 1);
    if (a === 'switcher') for (const v of unitsAll()) if (v.uid !== h.uid && dist(v.pos, h.pos) <= 2 && S.st.flag.holder !== v.uid) out.set(key(...v.pos), 1);
    if (a === 'hexbinder') for (const v of unitsAll()) if (!allied(S.st.you, v.owner) && dist(v.pos, h.pos) <= 3) out.set(key(...v.pos), 1);
    if (a === 'architect') for (const c of HEX.cells(S.st.R)) if (wallOptions(c).length) out.set(key(...c), 1);
    if (a === 'soulkeeper' && S.ui.revive) for (const n of HEX.neighbors(h.pos)) if (emptyCell(n)) out.set(key(...n), 1);
    if (a === 'hunter_shot') for (let d = 0; d < 6; d++) { const oc = rayFirst(h.pos, d, 1, 3); if (isEnemyObj(oc) && !oc.o.protected) out.set(key(...oc.o.pos), d); }
    return out;
  }
  function wallOptions(c) {
    const h = hero(); const bases = S.st.players.filter(p => !p.left).map(p => HEX.baseOf(p.side, S.st.R));
    const zones = new Set(); S.st.players.filter(p => !p.left).forEach(p => HEX.startZone(p.side, S.st.R).forEach(z => zones.add(key(...z))));
    const ok = (x) => emptyCell(x) && dist(x, h.pos) <= 3 && key(...x) !== key(...flagPos()) && !bases.some(b => dist(b, x) <= 1) && !zones.has(key(...x));
    const out = [];
    for (let d = 0; d < 6; d++) { const l = [c, HEX.add(c, HEX.DIRS[d]), HEX.add(HEX.add(c, HEX.DIRS[d]), HEX.DIRS[d])]; if (l.every(ok)) out.push(l); }
    return out;
  }
  const selUnit = () => S.ui.sel && (S.st.units || []).find(u => u.uid === S.ui.sel && u.alive && u.pos);

  // ---------- การแตะกระดาน (R-10-32) ----------
  function tapCell(c) {
    const st = S.st; if (!st) return;
    if (st.phase === 'PLACING') return tapPlace(c);
    if (st.phase !== 'PLAYING') return;
    const k = key(...c), oc = occAt(k), ui = S.ui, u = selUnit();
    if (ui.aim) {
      const m = aimCells(); if (!m.has(k)) { ui.aim = null; ui.prev = null; ui.revive = null; return render(); }
      if (ui.aim === 'architect') { const opts = wallOptions(c); if (ui.prev && ui.prev.kind === 'wall' && key(...ui.prev.cells[0]) === k) ui.line = (ui.line + 1) % opts.length; else ui.line = 0; ui.prev = { kind: 'wall', cells: opts[ui.line] }; }
      else if (ui.aim === 'trap') ui.prev = { kind: 'trap', cell: c };
      else if (ui.aim === 'hunter_shot') ui.prev = { kind: 'hunter_shot', dir: m.get(k), cell: c };
      else if (ui.aim === 'blinker' || ui.aim === 'soulkeeper') ui.prev = { kind: 'power', to: c, cell: c };
      else ui.prev = { kind: 'power', target: oc.o.uid, cell: c };
      return render();
    }
    if (oc && oc.type === 'unit' && oc.o.owner === st.you) {
      if (u && u.uid !== oc.o.uid && u.cardId === 'priest') { const t = attackTargets(u).get(k); if (t) { ui.prev = { kind: 'heal', target: oc.o.uid, cell: c }; return render(); } }
      if (u && u.uid === oc.o.uid) { S.ui = freshUi(); return render(); }
      S.ui = freshUi(); S.ui.sel = oc.o.uid; return render();
    }
    if (oc && u) {
      const t = attackTargets(u).get(k);
      if (t) {
        if (t.kind === 'melee') ui.prev = { kind: 'melee', target: oc.type === 'neutral' ? { nid: oc.o.nid } : oc.o.uid, cell: c };
        else if (t.kind === 'shoot') ui.prev = { kind: 'shoot', dir: t.dir, cell: c };
        else if (t.kind === 'cast') { const tr = triangles(u, c); if (ui.prev && ui.prev.kind === 'cast' && ui.prev.anchor === k) ui.tri = (ui.tri + 1) % tr.length; else ui.tri = 0; ui.prev = { kind: 'cast', anchor: k, cells: tr[ui.tri], cell: c }; }
        else if (t.kind === 'heal') ui.prev = { kind: 'heal', target: oc.o.uid, cell: c };
        if (ui.prev && ui.prev.kind === 'melee' && u.kind === 'hero') ui.dmg = Math.max(1, Math.min(3, oc.o.hp + (oc.o.armor || 0), me().energy));
        return render();
      }
    }
    if (oc) { S.ui.inspect = oc; S.ui.prev = null; return render(); }
    if (u && u.owner === st.you) {
      const r = reach(u);
      if (r.has(k)) { const p = HEX.path(u.pos, c, passable); S.ui.prev = { kind: 'move', to: c, path: p, cost: Math.max(0, p.length - freeStep(u)), cell: c }; return render(); }
      if (u.cardId === 'mage') { const tr = triangles(u, c); if (tr.length && attackTargets(u).size) { /* ไม่มีเป้า = ไม่ร่าย */ } }
    }
    S.ui = freshUi(); render();
  }
  function commit() {
    const p = S.ui.prev, u = selUnit(); if (!p || !myTurn()) return;
    const done = (res) => { S.ui.prev = null; S.ui.aim = null; S.ui.revive = null; if (res && res.ok && p.kind !== 'move' && u) { const cu = (S.st.units || []).find(x => x.uid === u.uid); if (cu && actionUsed(cu)) autoNext(u.uid); else S.pendingNext = u.uid; } render(); };
    if (p.kind === 'move') act('move', { uid: u.uid, to: p.to }, done);
    else if (p.kind === 'melee') act('melee', { uid: u.uid, target: p.target, dmg: u.kind === 'hero' ? S.ui.dmg : undefined }, done);
    else if (p.kind === 'shoot') act('shoot', { uid: u.uid, dir: p.dir }, done);
    else if (p.kind === 'cast') act('cast', { uid: u.uid, cells: p.cells }, done);
    else if (p.kind === 'heal') act('heal', { uid: u.uid, target: p.target }, done);
    else if (p.kind === 'trap') act('trap', { uid: u.uid, cell: p.cell }, done);
    else if (p.kind === 'wall') act('power', { cells: p.cells }, done);
    else if (p.kind === 'hunter_shot') act('hunter_shot', { dir: p.dir }, done);
    else if (p.kind === 'power') act('power', p.target ? { target: p.target } : { to: p.to, unitId: S.ui.revive || undefined }, done);
  }
  function autoNext(uid) { // U-10: ตัวนี้ทำ action แล้ว → เลือกตัวถัดไปที่ยังไม่ได้ทำ
    if (!myTurn()) return; const list = rosterUnits().filter(u => u.alive && u.pos);
    const cur = list.find(u => u.uid === uid); if (cur && !actionUsed(cur)) return;
    const i = list.findIndex(u => u.uid === uid); const order = list.slice(i + 1).concat(list.slice(0, Math.max(0, i)));
    const nx = order.find(u => !actionUsed(u)); if (!nx || me().energy <= 0) return;
    S.ui = freshUi(); S.ui.sel = nx.uid; centerOn(nx.pos);
  }
  function validatePlan(prev) { // R-10-34
    if (!S.st || S.st.phase !== 'PLAYING' || !S.ui.prev || S.ui.prev.kind !== 'move') return;
    cacheBoard(); const u = selUnit();
    if (!u || !reach(u).has(key(...S.ui.prev.to))) { S.ui.prev = null; if (prev) toast('แผนเดินใช้ไม่ได้แล้ว'); }
    else { const p = HEX.path(u.pos, S.ui.prev.to, passable); S.ui.prev.path = p; S.ui.prev.cost = Math.max(0, p.length - freeStep(u)); }
  }

  // ---------- fx (R-10-04, R-10-35) ----------
  const FX_TOAST = { flag_pick: 'เก็บธงแล้ว!', flag_drop: 'ธงตก!', boss_dead: 'Core Guardian ล้มแล้ว! ธงเก็บได้ตั้งแต่เทิร์นถัดไป', trap: 'กับดักทำงาน!' };
  function onFx(prev, st) {
    const list = st.fx || []; const fresh = list.filter(e => e.seq > S.lastFx);
    if (!prev) { S.lastFx = list.length ? list[list.length - 1].seq : 0; return; }
    S.floats = (S.floats || []).filter(f => f.until > Date.now());
    for (const e of fresh) {
      if (e.t === 'dmg' && e.cell) S.floats.push({ id: 'f' + e.seq, cell: e.cell, text: '−' + e.amount, color: '#ff4d6d', until: Date.now() + 1200 });
      if (e.t === 'heal' && e.cell) S.floats.push({ id: 'f' + e.seq, cell: e.cell, text: '+' + e.amount, color: '#2dc653', until: Date.now() + 1200 });
      if (e.t === 'notice') toast(e.text);
      if (FX_TOAST[e.t]) toast(FX_TOAST[e.t]);
      if (e.t === 'sd') toast('Sudden Death ช่วงที่ ' + e.phase + '!', 2200);
      if (e.t === 'neutral_start') { S.neutralShow = Date.now() + 1500; }
      if (e.t === 'dice' && e.pid === st.you) { try { navigator.vibrate && navigator.vibrate(80); } catch (x) { /* ignore */ } }
    }
    logFx(prev, st, fresh);
    if (fresh.length) { S.lastFx = fresh[fresh.length - 1].seq; S._pendingFx = { prev, fresh }; setTimeout(render, 1300); }
  }

  // ---------- render ----------
  function render() {
    const keepScroll = $app.querySelector('.page'); const sc = keepScroll ? keepScroll.scrollTop : 0;
    const focus = document.activeElement && document.activeElement.id; const val = focus && document.activeElement.value;
    let html = '';
    const st = S.st;
    if (!st) html = homeView();
    else if (st.phase === 'LOBBY') html = lobbyView();
    else if (st.phase === 'ORDER') html = orderView();
    else if (st.phase === 'HERO_PICK') html = heroPickView();
    else if (st.phase === 'CLASS_PICK') html = classPickView();
    else if (st.phase === 'PLACING' || st.phase === 'PLAYING') html = gameView();
    else if (st.phase === 'GAME_OVER') html = overView();
    html += `<button class="book-btn" data-act="book" aria-label="หนังสือกติกา">📖</button>`;
    if (S.book) html += bookView();
    if (S.pop) html += popView();
    if (S.toast) html += `<div class="toast">${esc(S.toast)}</div>`;
    morph($app, html);
    hydrateCards($app);
    const pg = $app.querySelector('.page'); if (pg && pg.scrollTop !== sc) pg.scrollTop = sc;
    if (focus && document.activeElement && document.activeElement.id !== focus) { const el = document.getElementById(focus); if (el) { el.focus(); if (val != null && el.value !== val) el.value = val; } }
    bindBoard();
    if (S._pendingFx) { const f = S._pendingFx; S._pendingFx = null; animateFx(f.prev, f.fresh); }
    animFrame(performance.now()); // วางท่าตัวละครทันที ไม่รอเฟรมถัดไป
    afterRender();
    tick();
  }

  function homeView() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !isStandalone();
    let h = `<div class="page"><h1>Heroes of the Hex</h1><div class="muted">แย่งธงบนกระดานหกเหลี่ยม 2–6 คน</div>`;
    h += `<div class="card namecard${S.nameErr ? ' bad' : ''}" data-k="namecard"><label class="muted" for="nm">ชื่อของคุณ</label><div class="row"><input id="nm" maxlength="16" value="${esc(S.name)}" placeholder="ชื่อเล่น" style="flex:1"${S.nameErr ? ' aria-invalid="true"' : ''}></div>${S.nameErr ? '<div class="nameerr">⚠ ตั้งชื่อก่อนเข้าห้อง</div>' : ''}</div>`;
    if (S.installEvt && !isStandalone()) h += `<div class="install"><span>ติดตั้ง Hex Heroes ลงหน้าจอโฮม</span><button class="pri" data-act="install">ติดตั้ง Hex Heroes</button></div>`;
    else if (ios && !S.hideIos) h += `<div class="install"><span>เล่นเต็มจอ: กด แชร์ → เพิ่มไปยังหน้าจอโฮม</span><button class="ghost" data-act="hideios">ปิด</button></div>`;
    if (S.invite) h += `<div class="card"><b>คำเชิญเข้าห้อง #${esc(S.invite.code)}</b><div class="muted">${esc(S.invite.room ? S.invite.room.name : '')}</div><div class="row" style="margin-top:8px"><button class="pri" data-act="join" data-code="${esc(S.invite.code)}" data-pw="${esc(S.invite.pw || '')}">เข้าร่วม</button><button class="ghost" data-act="noinvite">ปิด</button></div></div>`;
    h += `<div class="row" style="margin:8px 0"><button class="pri" data-act="create-open">สร้างห้อง</button><button class="ghost" data-act="find-open">ค้นหาห้อง</button></div>`;
    if (S.create) h += `<div class="card"><h2>สร้างห้อง</h2><input id="rn" maxlength="20" placeholder="ชื่อห้อง (ไม่ใส่ก็ได้)" style="width:100%" value="${esc(S.createName || '')}"><div class="row" style="margin-top:8px"><label><input type="checkbox" id="rp" ${S.createPriv ? 'checked' : ''}> ห้องส่วนตัว</label>${S.createPriv ? `<input id="rpw" inputmode="numeric" maxlength="4" value="${esc(S.createPw)}" style="width:90px">` : ''}</div><div class="row" style="margin-top:8px"><button class="pri" data-act="create">สร้าง</button><button class="ghost" data-act="create-close">ยกเลิก</button></div></div>`;
    if (S.findOpen) h += `<div class="card"><div class="row"><input id="fc" inputmode="numeric" maxlength="4" placeholder="รหัสห้อง 4 หลัก" style="flex:1"><button data-act="find">ค้นหา</button></div>${S.found === false ? '<div class="err">ไม่พบห้องนี้</div>' : ''}${S.found ? roomCard(S.found) : ''}</div>`;
    h += `<div class="err">${esc(S.err)}</div><h2>ห้องทั้งหมด</h2>`;
    if (!S.rooms.length) h += `<div class="muted">ยังไม่มีห้อง สร้างห้องแรกได้เลย</div>`;
    for (const r of S.rooms) h += roomCard(r);
    return h + '</div>';
  }
  function roomCard(r) {
    const open = r.status === 'open';
    return `<div class="card room ${open ? '' : 'dim'}"><div><div><b>${esc(r.name)}</b> ${r.private ? '🔒' : ''} <span class="muted">#${esc(r.code)}</span></div><div class="muted">${esc(r.host)}</div>
      <div class="tags"><span class="tag">${r.count}/${r.max} คน</span><span class="tag">${r.mode === 'team' ? 'ทีม' : 'เดี่ยว'}</span>${open ? '' : `<span class="tag">${r.status === 'full' ? 'เต็ม' : 'กำลังเล่น'}</span>`}</div></div>
      ${open ? `<button class="pri" data-act="join" data-code="${esc(r.code)}" data-private="${r.private ? 1 : 0}">เข้าร่วม</button>` : ''}</div>`;
  }
  function lobbyView() {
    const st = S.st, host = st.hostPid === st.you, link = location.origin + '/?room=' + st.code + (st.meta.private ? '&pw=' + st.meta.password : '');
    let h = `<div class="page"><h1>${esc(st.meta.name)}</h1><div class="row"><span class="tag">#${esc(st.code)}</span>${st.meta.private ? `<span class="tag">🔒 ${esc(st.meta.password)}</span>` : ''}<button class="ghost" data-act="copy" data-link="${esc(link)}">คัดลอกลิงก์เชิญ</button></div>`;
    h += `<div class="card"><h2>ผู้เล่น ${st.players.length}/6</h2>`;
    for (const p of st.players) h += `<div class="pl"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.pid === st.hostPid ? ' 👑' : ''}${p.pid === st.you ? ' <span class="muted">(คุณ)</span>' : ''}${p.connected ? '' : ' <span class="muted">หลุด</span>'}</div>`;
    h += `</div><div class="card"><h2>ตั้งค่า</h2>`;
    if (host) {
      h += `<div class="row"><label>โหมด</label><select id="mode" data-change="mode"><option value="ffa" ${st.settings.mode === 'ffa' ? 'selected' : ''}>เดี่ยว</option><option value="team" ${st.settings.mode === 'team' ? 'selected' : ''}>ทีม (4 หรือ 6 คน)</option></select></div>
      <div class="row" style="margin-top:8px"><input id="rname" maxlength="20" value="${esc(st.meta.name)}" style="flex:1"><button data-act="rename">เปลี่ยนชื่อห้อง</button></div>
      <div class="row" style="margin-top:8px"><label><input type="checkbox" data-change="priv" ${st.meta.private ? 'checked' : ''}> ห้องส่วนตัว</label>${st.meta.private ? `<input id="rpw2" inputmode="numeric" maxlength="4" value="${esc(st.meta.password)}" style="width:90px"><button data-act="setpw">บันทึก</button>` : ''}</div>`;
    } else h += `<div class="muted">โหมด: ${st.settings.mode === 'team' ? 'ทีม' : 'เดี่ยว'}</div>`;
    h += `</div>`;
    const n = st.players.filter(p => p.connected).length; let why = '';
    if (n < 2) why = 'ต้องมีอย่างน้อย 2 คน'; else if (st.settings.mode === 'team' && n !== 4 && n !== 6) why = 'โหมดทีมต้องมี 4 หรือ 6 คน';
    if (host) h += `<button class="pri" data-act="start" ${why ? 'disabled' : ''} style="width:100%">เริ่มเกม</button><div class="muted">${esc(why)}</div>`;
    else h += `<div class="muted">รอหัวห้องกดเริ่ม</div>`;
    h += `<div style="margin-top:14px"><button class="ghost" data-act="leave">ออกจากห้อง</button></div></div>`;
    return h;
  }
  function orderView() {
    const st = S.st; let h = `<div class="page"><h1>ทอยลำดับเล่น</h1>`;
    st.order.forEach((pid, i) => { const p = player(pid); h += `<div class="pl"><b>${i + 1}.</b><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.team ? ` <span class="tag">ทีม ${p.team}</span>` : ''}<span class="muted" style="margin-left:auto">🎲 ${(p.roll || []).join(' → ')}</span></div>`; });
    return h + `<div class="muted" style="margin-top:10px">คนเล่นท้ายสุดได้เลือกฮีโร่ก่อน</div></div>`;
  }
  function timerText() { if (!S.st || !S.st.deadline) return ''; const s = Math.max(0, Math.ceil((S.st.deadline - now()) / 1000)); return s + ' วิ'; }
  function heroPickView() {
    const st = S.st, turn = st.pick && st.pick.pid === st.you, who = player(st.pick.pid);
    const taken = {}; st.players.forEach(p => { if (p.heroId) taken[p.heroId] = p; });
    let h = `<div class="page"><h1>เลือกฮีโร่</h1><div class="row"><span class="dot" style="background:${who ? who.color : '#999'}"></span>${turn ? '<b>ตาคุณเลือก</b>' : 'รอ ' + esc(who ? who.name : '') + ' เลือก'}<span class="timer" data-timer>${timerText()}</span></div><div class="grid g5" style="margin-top:10px">`;
    for (const id of HERO_IDS) { const t = taken[id]; h += `<div class="pick ${t ? 'taken' : ''}" data-act="pophero" data-id="${id}"><div data-card="${id}" data-mode="thumb"></div>${t ? `<div class="who" style="background:${t.color}">${esc(t.name)}</div>` : ''}</div>`; }
    return h + `</div><div class="muted" style="margin-top:8px">แตะการ์ดเพื่อดูเต็มใบ</div></div>`;
  }
  function classPickView() {
    const st = S.st, m = me(); const conf = m.classConfirmed;
    let h = `<div class="page"><h1>เลือกคลาส ${S.classSel.length}/4</h1><div class="row"><span class="timer" data-timer>${timerText()}</span><span class="muted">${st.players.filter(p => !p.left).map(p => esc(p.name) + (p.classConfirmed ? ' ✓' : '')).join(' · ')}</span></div><div class="grid g3" style="margin-top:10px">`;
    for (const id of CLASS_IDS) h += `<div class="pick ${S.classSel.includes(id) ? 'sel' : ''}" data-act="toggleclass" data-id="${id}" data-hold="${id}"><div data-card="${id}" data-mode="thumb"></div></div>`;
    h += `</div><div class="row" style="margin-top:10px"><button class="pri" data-act="confirmclass" ${S.classSel.length !== 4 || conf ? 'disabled' : ''}>${conf ? 'ยืนยันแล้ว' : 'ยืนยัน'}</button><span class="muted">กดค้างเพื่อดูการ์ดเต็มใบ</span></div></div>`;
    return h;
  }

  // ---------- กระดาน (SVG) ----------
  // ---------- กระดาน 2.5D แบบ C (D-21, D-22, D-23) ----------
  const SQ3 = Math.sqrt(3), K = 0.54, TH = 0.42; // มุมเอียง · ความหนาแผ่นหิน
  // [ใหม่ D-25] หมุนกระดานทีละ 60° ให้ฐานของตัวเองอยู่ด้านล่างเสมอ (แค่ภาพ พิกัดจริงไม่เปลี่ยน)
  const rot1 = (c) => [-c[1], c[0] + c[1]], unrot1 = (c) => [c[0] + c[1], -c[0]];
  const rotN = (c, n) => { for (let i = 0; i < n; i++) c = rot1(c); return c; };
  const unrotN = (c, n) => { for (let i = 0; i < n; i++) c = unrot1(c); return c; };
  const Praw = (c) => [SQ3 * (c[0] + c[1] / 2), 1.5 * c[1] * K];
  const P = (c) => Praw(rotN(c, S.rotN || 0));
  function viewRot() {
    const st = S.st, m = st && (st.players || []).find(p => p.pid === st.you);
    if (!m || m.side == null) return 0;
    const b = HEX.baseOf(m.side, st.R); let best = 0, bs = -Infinity;
    for (let n = 0; n < 6; n++) { const [x, y] = Praw(rotN(b, n)); const sc = y * 10 - Math.abs(x); if (sc > bs) { bs = sc; best = n; } }
    return best;
  }
  const hexPts = (c, s = 0.98, dy = 0) => { const [x, y] = P(c); let o = ''; for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); o += (x + s * Math.cos(a)).toFixed(3) + ',' + (y + dy + s * Math.sin(a) * K).toFixed(3) + ' '; } return o; };
  const sidePts = (c) => { const [x, y] = P(c); const a = (deg) => [x + 0.98 * Math.cos(deg * Math.PI / 180), y + 0.98 * Math.sin(deg * Math.PI / 180) * K];
    const pts = [a(150), a(90), a(30)]; return pts.concat(pts.slice().reverse().map(p => [p[0], p[1] + TH])).map(p => p[0].toFixed(3) + ',' + p[1].toFixed(3)).join(' '); };
  const PAL = { grass: ['#B7A889', '#93856A', '#7A6E57'], stone: ['#D9CFC1', '#ADA393', '#938979'], water: ['#6C7FD8', '#4E5FB0', '#3F4E94'], rock: ['#A0927A', '#7F735E', '#6A604E'] };
  function terrain(c) { // ลายพื้นเท่านั้น ไม่มีผลกับกติกา (D-21)
    if (dist(c, [0, 0]) <= 1) return 'stone';
    const h = (((c[0] + 50) * 73856093) ^ ((c[1] + 50) * 19349663)) >>> 0;
    if (dist(c, [0, 0]) > 2 && h % 13 === 0) return 'water';
    if (h % 7 === 1) return 'rock';
    return 'grass';
  }
  function bounds() { const R = S.st.R; const top = -1.5 * R * K - K - 2.0, bot = 1.5 * R * K + K + TH + 0.3; return { W: SQ3 * (2 * R + 1), top, bot, H: bot - top }; }
  function viewBox() {
    const b = bounds(), z = S.zoom; const w = b.W / z, h = b.H / z; const maxX = (b.W - w) / 2, maxY = (b.H - h) / 2;
    S.pan[0] = Math.max(-maxX, Math.min(maxX, S.pan[0])); S.pan[1] = Math.max(-maxY, Math.min(maxY, S.pan[1]));
    const cy = (b.top + b.bot) / 2; return [-w / 2 + S.pan[0], cy - h / 2 + S.pan[1], w, h];
  }
  const tokenUrl = (id) => `/cards/token/${encodeURIComponent(id)}.webp`;
  function boardSvg() {
    const st = S.st; cacheBoard(); S.rotN = viewRot();
    const placing = st.phase === 'PLACING';
    const zoneOf = new Map(), baseOf = new Map();
    for (const p of st.players) if (!p.left && p.side != null) { HEX.startZone(p.side, st.R).forEach(c => zoneOf.set(key(...c), p.color)); baseOf.set(key(...HEX.baseOf(p.side, st.R)), p); }
    const u = !placing && selUnit(); const ui = S.ui;
    const reachM = u && u.owner === st.you && !ui.aim ? reach(u) : new Map();
    const tgt = u && u.owner === st.you && !ui.aim ? attackTargets(u) : new Map();
    const aim = ui.aim ? aimCells() : new Map();
    const prevCells = new Set(); if (ui.prev) { (ui.prev.cells || []).forEach(c => prevCells.add(key(...c))); if (ui.prev.cell) prevCells.add(key(...ui.prev.cell)); }
    const shrink = new Set((st.shrink || []).map(c => key(...c)));
    const loss = !placing ? predictLoss() : new Map();
    const sdSoon = st.sd && st.round >= st.sd[1] - 2;
    const myZone = placing && st.zone ? new Set(st.zone.map(z => key(...z))) : null;
    let g = '';
    const all = HEX.cells(st.R).sort((a, b) => P(a)[1] - P(b)[1] || P(a)[0] - P(b)[0]);
    for (const c of all) { // แผ่นพื้น
      const k = key(...c);
      if (S._closed.has(k)) { g += `<polygon points="${hexPts(c, 0.98, TH)}" fill="#120a1f" stroke="#0a0512" stroke-width="0.04"/>`; continue; }
      const t = terrain(c); let [top, side, dark] = PAL[t];
      if (reachM.has(k)) top = '#F2E2B0';
      if (aim.has(k)) top = '#FFD08A';
      if (myZone && myZone.has(k)) top = '#E8D8F8';
      g += `<polygon points="${sidePts(c)}" fill="${side}" stroke="${dark}" stroke-width="0.03"/>`;
      g += `<polygon points="${hexPts(c)}" fill="${top}" stroke="${prevCells.has(k) ? '#FF9F1C' : dark}" stroke-width="${prevCells.has(k) ? 0.12 : 0.03}"${sdSoon && shrink.has(k) ? ' stroke-dasharray="0.15 0.12"' : ''}/>`;
      if (zoneOf.has(k) && !myZone) g += `<polygon points="${hexPts(c, 0.9)}" fill="${zoneOf.get(k)}" opacity="0.22"/>`;
      const [x, y] = P(c);
      if (t === 'rock') g += `<ellipse cx="${(x - 0.2).toFixed(2)}" cy="${(y - 0.05).toFixed(2)}" rx="0.22" ry="0.12" fill="#7d7468" stroke="#5c554b" stroke-width="0.03"/>`;
      if (t === 'grass' && ((c[0] + c[1]) % 3 + 3) % 3 === 0) g += `<path d="M${(x - 0.25).toFixed(2)},${(y + 0.08).toFixed(2)} l0.1,-0.25 l0.1,0.25 M${(x + 0.12).toFixed(2)},${(y + 0.12).toFixed(2)} l0.1,-0.2 l0.06,0.2" stroke="${dark}" stroke-width="0.04" fill="none"/>`;
    }
    if (st.plantRadius) for (const p of st.players) if (!p.left && allied(st.you, p.pid)) { const b = HEX.baseOf(p.side, st.R); for (const c of HEX.cells(st.R)) if (dist(c, b) === st.plantRadius) g += `<polygon points="${hexPts(c, 0.8)}" fill="none" stroke="#FF9F1C" stroke-width="0.07" stroke-dasharray="0.2 0.15"/>`; }
    if (S.threat && !placing) for (const k of threatCells()) { const c = HEX.parse(k); g += `<polygon points="${hexPts(c, 0.9)}" fill="#ff2e4d" opacity="0.28"/>`; }
    for (const t of st.traps || []) { const [x, y] = P(t.cell); g += `<ellipse cx="${x}" cy="${y}" rx="0.45" ry="0.24" fill="#9B5DE5" opacity="0.75" stroke="#E0C3FC" stroke-width="0.05"/><path d="M${x - 0.25},${y} l0.1,-0.18 l0.1,0.18 l0.1,-0.18 l0.1,0.18" stroke="#fff" stroke-width="0.04" fill="none"/>`; }
    if (ui.prev && ui.prev.kind === 'move' && ui.prev.path && u) {
      const pts = [u.pos].concat(ui.prev.path).map(c => P(c).map(v => v.toFixed(3)).join(',')).join(' ');
      g += `<polyline points="${pts}" fill="none" stroke="#FF9F1C" stroke-width="0.16" stroke-linecap="round" stroke-linejoin="round"${myTurn() ? '' : ' stroke-dasharray="0.3 0.2" opacity="0.7"'}/>`;
    }
    // สิ่งที่ยืนบนกระดาน เรียงหลังไปหน้า
    const ents = [];
    for (const [k, p] of baseOf) { const c = HEX.parse(k); ents.push({ y: P(c)[1] - 0.01, svg: (() => { const [x, y] = P(c); return `<path d="M${x - 0.35},${y} v-1.1 l0.6,0.2 l-0.6,0.2" fill="${p.color}" stroke="#240046" stroke-width="0.05"/>`; })() }); }
    for (const w of st.walls || []) { const [x, y] = P(w.cell); ents.push({ y, svg: `<polygon points="${hexPts(w.cell, 0.85, -0.7)}" fill="#8D99AE" stroke="#240046" stroke-width="0.05"/><polygon points="${(() => { const a = (d, dy) => [x + 0.85 * Math.cos(d * Math.PI / 180), y + 0.85 * Math.sin(d * Math.PI / 180) * K + dy]; const t = [a(150, -0.7), a(90, -0.7), a(30, -0.7)]; return t.concat(t.slice().reverse().map(p => [p[0], p[1] + 0.7])).map(p => p.join(',')).join(' '); })()}" fill="#5C6878" stroke="#240046" stroke-width="0.05"/>` }); }
    if (st.flag && !st.flag.holder && !st.flag.bossAlive) { const [x, y] = P(st.flag.pos); ents.push({ y: y + 0.01, svg: `<path d="M${x - 0.1},${y} v-1.4 l0.8,0.28 l-0.8,0.28" fill="#FF9F1C" stroke="#240046" stroke-width="0.06"/>` }); }
    const tok = (o, isUnit) => {
      const [x, y] = P(o.pos); const k = key(...o.pos); const id = o.uid || o.nid; const boss = o.cardId === 'core-guardian';
      const team = isUnit ? (player(o.owner) || {}).color || '#fff' : '#9e9e9e';
      const sc = boss ? 1.45 : 1; const sel = S.ui.sel === o.uid;
      let s = `<g data-ent="${id}" data-rig="${o.cardId}" data-x="${x.toFixed(3)}" data-y="${y.toFixed(3)}" transform="translate(${x.toFixed(3)},${y.toFixed(3)})"><g class="ent-body" opacity="${o.stealth ? 0.4 : 1}">`;
      s += `<ellipse cx="0" cy="0.02" rx="${0.6 * sc}" ry="${0.24 * sc}" fill="rgba(0,0,0,0.35)" stroke="${isUnit ? team : 'none'}" stroke-width="0.09"/>`;
      if (sel) s += `<ellipse cx="0" cy="0.02" rx="0.78" ry="0.32" fill="none" stroke="#FF9F1C" stroke-width="0.12"/>`;
      if (tgt.has(k) || (ui.aim && aim.has(k))) s += `<ellipse cx="0" cy="0.02" rx="0.8" ry="0.34" fill="none" stroke="#ff4d6d" stroke-width="0.1"/>`;
      const w = 1.5 * sc, h = 1.875 * sc;
      s += RIG.svg(o.cardId, w, h); // ตัวละครแยกชิ้น ขยับแขนขาได้ (rig.js)
      // หลอดเลือดแบ่งช่อง (D-23)
      const mx = Math.max(1, o.maxHp), seg = Math.min(0.24, (boss ? 2.2 : 1.7) / mx), bw = seg * mx + 0.08, by = boss ? -h + 0.15 : isUnit ? -h + 0.3 : -0.8; // ครีปตัวเล็ก หลอดอยู่ต่ำลง
      s += `<rect x="${(-bw / 2).toFixed(3)}" y="${(by - 0.22).toFixed(3)}" width="${bw.toFixed(3)}" height="0.22" rx="0.05" fill="#240046"/>`;
      const ls = loss.get(id) || 0;
      for (let i = 0; i < mx; i++) s += `<rect${i < o.hp && i >= o.hp - ls ? ' class="lose"' : ''} x="${(-bw / 2 + 0.04 + i * seg).toFixed(3)}" y="${(by - 0.18).toFixed(3)}" width="${(seg - 0.04).toFixed(3)}" height="0.14" rx="0.03" fill="${i < o.hp ? (isUnit ? team : '#ff4d6d') : '#4a3a5e'}"/>`;
      if (loss.has(id) && ls === 0) s += `<text x="0" y="${(by - 0.32).toFixed(3)}" font-size="0.34" text-anchor="middle" fill="#fff" stroke="#240046" stroke-width="0.06" paint-order="stroke">กันได้</text>`;
      let icons = '';
      if (o.rooted) icons += '⛓'; if (o.slowed) icons += '🐌'; if (o.protected) icons += '✨';
      if (st.flag && st.flag.holder === o.uid) icons += '🚩' + (o.armor ? o.armor : '');
      if (isUnit && (st.shields || []).some(sh => { const g2 = (st.units || []).find(x2 => x2.uid === sh.uid); return g2 && g2.alive && g2.pos && g2.uid !== o.uid && allied(sh.pid, o.owner) && dist(g2.pos, o.pos) === 1; })) icons += '🛡';
      if (icons) s += `<text x="0" y="${(by - 0.3).toFixed(3)}" font-size="0.38" text-anchor="middle">${icons}</text>`;
      if (isUnit) { const p = player(o.owner); s += `<circle cx="0.62" cy="-0.25" r="0.2" fill="${team}" stroke="#240046" stroke-width="0.04"/><text x="0.62" y="-0.17" font-size="0.24" text-anchor="middle" fill="#fff" font-family="Kanit">${esc((p ? p.name : '?').slice(0, 1))}</text>`; }
      return s + '</g></g>';
    };
    for (const n of st.neutrals || []) if (n.alive && n.pos) ents.push({ y: P(n.pos)[1], svg: tok(n, false) });
    for (const x of (st.units || [])) if (x.alive && x.pos) ents.push({ y: P(x.pos)[1], svg: tok(x, true) });
    ents.sort((a, b) => a.y - b.y); g += ents.map(e => e.svg).join('');
    if (ui.prev && ui.prev.kind === 'move' && ui.prev.to) { const [x, y] = P(ui.prev.to); g += `<text x="${x}" y="${y + 0.15}" font-size="0.5" text-anchor="middle" fill="#fff" stroke="#240046" stroke-width="0.08" paint-order="stroke" font-family="Fredoka">−${ui.prev.cost}⚡</text>`; }
    for (const f of (S.floats || []).filter(f => f.until > Date.now() && f.cell)) { const [x, y] = P(f.cell); g += `<text class="float" data-k="${f.id}" x="${x}" y="${y - 2.2}" font-size="0.75" text-anchor="middle" fill="${f.color}" stroke="#fff" stroke-width="0.08" paint-order="stroke" font-family="Fredoka">${esc(f.text)}</text>`; }
    return `<svg id="board" viewBox="${viewBox().join(' ')}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="กระดาน">${g}<g id="ghostlayer" data-keep></g><g id="fxlayer" data-keep></g></svg>`;
  }

  // ---------- แอนิเมชัน (R-10-35) ----------
  S.anims = [];
  function addAnim(a) { a.t0 = (a.t0 || performance.now()); S.anims.push(a); }
  S.face = S.face || {}; // ทิศที่ตัวละครหัน (1 ขวา, -1 ซ้าย) บนจอ
  const Z0 = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 };
  function ghostEl(a) { // ตัวที่ตายแล้ว (หายจาก state) วาดค้างไว้เล่นท่าตาย
    if (a.el && a.el.isConnected) return a.el;
    const gl = document.getElementById('ghostlayer'); if (!gl) return null;
    const boss = a.cardId === 'core-guardian', sc = boss ? 1.45 : 1;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', `translate(${a.at[0].toFixed(3)},${a.at[1].toFixed(3)})`);
    g.innerHTML = RIG.svg(a.cardId, 1.5 * sc, 1.875 * sc); gl.appendChild(g); a.el = g; return g;
  }
  function animLoop(t) { animFrame(t); requestAnimationFrame(animLoop); }
  function animFrame(t) {
    const svg = document.getElementById('board'); const layer = svg && svg.querySelector('#fxlayer');
    const off = new Map(), acts = new Map(), ats = new Map(); let fx = '';
    S.anims = S.anims.filter(a => { const keep = t < a.t0 + a.dur + 30; if (!keep && a.el) a.el.remove(); return keep; });
    for (const a of S.anims) {
      const p = Math.max(0, Math.min(1, (t - a.t0) / a.dur));
      if (a.type === 'ghost') { const el = ghostEl(a); if (el) RIG.apply(el, a.cardId, t < a.t0 ? 'idle' : 'die', p, t, a.face || 1, 0); continue; }
      if (t < a.t0 && a.type !== 'move' && a.type !== 'at') continue;
      if (a.type === 'act') { if (!a.started) { a.started = true; if (a.face) S.face[a.id] = a.face; } acts.set(a.id, { name: a.name, p }); }
      else if (a.type === 'at') { if (t < a.t0 + a.dur) ats.set(a.id, a.cell); }
      else if (a.type === 'move') { // เดินทีละช่อง ก้าวขาจริง + เด้งเบาๆ (R-10-36)
        const pts = a.path.map(P); const end = pts[pts.length - 1]; const n = pts.length - 1;
        const f = t < a.t0 ? 0 : p * n; const i = Math.min(n - 1, Math.floor(f)); const fr = f - i;
        const hop = Math.sin(Math.PI * fr);
        const ax = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * fr, ay = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * fr - hop * 0.18;
        const ddx = pts[i + 1][0] - pts[i][0]; if (t >= a.t0 && !a.noFace && Math.abs(ddx) > 0.01) S.face[a.id] = Math.sign(ddx);
        off.set(a.id, { dx: ax - end[0], dy: ay - end[1], sx: 1, sy: 1, rot: 0 });
        if (t >= a.t0 && !acts.has(a.id) && !a.noWalk) acts.set(a.id, { name: 'walk', p: 0 });
      } else if (a.type === 'lunge') { const k2 = Math.sin(Math.PI * p) * 0.4; off.set(a.id, { dx: a.dx * k2, dy: a.dy * k2, sx: 1, sy: 1, rot: 0 }); }
      else if (a.type === 'proj') {
        const [x1, y1] = a.from, [x2, y2] = a.to; const x = x1 + (x2 - x1) * p, y = y1 + (y2 - y1) * p - Math.sin(Math.PI * p) * a.arc;
        if (a.fire) fx += `<circle cx="${x}" cy="${y}" r="0.28" fill="#FF8C1A" stroke="#FEE440" stroke-width="0.08"/>`;
        else if (a.arrow) { const x0 = x1 + (x2 - x1) * Math.max(0, p - 0.06), y0 = y1 + (y2 - y1) * Math.max(0, p - 0.06) - Math.sin(Math.PI * Math.max(0, p - 0.06)) * a.arc; fx += `<line x1="${x0}" y1="${y0}" x2="${x}" y2="${y}" stroke="#8D6E63" stroke-width="0.08" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="0.07" fill="#E0E7EF" stroke="#240046" stroke-width="0.03"/>`; }
        else fx += `<circle cx="${x}" cy="${y}" r="0.13" fill="#FFD60A" stroke="#240046" stroke-width="0.04"/>`;
      } else if (a.type === 'burst') { fx += `<ellipse cx="${a.at[0]}" cy="${a.at[1]}" rx="${0.3 + p * 1.1}" ry="${(0.3 + p * 1.1) * K}" fill="none" stroke="${a.color}" stroke-width="${0.16 * (1 - p)}" opacity="${1 - p}"/>`; }
    }
    if (svg) {
      svg.querySelectorAll('[data-ent]').forEach(el => {
        const id = el.dataset.ent; const o = off.get(id) || Z0;
        let dx = o.dx, dy = o.dy; const at = ats.get(id); if (at) { const q = P(at); dx = q[0] - +el.dataset.x; dy = q[1] - +el.dataset.y; }
        el.setAttribute('transform', `translate(${(+el.dataset.x + dx).toFixed(3)},${(+el.dataset.y + dy).toFixed(3)})`);
        const ac = acts.get(id);
        RIG.apply(el, el.dataset.rig, ac ? ac.name : 'idle', ac ? ac.p : 0, t, S.face[id] || 1, RIG.phase(id));
      });
      if (layer && layer._fx !== fx) { layer.innerHTML = fx; layer._fx = fx; }
    }
  }
  S.animOn = true; requestAnimationFrame(animLoop);
  function boardShake() { const bw = document.getElementById('bw'); if (!bw) return; bw.classList.remove('shake'); void bw.offsetWidth; bw.classList.add('shake'); }
  function animateFx(prev, fresh) {
    if (!S.st || !['PLAYING'].includes(S.st.phase)) return;
    const K0 = S.animMode === 'off' ? 0 : S.animMode === 'fast' ? 0.5 : 1; // U-15
    const base = performance.now(); let t = base;
    const SFX = { move: 'step', n_move: 'step', melee: 'hit', bite: 'hit', slime: 'hit', push: 'hit', shoot: 'shoot', hunter_shot: 'shoot', cast: 'boom', boss_fire: 'boom', heal: 'heal', flag_pick: 'flag', boss_dead: 'flag', death: 'die', blink: 'magic', swap: 'magic', stealth: 'magic', trap: 'hit', shield: 'magic', respawn: 'magic', revive: 'magic', wall: 'hit' };
    const n0 = S.anims.length;
    if (K0 === 0) { fresh.forEach(e => SFX[e.t] && sfx(SFX[e.t], 0)); return; }
    const cur = new Map(); const all0 = (prev && (prev.units || []).concat(prev.neutrals || [])) || [];
    const posOf = (id) => { const o = all0.find(x => (x.uid || x.nid) === id); return o && cur.has(id) ? Object.assign({}, o, { pos: cur.get(id) }) : o; };
    const cardOf = (id) => { const o = all0.find(x => (x.uid || x.nid) === id) || (S.st.units || []).concat(S.st.neutrals || []).find(x => (x.uid || x.nid) === id); return o ? o.cardId : null; };
    const faceTo = (from, to) => { if (!from || !to) return 0; const d = P(to)[0] - P(from)[0]; return Math.abs(d) < 0.01 ? 0 : Math.sign(d); };
    const act = (id, name, t0, face, dur) => { if (!id) return 0; const d = dur || RIG.DUR[name] || 500; addAnim({ type: 'act', id, name, t0, dur: d, face }); return d; };
    const healed = new Set();
    for (const e of fresh) {
      if (e.t === 'move' && e.path && e.path.length) { const o = posOf(e.uid); const path = (o && o.pos ? [o.pos] : []).concat(e.path); if (path.length > 1) { const run = cardOf(e.uid) === 'windrunner'; const d = (run ? 130 : 180) * (path.length - 1); addAnim({ type: 'move', id: e.uid, path, t0: t, dur: d }); t += d; } cur.set(e.uid, e.path[e.path.length - 1]); }
      else if (e.t === 'n_move') { addAnim({ type: 'move', id: e.nid, path: [e.from, e.to], t0: t, dur: 220 }); t += 220; }
      else if (e.t === 'push') { const n = posOf(e.nid); const d = act(e.nid, 'melee', t, faceTo(n && n.pos, e.from), 480); if (n && n.pos) { const a = P(n.pos), b = P(e.from); addAnim({ type: 'lunge', id: e.nid, dx: b[0] - a[0], dy: b[1] - a[1], t0: t + d * 0.4, dur: 240 }); }
        addAnim({ type: 'move', id: e.uid, path: [e.from, e.to], t0: t + d * 0.55, dur: 220, noWalk: true, noFace: true }); act(e.uid, 'hurt', t + d * 0.55); t += d * 0.55 + 220; }
      else if (e.t === 'blink') { act(e.uid, 'warp', t, 0, 560); addAnim({ type: 'at', id: e.uid, cell: e.from, t0: t, dur: 280 }); addAnim({ type: 'burst', at: P(e.from), color: '#9B5DE5', t0: t, dur: 350 }); addAnim({ type: 'burst', at: P(e.to), color: '#9B5DE5', t0: t + 280, dur: 350 }); t += 560; }
      else if (e.t === 'swap') { const d = act(e.uid, 'cast', t, faceTo(e.a, e.b), 600); addAnim({ type: 'move', id: e.uid, path: [e.a, e.b], t0: t + d * 0.45, dur: 300, noWalk: true, noFace: true }); addAnim({ type: 'move', id: e.other, path: [e.b, e.a], t0: t + d * 0.45, dur: 300, noWalk: true, noFace: true }); t += d * 0.45 + 300; }
      else if (e.t === 'melee' || e.t === 'bite' || e.t === 'slime') {
        const src = e.t === 'melee' ? e.uid : e.nid; const o = posOf(src); const to = e.cell || (posOf(e.uid) || {}).pos;
        const name = RIG.attackOf(cardOf(src)); const d = act(src, name, t, faceTo(o && o.pos, to), e.t === 'melee' ? 0 : 480);
        if (o && o.pos && to) { const a = P(o.pos), b = P(to); addAnim({ type: 'lunge', id: src, dx: b[0] - a[0], dy: b[1] - a[1], t0: t + d * 0.38, dur: 260 }); }
        t += d * 0.55; }
      else if (e.t === 'shoot' && e.from && e.cell) { const d = act(e.uid, 'shoot', t, faceTo(e.from, e.cell)); const a = P(e.from), b = P(e.cell); t += d * 0.55; addAnim({ type: 'proj', arrow: true, from: [a[0], a[1] - 1], to: [b[0], b[1] - 0.9], arc: 0.9, t0: t, dur: 360 }); t += 360; }
      else if (e.t === 'cast' && e.cells) { const o = posOf(e.uid); const c = e.cells.map(P); const cx = (c[0][0] + c[1][0] + c[2][0]) / 3, cy = (c[0][1] + c[1][1] + c[2][1]) / 3;
        if (o && o.pos) { const a = P(o.pos); const d = act(e.uid, 'cast', t, Math.abs(cx - a[0]) < 0.01 ? 0 : Math.sign(cx - a[0])); t += d * 0.45; addAnim({ type: 'proj', fire: true, from: [a[0], a[1] - 1.6], to: [cx, cy - 0.3], arc: 1.8, t0: t, dur: 450 }); t += 450; }
        c.forEach(p => addAnim({ type: 'burst', at: p, color: '#FF8C1A', t0: t, dur: 450 })); }
      else if (e.t === 'boss_fire') { const b = (S.st.neutrals || []).concat((prev && prev.neutrals) || []).find(n => n.cardId === 'core-guardian'); const d = b ? act(b.nid, 'fire', t) : 400; addAnim({ type: 'burst', at: P([0, 0]), color: '#D00000', t0: t + d * 0.4, dur: 400 }); t += d * 0.5; }
      else if (e.t === 'dmg') { const id = e.uid || e.nid; act(id, 'hurt', t); if (e.amount >= 2) setTimeout(boardShake, Math.max(0, t - performance.now())); }
      else if (e.t === 'heal' && e.cell) { if (e.src && !healed.has(e.src)) { healed.add(e.src); const s0 = posOf(e.src); act(e.src, 'cast', t, faceTo(s0 && s0.pos, e.cell), 640); t += 320; } addAnim({ type: 'burst', at: P(e.cell), color: '#2DC653', t0: t, dur: 500 }); }
      else if (e.t === 'shield') { act(e.uid, 'block', t); addAnim({ type: 'burst', at: P(e.cell), color: '#3A86FF', t0: t + 150, dur: 450 }); t += 350; }
      else if (e.t === 'stealth') { act(e.uid, 'vanish', t); t += 300; }
      else if (e.t === 'reveal' && e.cell) addAnim({ type: 'burst', at: P(e.cell), color: '#9B5DE5', t0: t, dur: 450 });
      else if (e.t === 'trap_set' && e.cell) { const o = posOf(e.uid); const d = act(e.uid, 'crouch', t, faceTo(o && o.pos, e.cell)); addAnim({ type: 'burst', at: P(e.cell), color: '#9B5DE5', t0: t + d * 0.4, dur: 450 }); t += d * 0.6; }
      else if (e.t === 'wall') { const o = posOf(e.uid); const d = act(e.uid, 'melee', t, faceTo(o && o.pos, e.cells && e.cells[1])); (e.cells || []).forEach(c => addAnim({ type: 'burst', at: P(c), color: '#8D99AE', t0: t + d * 0.5, dur: 400 })); t += d * 0.6; }
      else if (e.t === 'hunt') { act(e.uid, 'cast', t, 0, 520); addAnim({ type: 'burst', at: P(e.cell), color: '#FFD60A', t0: t + 200, dur: 500 }); t += 350; }
      else if (e.t === 'bind') { const o = posOf(e.src); act(e.src, 'cast', t, faceTo(o && o.pos, e.cell), 600); addAnim({ type: 'burst', at: P(e.cell), color: '#2DC653', t0: t + 300, dur: 450 }); act(e.uid, 'hurt', t + 300); t += 450; }
      else if (e.t === 'rally') { act(e.uid, 'rally', t); addAnim({ type: 'burst', at: P(e.cell), color: '#FFD60A', t0: t + 200, dur: 500 }); t += 500; }
      else if ((e.t === 'death' || e.t === 'n_death') && e.cell) { const id = e.uid || e.nid; const c = cardOf(id); if (c) addAnim({ type: 'ghost', cardId: c, at: P(e.cell), face: S.face[id] || 1, t0: t, dur: RIG.DUR.die }); }
      else if ((e.t === 'respawn' || e.t === 'revive' || e.t === 'n_respawn') && e.cell) {
        if (e.t === 'revive' && e.src) { const o = posOf(e.src); act(e.src, 'cast', t, faceTo(o && o.pos, e.cell), 600); t += 300; }
        act(e.uid || e.nid, 'rise', t); addAnim({ type: 'burst', at: P(e.cell), color: '#FFD700', t0: t, dur: 500 }); }
      else if (e.t === 'trap' && e.cell) addAnim({ type: 'burst', at: P(e.cell), color: '#9B5DE5', t0: t, dur: 450 });
      if (SFX[e.t]) sfx(SFX[e.t], (t - base) * K0);
    }
    if (K0 !== 1) for (let i = n0; i < S.anims.length; i++) { const a = S.anims[i]; a.t0 = base + (a.t0 - base) * K0; a.dur *= K0; }
  }

  // ---------- หน้าจอระหว่างเล่น (U-01 ถึง U-17) ----------
  const ICON = { move: '👣', melee: '⚔️', shoot: '🏹', cast: '🔥', heal: '💚', trap: '🕸️', wall: '🧱', power: '✨', hunter_shot: '🎯' };
  const LABEL = { move: 'เดิน', melee: 'ตี', shoot: 'ยิง', cast: 'ร่าย', heal: 'ฮีล', trap: 'วางกับดัก', wall: 'สร้างกำแพง', power: 'ใช้พลัง', hunter_shot: 'ยิงฟรี' };
  function prevCost() { // ⚡ และ ✦ ที่จะเสียถ้ากดยืนยัน (U-03)
    const p = S.ui.prev, u = selUnit(); if (!p || !u) return { e: 0, s: 0 };
    if (p.kind === 'move') return { e: p.cost || 0, s: 0 };
    if (p.kind === 'melee') return { e: u.kind === 'hero' ? S.ui.dmg : 1, s: 0 };
    if (p.kind === 'shoot' || p.kind === 'cast' || p.kind === 'heal' || p.kind === 'trap') return { e: u.cost || 0, s: 0 };
    if (p.kind === 'wall' || p.kind === 'power') { const h = hero(); return { e: 0, s: h ? h.cost || 0 : 0 }; }
    return { e: 0, s: 0 };
  }
  function shieldCovers(o) { const st = S.st; return (st.shields || []).some(sh => { const g = (st.units || []).find(x => x.uid === sh.uid); return g && g.alive && g.pos && g.uid !== o.uid && allied(sh.pid, o.owner) && dist(g.pos, o.pos) === 1; }); }
  function predictLoss() { // HP ที่เป้าจะเสีย (U-08) · ตามลำดับ R-8-01: โล่ → Titan → เกราะ
    const out = new Map(), p = S.ui.prev, u = selUnit(); if (!p) return out;
    const hit = (c, dmg) => { const oc = occAt(key(...c)); if (!oc || !isEnemyObj(oc)) return; const o = oc.o; let d = dmg;
      if (oc.type === 'unit') { if (o.protected || shieldCovers(o)) d = 0; if (o.cardId === 'titan' && !(S.st.flag && S.st.flag.holder === o.uid)) d = Math.min(d, 2); if (o.armor) d = Math.max(0, d - o.armor); }
      out.set(o.uid || o.nid, Math.min(o.hp, d)); };
    if (p.kind === 'melee' && u) hit(p.cell, u.kind === 'hero' ? S.ui.dmg : (u.cardId === 'nightblade' && u.stealth ? 2 : 1));
    else if (p.kind === 'shoot' || p.kind === 'hunter_shot') hit(p.cell, 1);
    else if (p.kind === 'cast') (p.cells || []).forEach(c => { const oc = occAt(key(...c)); if (oc && !(oc.type === 'unit' && oc.o.stealth)) hit(c, 1); });
    return out;
  }
  function threatCells() { // ช่องที่ศัตรูที่มองเห็นตี/ยิงถึงได้ในตาหน้า (U-11) · ไม่รู้ Nightblade ที่ล่องหน
    const st = S.st, out = new Set(); const add = (c) => { if (onBoard(c) && !S._closed.has(key(...c))) out.add(key(...c)); };
    for (const e of unitsAll().filter(v => !allied(st.you, v.owner))) {
      const mv = e.rooted > 0 ? 0 : Math.max(0, e.move + (st.moveBonus || 0) - (e.slowed > 0 ? 1 : 0));
      const seen = new Map([[key(...e.pos), 0]]), q = [e.pos], stand = [e.pos];
      while (q.length) { const c = q.shift(), d = seen.get(key(...c)); if (d >= mv) continue;
        for (const n of HEX.neighbors(c)) { const k = key(...n); if (seen.has(k) || !onBoard(n) || blocked(k)) continue; const oc = occAt(k);
          if (oc && !(oc.type === 'unit' && allied(e.owner, oc.o.owner))) continue; seen.set(k, d + 1); q.push(n); if (!oc) stand.push(n); } }
      const melee = e.kind === 'hero' || e.cardId === 'guardian' || e.cardId === 'nightblade';
      for (const c of melee ? stand : [e.pos]) { // ตีประชิด: เดินแล้วตี · ยิง/ร่าย: จากที่ยืนอยู่
        if (melee) HEX.neighbors(c).forEach(add);
        else if (e.cardId === 'ranger') for (let d = 0; d < 6; d++) { let x = c; for (let r = 1; r <= 4; r++) { x = HEX.add(x, HEX.DIRS[d]); if (!onBoard(x) || blocked(key(...x))) break; add(x); if (occAt(key(...x))) break; } }
        else if (e.cardId === 'mage') for (const x of HEX.cells(st.R)) { const dd = dist(x, c); if (dd >= 2 && dd <= 4) add(x); }
      }
    }
    for (const n of neutralsAll()) HEX.neighbors(n.pos).forEach(add);
    return out;
  }
  function ringHtml() { // วงนับเวลาถอยหลัง (U-01)
    if (!S.st.deadline) return '';
    return `<span class="ring" data-ring><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" class="rbg"/><circle cx="18" cy="18" r="15" class="rfg" data-ringfg stroke-dasharray="94.25" stroke-dashoffset="0"/></svg><b data-timer>${timerText().replace(' วิ', '')}</b></span>`;
  }
  function flagText() {
    const f = S.st.flag; if (!f) return '';
    if (f.holder) { const h = (S.st.units || []).find(u => u.uid === f.holder); const p = h && player(h.owner); return `🚩 ธงอยู่กับ ${h && h.owner === S.st.you ? 'คุณ' : esc(p ? p.name : '?')}${h ? ' (' + esc(cardName(h.cardId)) + ')' : ''}`; }
    if (f.bossAlive) return '🚩 ธงอยู่กลาง · บอสยังเฝ้า';
    return '🚩 ธงอยู่บนพื้น · ฮีโร่เดินไปเก็บได้';
  }
  function hudBar() {
    const st = S.st; let h = `<div class="hud" data-k="hud"><div class="chips">`;
    if (st.phase === 'PLACING') h += `<b class="hudt">วางตัวในโซนเริ่ม</b>`;
    else {
      const cur = st.turn && player(st.turn.pid);
      for (const pid of st.order || []) { const p = player(pid); if (!p || p.left) continue; const on = cur && cur.pid === pid; const fl = st.flag && st.flag.holder && ((st.units || []).find(u => u.uid === st.flag.holder) || {}).owner === pid;
        h += `<span class="chip${on ? ' on' : ''}" data-k="c-${pid}" style="--c:${p.color}">${pid === st.you ? 'คุณ' : esc(p.name)}${fl ? ' 🚩' : ''}${p.connected === false ? ' ⚠' : ''}</span>`; }
      if (!cur) h += `<span class="chip on" data-k="c-n" style="--c:#9e9e9e">ครีปและบอส</span>`;
    }
    h += `</div>${ringHtml()}<button class="hudbtn" data-act="info" aria-label="รายละเอียดและตั้งค่า">⚙</button></div>`;
    if (st.phase === 'PLAYING') h += `<div class="hudsub" data-k="hudsub"><span>${flagText()}</span>${sdWarn()}</div>`;
    return h;
  }
  function guideText() { // แถบคำแนะนำ (U-02)
    const st = S.st, ui = S.ui, u = selUnit(), mt = myTurn(), m = me();
    if (st.phase === 'PLACING') return m.placeConfirmed ? 'รอคนอื่นวางตัว…' : S.placeSel ? '👆 แตะช่องในโซนเริ่มเพื่อวางตัวนี้' : '👆 แตะตัวของคุณ แล้วแตะช่องในโซนเริ่ม · หรือกด "วางให้"';
    const cur = st.turn && player(st.turn.pid);
    if (!cur) return 'เทิร์นครีปและบอส…';
    if (!mt) return ui.prev ? `วางแผนไว้แล้ว · ถึงตาคุณแล้วกด "${LABEL[ui.prev.kind]}" ได้ทันที` : `รอ ${esc(cur.name)} เล่น… (แตะตัวของคุณเพื่อวางแผนล่วงหน้าได้)`;
    if (ui.aim) return ui.aim === 'soulkeeper' && !ui.revive ? '👇 เลือกตัวที่จะชุบจากแถบด้านล่าง' : '👆 แตะช่องที่ไฮไลต์สีส้ม';
    if (ui.prev) return `👇 กด "${LABEL[ui.prev.kind]}" เพื่อยืนยัน · หรือแตะช่องอื่นเพื่อเปลี่ยน`;
    if (!u) return m.energy <= 0 ? 'Energy หมดแล้ว · กด "จบเทิร์น"' : '👆 แตะตัวของคุณ (บนกระดาน หรือแถว' + (portrait() ? 'ด้านล่าง' : 'ด้านขวา') + ')';
    const r = reach(u).size, t = attackTargets(u), parts = [];
    if (r) parts.push('แตะช่องเหลืองเพื่อเดิน');
    if (t.size) parts.push(u.cardId === 'priest' ? 'แตะพวกเดียวกันวงแดงเพื่อฮีล' : 'แตะศัตรูวงแดงเพื่อโจมตี');
    if (parts.length) return '👆 ' + parts.join(' · ');
    if (actionUsed(u)) return 'ตัวนี้ทำ action แล้ว · เลือกตัวอื่น หรือกด "จบเทิร์น"';
    return m.energy <= 0 ? 'Energy หมดแล้ว · กด "จบเทิร์น"' : 'ยังไม่มีเป้าในระยะ · ลองเดินเข้าไปใกล้ก่อน';
  }
  function guideBar() {
    if (S.summary && S.summary.until > Date.now()) return `<div class="guide sum" data-k="guide" data-act="closesum"><span>📋 ระหว่างรอ: ${S.summary.items.map(esc).join(' · ')}</span><b>✕</b></div>`;
    return `<div class="guide${S.ui.prev && myTurn() ? ' go' : ''}" data-k="guide"><span>${guideText()}</span></div>`;
  }
  function energyBar() { // หลอด Energy แบ่งช่อง (U-03)
    const st = S.st, m = me(), c = prevCost(); const cap = st.energyCap || 8;
    let h = `<div class="ebar" data-k="ebar"><span class="eic">⚡</span><div class="segs">`;
    for (let i = 0; i < cap; i++) h += `<i class="${i < m.energy - c.e ? 'on' : i < m.energy ? 'use' : ''}"></i>`;
    h += `</div><b class="ev">${m.energy}${c.e ? `<small>−${c.e}</small>` : ''}</b><span class="spirit">`;
    for (let i = 0; i < 3; i++) h += `<i class="${i < m.spirit - c.s ? 'on' : i < m.spirit ? 'use' : ''}">✦</i>`;
    return h + '</span></div>';
  }
  function rosterUnits() { const st = S.st; return (st.units || []).filter(u => u.owner === st.you).sort((a, b) => (a.kind === 'hero' ? 0 : 1) - (b.kind === 'hero' ? 0 : 1)); }
  function hpSegs(o, cls) { let s = `<span class="${cls || 'mhp'}">`; for (let i = 0; i < o.maxHp; i++) s += `<i class="${i < o.hp ? 'on' : ''}"></i>`; return s + '</span>'; }
  function roster() { // แถวตัวของคุณ (U-04)
    const mt = myTurn(); let h = `<div class="roster" data-k="roster">`;
    for (const u of rosterUnits()) {
      const sel = S.ui.sel === u.uid, dead = !u.alive || !u.pos;
      const done = !dead && mt && actionUsed(u) && (stepsLeft(u) === 0 || me().energy <= 0);
      const st2 = dead ? (u.respawnIn ? `เกิดใน ${u.respawnIn}` : 'ตาย') : done ? '✓ เสร็จ' : mt && actionUsed(u) ? 'เดินได้' : '';
      h += `<button class="rs${sel ? ' sel' : ''}${dead ? ' dead' : ''}${done ? ' done' : ''}" data-k="r-${u.uid}" data-act="rsel" data-uid="${u.uid}" data-hold="${u.cardId}"><span class="pic" style="background-image:url(${art(u.cardId)})"></span><span class="rn">${esc(cardName(u.cardId))}</span>${hpSegs(u)}<span class="rst">${st2}</span></button>`;
    }
    return h + '</div>';
  }
  const abtn = (act, icon, label, attrs, cls) => `<button class="ab ${cls || ''}" data-act="${act}" ${attrs || ''}><span class="ai">${icon}</span><span class="al">${label}</span></button>`;
  function dock() { // ปุ่ม action ใหญ่ แสดงเฉพาะที่ใช้ได้ (U-05)
    const st = S.st, u = selUnit(), ui = S.ui, mt = myTurn(), tl = st.turn && st.turn.local, h0 = hero(), m = me();
    let h = '';
    if (ui.prev && u) {
      const c = prevCost(); const costT = c.e ? `−${c.e} ⚡` : c.s ? `−${c.s} ✦` : '';
      if (ui.prev.kind === 'melee' && u.kind === 'hero') h += `<div class="stepper"><button data-act="dmg" data-d="-1" aria-label="ลดดาเมจ">−</button><span>ดาเมจ <b>${ui.dmg}</b></span><button data-act="dmg" data-d="1" aria-label="เพิ่มดาเมจ">+</button></div>`;
      h += `<button class="ab main${mt ? ' pulse' : ''}" data-act="commit" ${mt ? '' : 'disabled'}><span class="ai">${ICON[ui.prev.kind]}</span><span class="al">${mt ? LABEL[ui.prev.kind] : 'รอตาคุณ'}</span>${costT ? `<small>${costT}</small>` : ''}</button>`;
      h += abtn('cancel', '✕', 'ยกเลิก');
    } else if (ui.aim) {
      if (ui.aim === 'soulkeeper' && !ui.revive) for (const d of (st.units || []).filter(x => x.owner === st.you && !x.alive && x.kind === 'class')) h += `<button class="ab" data-act="revive" data-uid="${d.uid}"><span class="pic" style="background-image:url(${art(d.cardId)})"></span><span class="al">${esc(cardName(d.cardId))}</span></button>`;
      h += abtn('cancel', '✕', 'ยกเลิก');
    } else if (u && u.owner === st.you) {
      if (mt && !actionUsed(u) && m.energy >= (u.cost || 0)) {
        if (u.cardId === 'guardian' && !(st.shields || []).some(sh => sh.pid === st.you)) h += abtn('direct', '🛡️', 'สร้างโล่', `data-t="shield"`);
        if (u.cardId === 'nightblade' && !u.stealth && !u.stealthCd) h += abtn('direct', '👻', 'ล่องหน', `data-t="stealth"`);
        if (u.cardId === 'trapper') h += abtn('aim', '🕸️', 'วางกับดัก', `data-aim="trap"`);
      }
      if (mt && u.kind === 'hero' && u.cost && tl && !tl.powerUsed && m.spirit >= u.cost) h += abtn('power', '✨', 'ใช้พลัง', '', 'gold');
      if (mt && tl && tl.hunterShot && u.kind === 'hero') h += abtn('aim', '🎯', 'ยิงฟรี', `data-aim="hunter_shot"`, 'gold');
      h += abtn('popsel', '🃏', 'การ์ด');
    } else if (ui.inspect) {
      const o = ui.inspect.o; h += `<div class="insp"><span class="pic" style="background-image:url(${art(o.cardId)})"></span><b>${esc(cardName(o.cardId))}</b>${hpSegs(o)}</div>` + abtn('popunit', '🃏', 'การ์ด');
    } else if (mt) {
      if (h0 && !h0.alive && h0.respawnIn > 0 && tl && tl.firstCmd && m.spirit >= h0.respawnIn) h += abtn('respawn', '⏫', `เกิดทันที ${h0.respawnIn}✦`, '', 'gold');
      if (h0 && h0.alive && h0.cost && tl && !tl.powerUsed && m.spirit >= h0.cost) h += abtn('power', '✨', 'ใช้พลังฮีโร่', '', 'gold');
      if (tl && tl.hunterShot) h += abtn('aim', '🎯', 'ยิงฟรี', `data-aim="hunter_shot"`, 'gold');
    }
    return `<div class="dock" data-k="dock">${h}</div>`;
  }
  function endBtn() { return myTurn() ? `<button class="endturn" data-k="endturn" data-act="endturn">⏭ จบเทิร์น</button>` : `<div class="endturn wait" data-k="endturn">${S.st.turn && player(S.st.turn.pid) ? 'รอ ' + esc(player(S.st.turn.pid).name) : 'รอ…'}</div>`; }
  function boardTools() { // ปุ่มลอยมุมกระดาน (U-07, U-11)
    return `<div class="tools" data-k="tools"><button data-act="zin" aria-label="ซูมเข้า">＋</button><button data-act="zout" aria-label="ซูมออก">－</button><button data-act="zoomfit" aria-label="ดูทั้งกระดาน">⤢</button>${S.st.phase === 'PLAYING' ? `<button data-act="focus" aria-label="กลับไปที่ตัวที่เลือก">◎</button><button data-act="threat" class="${S.threat ? 'on' : ''}" aria-label="ระยะโจมตีศัตรู">⚠</button><button data-act="log" aria-label="ประวัติเหตุการณ์">☰</button>` : ''}</div>`;
  }
  function gameView() {
    const st = S.st, placing = st.phase === 'PLACING';
    const cur = st.turn && player(st.turn.pid);
    const border = placing ? 'transparent' : cur ? cur.color : '#9e9e9e';
    const last = (S.log || [])[0];
    const yt = S.ytUntil && S.ytUntil > Date.now() ? `<div class="yourturn" data-k="yt">ตาของคุณ!</div>` : '';
    const neutral = S.neutralShow && S.neutralShow > Date.now() ? `<div class="banner" data-k="nb"><span>เทิร์นครีปและบอส</span><button class="ghost" data-act="skipneutral">ข้าม</button></div>` : '';
    const board = `<div class="boardwrap" id="bw" style="border-color:${border}">${boardSvg()}${bigTimer()}${boardTools()}${!placing && last ? `<div class="ticker" data-k="ticker" data-act="log">${esc(last.text)}</div>` : ''}<div id="farrow" class="farrow" data-keep></div>${neutral}${yt}</div>`;
    const left = hudBar() + guideBar() + (placing ? '' : energyBar());
    const right = placing ? placeBar() : roster() + dock() + endBtn();
    return `<div class="game"><div class="side-l">${left}</div>${board}<div class="side-r">${right}</div>${sheets()}</div>`;
  }
  function sheets() { // แผ่นเลื่อนขึ้นจากล่าง: ยืนยันจบเทิร์น · ประวัติ · รายละเอียดและตั้งค่า
    const st = S.st, m = me();
    if (S.confirmEnd) { const n = S.confirmEnd; return `<div class="sheet-bg" data-k="sh-end" data-act="noend"><div class="sheet" data-sheet><div class="grab"></div><h3>จบเทิร์นเลยไหม?</h3><p>ยังมี ${n} ตัวที่ยังไม่ได้ทำ action · ⚡ เหลือ ${m.energy}</p><div class="row2"><button class="ghost" data-act="noend">เล่นต่อ</button><button class="pri" data-act="endturn-yes">จบเทิร์นเลย</button></div></div></div>`; }
    if (S.sheet === 'log') { let h = `<div class="sheet-bg" data-k="sh-log" data-act="closesheet"><div class="sheet" data-sheet><div class="grab"></div><h3>ประวัติเหตุการณ์</h3><ul class="loglist">`;
      for (const l of (S.log || []).slice(0, 40)) h += `<li><span class="muted">รอบ ${l.round}</span> ${esc(l.text)}</li>`;
      return h + `${(S.log || []).length ? '' : '<li class="muted">ยังไม่มีเหตุการณ์</li>'}</ul></div></div>`; }
    if (S.sheet === 'info') {
      const sp = (v, cur, label) => `<button class="${cur === v ? 'pri' : 'ghost'}" data-act="set-anim" data-v="${v}">${label}</button>`;
      return `<div class="sheet-bg" data-k="sh-info" data-act="closesheet"><div class="sheet" data-sheet><div class="grab"></div><h3>รายละเอียด</h3>
        <div class="kv"><span>รอบ</span><b>${st.round || 0}/${st.sd ? st.sd[3] : '-'}</b></div><div class="kv"><span>Sudden Death</span><b>${st.sdPhase ? 'ช่วงที่ ' + st.sdPhase : 'ยังไม่เริ่ม'}</b></div>
        <div class="kv"><span>ลูกเต๋าล่าสุดของคุณ</span><b>${diceText() || '-'}</b></div><div class="kv"><span>คิลของคุณ</span><b>${m.kills}</b></div><div class="kv"><span>Spirit ✦</span><b>${m.spirit}/3</b></div><div class="kv"><span>เวลาสำรอง</span><b>${Math.round((m.timeBank || 0) / 1000)} วิ</b></div>
        <h3>ตั้งค่า</h3><div class="kv"><span>ความเร็วแอนิเมชัน</span><span class="seg">${sp('normal', S.animMode, 'ปกติ')}${sp('fast', S.animMode, 'เร็ว')}${sp('off', S.animMode, 'ปิด')}</span></div>
        <div class="kv"><span>เสียง</span><span class="seg"><button class="${SND.on ? 'pri' : 'ghost'}" data-act="set-snd" data-v="1">เปิด</button><button class="${SND.on ? 'ghost' : 'pri'}" data-act="set-snd" data-v="0">ปิด</button></span></div></div></div>`;
    }
    return '';
  }
  function bigTimer() { if (!S.st.deadline || !myTurn()) return ''; const s = Math.ceil((S.st.deadline - now()) / 1000); return s <= 10 && s >= 0 ? `<div class="bigtime" data-bigtime>${s}</div>` : '<div class="bigtime" data-bigtime></div>'; }
  function sdWarn() { const st = S.st; const nxt = st.sd.slice(0, 3).find(r => r > st.round); if (!nxt) return st.sdPhase ? `<span class="sdwarn">SD ${st.sdPhase}</span>` : ''; const d = nxt - st.round; const ph = st.sd.indexOf(nxt) + 1; return d <= 2 ? `<span class="sdwarn">อีก ${d} รอบเข้าสู่ Sudden Death ช่วงที่ ${ph}</span>` : (st.sdPhase ? `<span class="sdwarn">SD ${st.sdPhase}</span>` : ''); }
  function diceText() { const d = S.st.lastDice; if (!d || d.pid !== S.st.you) return ''; return '🎲 ' + d.dice.map(x => (x === 'star' ? '⭐' : x)).join(' '); }
  function placeBar() {
    const st = S.st, m = me(); const mine = (st.units || []).filter(u => u.owner === st.you);
    let h = `<div class="unitbar">`;
    for (const u of mine) h += `<div class="pic" data-act="placesel" data-uid="${u.uid}" style="background-image:url(${art(u.cardId)});${S.placeSel === u.uid ? 'border-color:#FF9F1C' : u.pos ? '' : 'opacity:.5'}" title="${esc(cardName(u.cardId))}"></div>`;
    h += `<span class="sp"></span><button class="ghost" data-act="autoplace" ${m.placeConfirmed ? 'disabled' : ''}>วางให้</button><button class="pri" data-act="confirmplace" ${m.placeConfirmed || mine.some(u => !u.pos) ? 'disabled' : ''}>${m.placeConfirmed ? 'รอคนอื่น' : 'ยืนยัน'}</button></div>`;
    return h;
  }
  function overView() {
    const st = S.st, r = st.result || {}; const host = st.hostPid === st.you;
    const reason = { flag: 'ปักธงสำเร็จ', kills: 'คิลมากที่สุด', draw: 'เสมอ', others_left: 'ผู้เล่นอื่นออก', abandoned: 'ทุกคนออก' }[r.reason] || '';
    const winNames = (r.winners || []).map(pid => esc((player(pid) || {}).name)).join(', ');
    let h = `<div class="page"><h1>${r.reason === 'draw' ? 'เสมอ!' : 'ผู้ชนะ: ' + winNames}</h1><div class="muted">${reason}${r.team ? ' · ทีม ' + r.team : ''} · ${r.round} รอบ</div>`;
    h += `<div class="card"><table><tr><th>ผู้เล่น</th><th>ฮีโร่</th><th>คิล</th><th>ตาย</th><th>ใส่บอส</th></tr>`;
    for (const p of st.players) h += `<tr class="${(r.winners || []).includes(p.pid) ? 'hl' : ''}"><td><span class="dot" style="background:${p.color}"></span> ${esc(p.name)}</td><td>${esc(cardName(p.heroId))}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.bossDmg}</td></tr>`;
    h += `</table></div><div class="row"><button class="pri" data-act="rematch">${me() && me().rematch ? 'รอคนอื่น…' : 'เล่นอีก'}</button>${host ? '<button class="ghost" data-act="tolobby">กลับล็อบบี้</button>' : ''}<button class="ghost" data-act="leave">ออก</button></div></div>`;
    return h;
  }

  // ---------- ซูม เลื่อน กล้อง (U-07, U-17) ----------
  const ZSTEPS = [1, 1.3, 1.7, 2.2, 3];
  function applyView() { const s = document.getElementById('board'); if (s && S.st && S.st.R) s.setAttribute('viewBox', viewBox().join(' ')); updateFlagArrow(); }
  function setZoom(z) { S.zoom = Math.max(1, Math.min(3, z)); applyView(); }
  function stepZoom(dir) { const z = S.zoom; const n = dir > 0 ? ZSTEPS.find(v => v > z + 0.01) : ZSTEPS.slice().reverse().find(v => v < z - 0.01); setZoom(n == null ? (dir > 0 ? 3 : 1) : n); if (S.zoom <= 1) S.pan = [0, 0]; applyView(); }
  function centerOn(c) { // เลื่อนกล้องไปที่ช่อง (นุ่ม 250 ms)
    if (!c || !S.st || S.zoom <= 1.01) return; const [x, y] = P(c); const b = bounds(); const tg = [x, y - 0.6 - (b.top + b.bot) / 2];
    const from = S.pan.slice(), t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 250), e = 1 - Math.pow(1 - p, 3); S.pan = [from[0] + (tg[0] - from[0]) * e, from[1] + (tg[1] - from[1]) * e]; applyView(); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const portrait = () => window.innerHeight >= window.innerWidth;
  function initCamera() { // U-17: แนวตั้งเริ่มที่ซูม 1.3 ดูฝั่งตัวเอง
    S.zoom = portrait() ? 1.3 : 1; S.pan = [0, 0]; const m = me();
    if (m && m.side != null) { const h = hero(); centerOnNow(h && h.pos ? h.pos : HEX.baseOf(m.side, S.st.R)); }
  }
  function centerOnNow(c) { if (!c || S.zoom <= 1.01) return; S.rotN = viewRot(); const [x, y] = P(c); const b = bounds(); S.pan = [x, y - 0.6 - (b.top + b.bot) / 2]; viewBox(); }
  function updateFlagArrow() { // ลูกศรชี้ธงเมื่ออยู่นอกจอ (U-12)
    const el = document.getElementById('farrow'), s = document.getElementById('board'), bw = document.getElementById('bw');
    if (!el) return; const st = S.st;
    if (!s || !bw || !st || st.phase !== 'PLAYING' || !st.flag) { el.style.display = 'none'; return; }
    let pos = st.flag.pos; if (st.flag.holder) { const h = (st.units || []).find(u => u.uid === st.flag.holder); if (h && h.pos) pos = h.pos; }
    const m = s.getScreenCTM(); if (!m || !pos) { el.style.display = 'none'; return; }
    const [x, y] = P(pos); const pt = s.createSVGPoint(); pt.x = x; pt.y = y - 0.7; const q = pt.matrixTransform(m); const r = bw.getBoundingClientRect();
    const fx = (q.x - r.left) / r.width, fy = (q.y - r.top) / r.height;
    if (fx > 0.03 && fx < 0.97 && fy > 0.03 && fy < 0.97) { el.style.display = 'none'; return; }
    const ang = Math.atan2(fy - 0.5, fx - 0.5) * 180 / Math.PI;
    el.style.display = 'flex'; el.style.left = (Math.min(0.9, Math.max(0.1, fx)) * 100) + '%'; el.style.top = (Math.min(0.88, Math.max(0.12, fy)) * 100) + '%';
    el.innerHTML = `<span class="fa" style="transform:rotate(${ang.toFixed(0)}deg)">➤</span><span>🚩</span>`;
  }
  function afterRender() {
    updateFlagArrow();
    document.querySelectorAll('[data-sheet]').forEach(sh => { // ปัดลงเพื่อปิด (U-14)
      if (sh._sw) return; sh._sw = true; let y0 = null;
      sh.addEventListener('pointerdown', (e) => { y0 = e.clientY; sh.style.transition = 'none'; });
      sh.addEventListener('pointermove', (e) => { if (y0 == null) return; const d = Math.max(0, e.clientY - y0); sh.style.transform = d ? `translateY(${d}px)` : ''; });
      const end = (e) => { if (y0 == null) return; const d = e.clientY - y0; y0 = null; sh.style.transition = ''; sh.style.transform = '';
        if (d > 70) { sh._swiped = true; closeSheets(); render(); } };
      sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
    });
  }
  function closeSheets() { S.pop = null; S.sheet = null; S.confirmEnd = 0; }

  // ---------- เสียง (U-16) · สร้างด้วย Web Audio ไม่มีไฟล์ ----------
  const SND = { ctx: null, on: LS.get('hh_sound', true) };
  function actx() { if (!SND.ctx) { try { const A = window.AudioContext || window.webkitAudioContext; if (A) SND.ctx = new A(); } catch (e) { /* ไม่มีเสียง */ } }
    try { if (SND.ctx && SND.ctx.state === 'suspended') SND.ctx.resume(); } catch (e) { /* ignore */ } return SND.ctx; }
  document.addEventListener('pointerdown', () => { if (SND.on) actx(); }, { passive: true });
  function tone(c, f, d, type, vol, slide, t) { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.linearRampToValueAtTime(Math.max(40, f + slide), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + 0.02); }
  function noise(c, d, vol, freq, t) { const n = Math.floor(c.sampleRate * d), b = c.createBuffer(1, n, c.sampleRate), ch = b.getChannelData(0); for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol; s.connect(f).connect(g).connect(c.destination); s.start(t); }
  function sfx(name, delayMs) {
    if (!SND.on) return; const c = SND.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime + Math.max(0, delayMs || 0) / 1000;
    try {
      if (name === 'step') tone(c, 520, 0.05, 'triangle', 0.06, 0, t);
      else if (name === 'hit') { noise(c, 0.12, 0.35, 900, t); tone(c, 170, 0.12, 'square', 0.06, -80, t); }
      else if (name === 'shoot') noise(c, 0.2, 0.18, 2600, t);
      else if (name === 'boom') { noise(c, 0.45, 0.4, 420, t); tone(c, 95, 0.4, 'sine', 0.3, -50, t); }
      else if (name === 'heal') { tone(c, 660, 0.12, 'sine', 0.12, 0, t); tone(c, 880, 0.16, 'sine', 0.12, 0, t + 0.1); }
      else if (name === 'flag') [523, 659, 784, 1047].forEach((f, i) => tone(c, f, 0.14, 'triangle', 0.12, 0, t + i * 0.09));
      else if (name === 'turn') { tone(c, 587, 0.1, 'triangle', 0.14, 0, t); tone(c, 880, 0.18, 'triangle', 0.14, 0, t + 0.12); }
      else if (name === 'tick') tone(c, 1100, 0.04, 'square', 0.05, 0, t);
      else if (name === 'die') tone(c, 320, 0.45, 'sawtooth', 0.07, -220, t);
      else if (name === 'magic') tone(c, 700, 0.3, 'sine', 0.1, 500, t);
    } catch (e) { /* ignore */ }
  }

  // ---------- ประวัติเหตุการณ์และสรุประหว่างรอ (U-07, U-13) ----------
  function whoName(id, st, prev) {
    const all = (st.units || []).concat(st.neutrals || [], (prev && prev.units) || [], (prev && prev.neutrals) || []);
    const o = all.find(x => (x.uid || x.nid) === id); if (!o) return '?'; const n = cardName(o.cardId);
    if (o.nid) return n; if (o.owner === st.you) return n + ' ของคุณ'; const p = (st.players || []).find(x => x.pid === o.owner); return n + ' (' + (p ? p.name : '?') + ')';
  }
  function eventText(e, st, prev) {
    const nm = (id) => whoName(id, st, prev);
    if (e.t === 'dmg') return `${nm(e.uid || e.nid)} โดน −${e.amount}`;
    if (e.t === 'move' && e.path && e.path.length) return `${nm(e.uid)} เดิน ${e.path.length} ช่อง`;
    if (e.t === 'heal') return `${nm(e.uid)} +${e.amount} HP`;
    if (e.t === 'death' || e.t === 'n_death') return `${nm(e.uid || e.nid)} ตาย`;
    if (e.t === 'flag_pick') return `${nm(e.uid)} ได้ธง!`;
    if (e.t === 'flag_drop') return 'ธงตก!';
    if (e.t === 'boss_dead') return 'Core Guardian ล้มแล้ว!';
    if (e.t === 'respawn' || e.t === 'revive') return `${nm(e.uid)} กลับมาแล้ว`;
    if (e.t === 'trap') return 'กับดักทำงาน!';
    if (e.t === 'shield_break') return `โล่ป้องกัน ${nm(e.uid)}`;
    if (e.t === 'sd') return `Sudden Death ช่วงที่ ${e.phase}`;
    return null;
  }
  function logFx(prev, st, fresh) {
    S.log = S.log || []; S.away = S.away || [];
    const mine = (id) => (st.units || []).concat((prev && prev.units) || []).some(u => u.uid === id && u.owner === st.you);
    for (const e of fresh) {
      const txt = eventText(e, st, prev); if (!txt) continue;
      S.log.unshift({ text: txt, round: st.round || 0 }); if (S.log.length > 60) S.log.length = 60;
      if (!myTurn() && (((e.t === 'dmg' || e.t === 'death') && mine(e.uid)) || e.t === 'flag_pick' || e.t === 'flag_drop' || e.t === 'boss_dead')) S.away.push(txt);
    }
  }

  // ---------- หนังสือ 📖 (R-10-40 ถึง R-10-43) ----------
  const TABS = [['class', 'คลาส'], ['hero', 'ฮีโร่'], ['neutral', 'ครีปและบอส'], ['rules', 'กติกา'], ['sd', 'Sudden Death'], ['how', 'วิธีเล่น']];
  function bookView() {
    const t = S.book; let h = `<div class="overlay"><div class="head">`;
    for (const [k, l] of TABS) h += `<button class="${t === k ? 'on' : ''}" data-act="tab" data-tab="${k}">${l}</button>`;
    h += `<button class="close" data-act="closebook" aria-label="ปิด">✕</button></div><div class="body">`;
    const grid = (ids, cls) => `<div class="grid ${cls}">${ids.map(id => `<div class="pick" data-act="popcard" data-id="${id}"><div data-card="${id}" data-mode="thumb"></div></div>`).join('')}</div><div class="muted" style="margin-top:8px">แตะการ์ดเพื่อดูเต็มใบ</div>`;
    if (t === 'class') h += grid(CLASS_IDS, 'g3');
    if (t === 'hero') h += grid(HERO_IDS, 'g5');
    if (t === 'neutral') h += grid(['core-guardian', 'biter', 'bumpkin', 'slime'], 'g3');
    if (t === 'rules') h += rulesHtml();
    if (t === 'sd') h += sdHtml();
    if (t === 'how') h += howHtml();
    return h + '</div></div>';
  }
  function rulesHtml() {
    const st = S.st, boss = st && st.flag ? st.flag.bossAlive : null;
    return `<div class="rules"><h3>เป้าหมาย</h3><p>ล้ม Core Guardian ที่เฝ้าธงกลางกระดาน แล้วให้ <b>ฮีโร่</b> แบกธงกลับไปปักที่ฐานตัวเอง ใครปักก่อนชนะ ครบรอบสุดท้ายแล้วไม่มีใครปัก คนที่ฆ่าได้มากที่สุดชนะ</p>
    ${boss === true ? '<p class="hl">ตอนนี้: บอสยังอยู่ ธงยังเก็บไม่ได้</p>' : boss === false ? '<p class="hl">ตอนนี้: บอสล้มแล้ว ฮีโร่เดินเข้าช่องธงเพื่อเก็บ</p>' : ''}
    <h3>เทิร์นและพลังงาน</h3><ul><li>ต้นเทิร์นได้ Energy ⚡ = 4 + แต้มเต๋า (เก็บได้สูงสุด 8)</li><li>เต๋า ⭐ = Spirit ✦ +1 (สูงสุด 3) · ฆ่าศัตรู = ✦ +1 · ล้มบอส = ✦ +1</li><li>Energy ใช้ร่วมกันทุกตัวของคุณ · ✦ ใช้กับพลังฮีโร่และเกิดทันที</li></ul>
    <h3>เดิน</h3><ul><li>1 ⚡ = เดิน 1 ช่อง ไม่เกินค่าเดินของตัวนั้น แบ่งเดินก่อน/หลังโจมตีได้</li><li>ผ่านตัวพวกเดียวกันได้ ผ่านศัตรูไม่ได้ ห้ามหยุดบนตัวอื่น</li><li>เหยียบกับดักศัตรู: −1 HP หยุด และเดินไม่ได้เทิร์นถัดไป</li></ul>
    <h3>โจมตี</h3><ul><li>แต่ละตัวโจมตีหรือใช้ความสามารถได้ 1 ครั้งต่อเทิร์น · ฮีโร่ใช้พลังเพิ่มได้ 1 ครั้ง</li><li>ตีประชิด 1 ⚡ = ดาเมจ 1 · ฮีโร่จ่ายเพิ่มได้ ดาเมจสูงสุด 3</li><li>ยิง/ร่าย 2 ⚡ · ยิงและ AOE ไม่โดน Nightblade ที่ล่องหน</li></ul>
    <h3>ตายและเกิดใหม่</h3><ul><li>ตัวทั่วไปรอ 1 เทิร์น ฮีโร่รอ 2 เทิร์น (จ่าย ✦ เท่าเทิร์นที่เหลือเพื่อเกิดทันที)</li><li>เกิดที่ฐาน และโดนตีไม่ได้จนถึงเทิร์นถัดไป</li></ul>
    <h3>ธง</h3><ul><li>คนแบกธงได้เกราะ 2 เดินปกติ · ตายแล้วธงตกตรงนั้น</li><li>Blinker/Switcher ใช้พลังกับคนแบกธงไม่ได้</li></ul>
    <h3>ครีปและบอส</h3><ul><li>ท้ายรอบ ครีปเล่นก่อน แล้วบอสพ่นไฟใส่ทุกตัวที่ยืนติด</li><li>ครีปเฝ้าแคมป์ระยะ 2 ช่อง · ฆ่าได้ ⚡ +1 · เกิดใหม่ทุก 4 รอบ</li></ul></div>`;
  }
  function sdHtml() {
    const SD = { 2: [14, 16, 18, 21], 3: [8, 11, 14, 17], 4: [9, 11, 13, 16], 5: [8, 10, 12, 15], 6: [7, 9, 11, 14] };
    const n = S.st && S.st.n; const ph = S.st && S.st.sdPhase;
    let h = `<div class="rules"><table><tr><th>ช่วง</th><th>สิ่งที่เปลี่ยน</th></tr>
    <tr class="${ph === 1 ? 'hl' : ''}"><td>1</td><td>ทอยเต๋า 2 ลูก · เดิน +1</td></tr><tr class="${ph === 2 ? 'hl' : ''}"><td>2</td><td>เก็บ Energy ได้ 10 · กระดานหุบ (ช่องขอบประจะปิด)</td></tr><tr class="${ph === 3 ? 'hl' : ''}"><td>3</td><td>ทอย 3 ลูก · เดิน +2 · ปักธงได้ในระยะครึ่งรัศมีจากฐาน</td></tr></table>
    <h3>เริ่มที่รอบ</h3><table><tr><th>คน</th><th>ช่วง 1</th><th>ช่วง 2</th><th>ช่วง 3</th><th>จบ</th></tr>`;
    for (const k of (n ? [n] : [2, 3, 4, 5, 6])) h += `<tr class="${n === k ? 'hl' : ''}"><td>${k}</td>${SD[k].map(x => `<td>${x}</td>`).join('')}</tr>`;
    return h + '</table></div>';
  }
  function howHtml() {
    return `<div class="rules"><ol><li>แตะตัวของคุณเพื่อเลือก ช่องที่เดินได้จะสว่าง ศัตรูที่ตีได้มีวงแดง</li><li>แตะช่องหรือเป้า = ดูตัวอย่าง (เส้นทาง ค่า ⚡ ใครจะโดน)</li><li>กดปุ่มใหญ่สีส้ม "เดิน" / "ตี" / "ยิง" / "ร่าย" / "ฮีล" ด้านล่างเพื่อทำจริง (บนปุ่มบอก ⚡ ที่จะเสีย)</li><li>Mage: แตะศัตรูซ้ำเพื่อหมุนสามเหลี่ยม · Architect: แตะช่องซ้ำเพื่อเปลี่ยนแนวกำแพง</li><li>ฮีโร่ตี: กด − / + เลือกดาเมจ 1–3</li><li>รอตาคนอื่นได้ ลองวางเส้นทางไว้ก่อน ถึงตาแล้วกด "เดิน" ได้ทันที</li><li>กดค้างที่ตัวไหนก็ได้ = ดูการ์ดเต็มใบ (ปัดลงเพื่อปิด)</li></ol>
    <h3>กระดาน</h3><p>กระดานหมุนให้ฐานของคุณอยู่ด้านล่างเสมอ (ผู้เล่นแต่ละคนเห็นมุมต่างกัน แต่เป็นกระดานเดียวกัน) · น้ำ หิน หญ้า เป็นแค่ลายพื้น เดินผ่านได้ทุกช่อง · ช่องสีเข้มทึบคือช่องที่ปิดแล้ว (Sudden Death) · หลอดเลือด 1 ช่อง = HP 1 (ช่องเทา = เสียไปแล้ว)</p>
    <h3>ซูมและปุ่มมุมกระดาน</h3><p>＋ / － ซูมเข้าออก (หรือใช้สองนิ้วถ่าง/หุบ) · ซูมแล้วลากกระดานเพื่อเลื่อน · ⤢ ดูทั้งกระดาน · ◎ กลับไปที่ตัวที่เลือก · ⚠ แสดงช่องที่ศัตรูตีถึงในตาหน้า (สีแดง) · ☰ ประวัติเหตุการณ์ · ⚙ รายละเอียด ความเร็วแอนิเมชัน และเสียง</p>
    <h3>แถบด้านล่าง</h3><p>แถบสีส้มบอกว่าต้องทำอะไรต่อ · หลอด ⚡ ช่องที่จางคือที่จะเสียถ้ากดยืนยัน · แตะชื่อตัวในแถวล่างเพื่อเลือกตัวนั้น · ทำ action เสร็จ เกมเลือกตัวถัดไปให้ · กด "จบเทิร์น" ตอนยังมีตัวไม่ได้ใช้ เกมจะถามก่อน · ตอนเล็ง ช่องเลือดที่จะเสียบนตัวเป้าจะกระพริบ</p></div>`;
  }
  function popView() { // การ์ดแบบแผ่นเลื่อนขึ้นจากล่าง (U-14)
    const p = S.pop; let stat = '';
    if (p.unit) { const o = p.unit; stat = `HP ${o.hp}/${o.maxHp}${o.rooted ? ' · ถูกตรึง' : ''}${o.slowed ? ' · ช้า' : ''}${o.stealthCd ? ' · คูลดาวน์ ' + o.stealthCd : ''}${o.respawnIn ? ' · เกิดใน ' + o.respawnIn + ' เทิร์น' : ''}`; }
    const pick = p.pickHero ? `<button class="pri" data-act="pickhero" data-id="${p.id}">เลือก ${esc(cardName(p.id))}</button>` : '';
    return `<div class="cardpop" data-k="pop" data-act="closepop"><div class="sheet cardsheet" data-sheet><div class="grab"></div><div data-card="${esc(p.id)}" data-mode="full"></div>${stat ? `<div class="stat">${esc(stat)}</div>` : ''}${pick}<div class="muted">ปัดลง หรือแตะที่ใดก็ได้เพื่อปิด</div></div></div>`;
  }

  // ---------- เวลา ----------
  function tick() {
    document.querySelectorAll('[data-timer]').forEach(el => (el.textContent = timerText()));
    const bt = document.querySelector('[data-bigtime]'); if (bt && S.st && S.st.deadline) { const s = Math.ceil((S.st.deadline - now()) / 1000); bt.textContent = myTurn() && s <= 10 && s >= 0 ? s : ''; }
    if (!S.st || !S.st.deadline) return;
    if (S._dl !== S.st.deadline) { S._dl = S.st.deadline; S._dlTotal = Math.max(1, S.st.deadline - now()); }
    const left = Math.max(0, S.st.deadline - now()), fr = left / S._dlTotal;
    document.querySelectorAll('[data-ringfg]').forEach(c => { c.setAttribute('stroke-dashoffset', (94.25 * (1 - fr)).toFixed(1)); c.classList.toggle('low', left <= 10000); });
    document.querySelectorAll('[data-ring] b').forEach(b => (b.textContent = Math.ceil(left / 1000)));
    const sec = Math.ceil(left / 1000); if (myTurn() && sec <= 10 && sec > 0 && S._tickS !== sec) { S._tickS = sec; sfx('tick'); }
  }
  setInterval(tick, 250);

  // ---------- กระดาน: ซูม ลาก แตะ (R-10-21, R-10-22) ----------
  function toCell(ev) {
    const svg = document.getElementById('board'); const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const ents = unitsAll().map(o => o.pos).concat(neutralsAll().map(o => o.pos)).sort((a, b) => P(b)[1] - P(a)[1]);
    for (const c of ents) { const [x, y] = P(c); if (Math.abs(p.x - x) < 0.6 && p.y > y - 1.85 && p.y < y + 0.3) return c; } // แตะที่ตัวละคร
    return unrotN(pixelToHex(p.x, p.y / K), S.rotN || 0);
  }
  function bindBoard() { // ผูกครั้งเดียวต่อกระดาน (P-01) · ลาก = เลื่อน · สองนิ้ว = ซูม (U-07)
    const bw = document.getElementById('bw'); if (!bw || bw._bound) return; bw._bound = true;
    const pts = new Map(); let down = null, moved = false, holdT = null, pinch = null, multi = false;
    bw.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tools,.ticker,.banner,button')) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); try { bw.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      if (pts.size >= 2) { clearTimeout(holdT); down = null; multi = true; const [a, b] = [...pts.values()]; pinch = { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), z: S.zoom }; return; }
      down = { x: ev.clientX, y: ev.clientY, pan: S.pan.slice() }; moved = false; clearTimeout(holdT);
      holdT = setTimeout(() => { if (down && !moved && !multi && S.st) { const c = toCell(ev); const oc = occAt(key(...c)); if (oc) { down = null; S.pop = { id: oc.o.cardId, unit: oc.o }; render(); } } }, 450);
    });
    bw.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId)) return; pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()]; setZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d); return; }
      if (!down) return; const dx = ev.clientX - down.x, dy = ev.clientY - down.y;
      if (!moved && Math.hypot(dx, dy) > 10) { moved = true; clearTimeout(holdT); }
      if (moved && S.zoom > 1) { const svg = document.getElementById('board'); const r = svg.getBoundingClientRect(); const vb = viewBox(); const k = Math.max(vb[2] / r.width, vb[3] / r.height);
        S.pan[0] = down.pan[0] - dx * k; S.pan[1] = down.pan[1] - dy * k; applyView(); }
    });
    const up = (ev) => {
      if (!pts.has(ev.pointerId)) return; pts.delete(ev.pointerId); clearTimeout(holdT);
      if (multi) { if (!pts.size) { multi = false; pinch = null; if (S.zoom <= 1.01) { S.zoom = 1; S.pan = [0, 0]; applyView(); } } down = null; return; }
      if (!down) return; down = null; if (!moved && ev.type === 'pointerup' && S.st) tapCell(toCell(ev));
    };
    bw.addEventListener('pointerup', up); bw.addEventListener('pointercancel', up);
  }
  function pixelToHex(x, y) {
    const q = (SQ3 / 3 * x - y / 3), r = (2 / 3 * y); let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
    const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry - (-q - r));
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
    return [rx, rz];
  }
  function tapPlace(c) {
    const st = S.st, m = me(); if (m.placeConfirmed) return;
    const k = key(...c); const inZone = st.zone.some(z => key(...z) === k); const mine = st.units.filter(u => u.owner === st.you);
    const at = mine.find(u => u.pos && key(...u.pos) === k);
    if (at && !S.placeSel) { S.placeSel = at.uid; return render(); }
    if (!S.placeSel || !inZone) { S.placeSel = at ? at.uid : null; return render(); }
    const sel = mine.find(u => u.uid === S.placeSel); const prevPos = sel.pos;
    const placement = mine.map(u => ({ uid: u.uid, pos: u.uid === sel.uid ? c : (at && u.uid === at.uid ? prevPos : u.pos) })).filter(x => x.pos).map(x => ({ uid: x.uid, q: x.pos[0], r: x.pos[1] }));
    S.placeSel = null; send('action', { type: 'place', placement, confirm: false });
  }

  // ---------- ปุ่ม ----------
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act; const st = S.st;
    const nameOk = () => { // P-04: เตือนที่ช่องชื่อ เลื่อนไปหา และเปิดแป้นพิมพ์
      const v = (document.getElementById('nm') || {}).value; if (v != null) { S.name = v.trim(); LS.set('hh_name', S.name); }
      if (!S.name) { S.nameErr = true; S.invite = S.invite; render(); const card = document.querySelector('.namecard'); const inp = document.getElementById('nm');
        if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); card.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        if (inp) setTimeout(() => inp.focus(), 250); try { navigator.vibrate && navigator.vibrate(60); } catch (e) { /* ignore */ } return false; }
      S.nameErr = false; S.err = ''; return true; };
    switch (a) {
      case 'book': S.book = S.book ? null : 'rules'; break;
      case 'closebook': S.book = null; break;
      case 'tab': S.book = el.dataset.tab; break;
      case 'popcard': S.pop = { id: el.dataset.id }; break;
      case 'closepop': if (ev.target.closest('button')) return; S.pop = null; break;
      case 'closesheet': if (ev.target.closest('button') || (ev.target.closest('[data-sheet]') && !ev.target.closest('.grab'))) return; S.sheet = null; break;
      case 'info': S.sheet = S.sheet === 'info' ? null : 'info'; break;
      case 'log': S.sheet = 'log'; break;
      case 'set-anim': S.animMode = el.dataset.v; LS.set('hh_anim', S.animMode); break;
      case 'set-snd': SND.on = el.dataset.v === '1'; LS.set('hh_sound', SND.on); if (SND.on) { actx(); sfx('turn'); } break;
      case 'zin': stepZoom(1); return;
      case 'zout': stepZoom(-1); return;
      case 'focus': { const u = selUnit() || hero(); if (u && u.pos) { if (S.zoom <= 1.01) setZoom(1.7); centerOn(u.pos); } return; }
      case 'threat': S.threat = !S.threat; break;
      case 'closesum': S.summary = null; break;
      case 'rsel': { const u = (st.units || []).find(x => x.uid === el.dataset.uid); if (!u) return;
        if (!u.alive || !u.pos) { S.pop = { id: u.cardId, unit: u }; break; }
        if (S.ui.sel === u.uid && !S.ui.prev) { centerOn(u.pos); return; }
        S.ui = freshUi(); S.ui.sel = u.uid; centerOn(u.pos); break; }
      case 'popsel': { const u = selUnit(); if (u) S.pop = { id: u.cardId, unit: u }; break; }
      case 'noend': if (ev.target.closest('[data-sheet]') && !ev.target.closest('button')) return; S.confirmEnd = 0; break;
      case 'endturn-yes': S.confirmEnd = 0; S.ui = freshUi(); act('end_turn'); break;
      case 'create-open': S.create = !S.create; S.createPw = String(1000 + Math.floor(Math.random() * 9000)); break;
      case 'create-close': S.create = false; break;
      case 'find-open': S.findOpen = !S.findOpen; S.found = null; break;
      case 'find': { const c = (document.getElementById('fc') || {}).value; socket.emit('find_room', { code: c }, (res) => { S.found = res && res.ok ? res.room : false; render(); }); return; }
      case 'create': { if (!nameOk()) return; const rn = (document.getElementById('rn') || {}).value; const pw = (document.getElementById('rpw') || {}).value;
        send('create_room', { name: S.name, roomName: rn || undefined, private: !!S.createPriv, password: pw }, joinedOk); return; }
      case 'join': { if (!nameOk()) return; let pw = el.dataset.pw || undefined; if (el.dataset.private === '1' && !pw) { pw = prompt('รหัสผ่านห้อง (ตัวเลข 4 หลัก)') || ''; }
        send('join_room', { code: el.dataset.code, name: S.name, password: pw }, joinedOk); return; }
      case 'noinvite': S.invite = null; break;
      case 'copy': try { navigator.clipboard.writeText(el.dataset.link); toast('คัดลอกแล้ว'); } catch (e) { prompt('คัดลอกลิงก์', el.dataset.link); } return;
      case 'rename': send('action', { type: 'room_meta', meta: { name: document.getElementById('rname').value } }); return;
      case 'setpw': send('action', { type: 'room_meta', meta: { private: true, password: document.getElementById('rpw2').value } }); return;
      case 'start': send('action', { type: 'start_game' }); return;
      case 'leave': socket.emit('leave_room', {}, () => leaveLocal()); return;
      case 'pophero': S.pop = { id: el.dataset.id, pickHero: st.pick && st.pick.pid === st.you && !st.players.some(p => p.heroId === el.dataset.id) }; break;
      case 'pickhero': send('action', { type: 'pick_hero', heroId: el.dataset.id }); S.pop = null; break;
      case 'toggleclass': { if (me().classConfirmed) return; const id = el.dataset.id; const i = S.classSel.indexOf(id); if (i >= 0) S.classSel.splice(i, 1); else if (S.classSel.length < 4) S.classSel.push(id);
        send('action', { type: 'pick_classes', classIds: S.classSel, confirm: false }); break; }
      case 'confirmclass': send('action', { type: 'pick_classes', classIds: S.classSel, confirm: true }); return;
      case 'placesel': S.placeSel = S.placeSel === el.dataset.uid ? null : el.dataset.uid; break;
      case 'autoplace': send('action', { type: 'suggest_placement' }, (res) => { if (res.placement) send('action', { type: 'place', placement: res.placement, confirm: false }); }); return;
      case 'confirmplace': { const mine = st.units.filter(u => u.owner === st.you); send('action', { type: 'place', placement: mine.map(u => ({ uid: u.uid, q: u.pos[0], r: u.pos[1] })), confirm: true }); return; }
      case 'zoomfit': S.zoom = 1; S.pan = [0, 0]; applyView(); return;
      case 'endturn': { // U-06: ยังมีตัวที่ไม่ได้ใช้ → ถามก่อน
        const left = me().energy > 0 ? rosterUnits().filter(u => u.alive && u.pos && !actionUsed(u)).length : 0;
        if (left) { S.confirmEnd = left; break; } S.ui = freshUi(); act('end_turn'); return; }
      case 'commit': commit(); return;
      case 'cancel': { const sel = S.ui.sel; S.ui = freshUi(); S.ui.sel = sel; break; }
      case 'dmg': S.ui.dmg = Math.max(1, Math.min(3, S.ui.dmg + (+el.dataset.d))); break;
      case 'direct': S.pendingNext = S.ui.sel; act(el.dataset.t, { uid: S.ui.sel }); return;
      case 'aim': S.ui.aim = el.dataset.aim; S.ui.prev = null; if (el.dataset.aim === 'hunter_shot') S.ui.sel = hero().uid; break;
      case 'power': { const h = hero(); S.ui = freshUi(); S.ui.sel = h.uid;
        if (h.cardId === 'commander' || h.cardId === 'hunter') { act('power', {}, (res) => { if (res.ok && h.cardId === 'hunter') { S.ui.aim = 'hunter_shot'; render(); } }); return; }
        S.ui.aim = h.cardId; break; }
      case 'revive': S.ui.revive = el.dataset.uid; break;
      case 'respawn': act('respawn_hero'); return;
      case 'popunit': if (S.ui.inspect) S.pop = { id: S.ui.inspect.o.cardId, unit: S.ui.inspect.o }; break;
      case 'skipneutral': S.neutralShow = 0; break;
      case 'rematch': send('action', { type: 'rematch', want: !(me() && me().rematch) }); return;
      case 'tolobby': send('action', { type: 'back_to_lobby' }); return;
      case 'install': if (S.installEvt) { S.installEvt.prompt(); S.installEvt = null; } break;
      case 'hideios': S.hideIos = true; LS.set('hh_ios_hint', true); break;
      default: return;
    }
    render();
  });
  document.addEventListener('input', (ev) => { // เก็บค่าที่พิมพ์ค้างข้ามการ render
    const el = ev.target; if (el.id === 'nm') { S.name = el.value.trim(); LS.set('hh_name', S.name); if (S.nameErr && S.name) { S.nameErr = false; render(); } }
    if (el.id === 'rpw') S.createPw = el.value; if (el.id === 'rn') S.createName = el.value;
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target; if (el.id === 'rp') { S.createPriv = el.checked; render(); return; }
    const c = el.dataset && el.dataset.change; if (!c) return;
    if (c === 'mode') send('action', { type: 'update_settings', settings: { mode: el.value } });
    if (c === 'priv') send('action', { type: 'room_meta', meta: el.checked ? { private: true, password: String(1000 + Math.floor(Math.random() * 9000)) } : { private: false } });
  });
  // กดค้างการ์ดในหน้าเลือกคลาส / รูปในแถบหน่วย
  let holdTimer = null;
  document.addEventListener('pointerdown', (ev) => { const el = ev.target.closest('[data-hold]'); if (!el) return; holdTimer = setTimeout(() => { S.pop = { id: el.dataset.hold }; render(); }, 450); });
  document.addEventListener('pointerup', () => clearTimeout(holdTimer));
  document.addEventListener('pointercancel', () => clearTimeout(holdTimer));

  // ---------- M1: ล็อกหน้าจอ ----------
  document.addEventListener('touchmove', (ev) => {
    let el = ev.target;
    while (el && el !== document.body) { const s = getComputedStyle(el); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) return; el = el.parentElement; }
    ev.preventDefault();
  }, { passive: false });

  // ---------- M2: PWA ----------
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; render(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  // ลิงก์เชิญ (R-5-07)
  const qs = new URLSearchParams(location.search);
  if (qs.get('room') && !S.session) {
    const code = qs.get('room'), pw = qs.get('pw') || '';
    socket.emit('find_room', { code }, (res) => { if (res && res.ok && res.room.status === 'open') { S.invite = { code, pw, room: res.room }; render(); } });
    history.replaceState(null, '', '/');
  }
  render();
})();
