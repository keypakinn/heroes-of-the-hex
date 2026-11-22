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
    lastFx: 0, zoom: LS.get('hh_zoom', 1), pan: [0, 0], placeSel: null, classSel: [], installEvt: null, hideIos: LS.get('hh_ios_hint', false),
  };
  function freshUi() { return { sel: null, prev: null, aim: null, dmg: 1, tri: 0, line: 0, inspect: null, revive: null }; }
  let reqN = 0; const rid = () => 'r' + Date.now().toString(36) + (reqN++);

  // ---------- การ์ด ----------
  CardKit.load().then(cards => { cards.forEach(c => (S.cards[c.id] = c)); S.catalogReady = true; render(); }).catch(() => {});
  const cardName = (id) => (S.cards[id] ? S.cards[id].name : id);
  const art = (id) => `/cards/art/${encodeURIComponent(id)}.webp`;
  function hydrateCards(root) {
    root.querySelectorAll('[data-card]').forEach(el => {
      const c = S.cards[el.dataset.card]; if (!c) return;
      el.innerHTML = ''; el.appendChild(CardKit.render(c, { mode: el.dataset.mode || 'thumb' }));
    });
  }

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
    onFx(prev, st); validatePlan(prev); render();
  });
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
    const done = () => { S.ui.prev = null; S.ui.aim = null; S.ui.revive = null; render(); };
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
      if (e.t === 'dmg' && e.cell) S.floats.push({ cell: e.cell, text: '−' + e.amount, color: '#ff4d6d', until: Date.now() + 900 });
      if (e.t === 'heal' && e.cell) S.floats.push({ cell: e.cell, text: '+' + e.amount, color: '#2dc653', until: Date.now() + 900 });
      if (e.t === 'move' && e.path) S.floats.push({ path: e.path, until: Date.now() + 700 });
      if (e.t === 'notice') toast(e.text);
      if (FX_TOAST[e.t]) toast(FX_TOAST[e.t]);
      if (e.t === 'sd') toast('Sudden Death ช่วงที่ ' + e.phase + '!', 2200);
      if (e.t === 'neutral_start') { S.neutralShow = Date.now() + 1500; }
      if (e.t === 'dice' && e.pid === st.you) { try { navigator.vibrate && navigator.vibrate(80); } catch (x) { /* ignore */ } }
    }
    if (fresh.length) { S.lastFx = fresh[fresh.length - 1].seq; setTimeout(render, 950); }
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
    $app.innerHTML = html;
    hydrateCards($app);
    const pg = $app.querySelector('.page'); if (pg) pg.scrollTop = sc;
    if (focus) { const el = document.getElementById(focus); if (el) { el.focus(); if (val != null && el.value !== val) el.value = val; } }
    bindBoard();
    tick();
  }

  function homeView() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !isStandalone();
    let h = `<div class="page"><h1>Heroes of the Hex</h1><div class="muted">แย่งธงบนกระดานหกเหลี่ยม 2–6 คน</div>`;
    h += `<div class="card"><label class="muted" for="nm">ชื่อของคุณ</label><div class="row"><input id="nm" maxlength="16" value="${esc(S.name)}" placeholder="ชื่อเล่น" style="flex:1"></div></div>`;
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
  const SQ3 = Math.sqrt(3);
  const P = (c) => [SQ3 * (c[0] + c[1] / 2), 1.5 * c[1]];
  const hexPts = (c, s = 0.97) => { const [x, y] = P(c); let o = ''; for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); o += (x + s * Math.cos(a)).toFixed(3) + ',' + (y + s * Math.sin(a)).toFixed(3) + ' '; } return o; };
  function viewBox() {
    const R = S.st.R, W = SQ3 * (2 * R + 1), H = 3 * R + 2, z = S.zoom;
    const w = W / z, h = H / z; const maxX = (W - w) / 2, maxY = (H - h) / 2;
    S.pan[0] = Math.max(-maxX, Math.min(maxX, S.pan[0])); S.pan[1] = Math.max(-maxY, Math.min(maxY, S.pan[1]));
    return [-w / 2 + S.pan[0], -h / 2 + S.pan[1], w, h];
  }
  function boardSvg() {
    const st = S.st; cacheBoard();
    const placing = st.phase === 'PLACING';
    const sideColor = {}; st.players.forEach(p => { if (!p.left && p.side != null) sideColor[p.side] = p.color; });
    const zoneOf = new Map(), baseOf = new Map();
    for (const p of st.players) if (!p.left && p.side != null) { HEX.startZone(p.side, st.R).forEach(c => zoneOf.set(key(...c), p.color)); baseOf.set(key(...HEX.baseOf(p.side, st.R)), p); }
    const u = !placing && selUnit(); const ui = S.ui;
    const reachM = u && u.owner === st.you && !ui.aim ? reach(u) : new Map();
    const tgt = u && u.owner === st.you && !ui.aim ? attackTargets(u) : new Map();
    const aim = ui.aim ? aimCells() : new Map();
    const prevCells = new Set(); if (ui.prev) { (ui.prev.cells || []).forEach(c => prevCells.add(key(...c))); if (ui.prev.cell) prevCells.add(key(...ui.prev.cell)); }
    const shrink = new Set((st.shrink || []).map(c => key(...c)));
    const sdSoon = st.sd && st.round >= st.sd[1] - 2;
    let g = '';
    for (const c of HEX.cells(st.R)) {
      const k = key(...c); let fill = '#3b2266', stroke = '#24123f';
      if (zoneOf.has(k)) fill = mix(zoneOf.get(k));
      if (S._closed.has(k)) fill = '#0b0614';
      else if (placing && st.zone && st.zone.some(z => key(...z) === k)) fill = '#5b3a8f';
      let cls = '';
      if (reachM.has(k)) { fill = '#6a4ca8'; }
      if (aim.has(k)) fill = '#7a5a20';
      const dash = sdSoon && shrink.has(k) && !S._closed.has(k) ? ' stroke-dasharray="0.15 0.12"' : '';
      g += `<polygon points="${hexPts(c)}" fill="${fill}" stroke="${prevCells.has(k) ? '#FF9F1C' : stroke}" stroke-width="${prevCells.has(k) ? 0.14 : 0.05}"${dash}${cls}/>`;
      if (baseOf.has(k)) { const [x, y] = P(c); g += `<path d="M${x - 0.25},${y + 0.45} v-0.9 l0.6,0.22 l-0.6,0.22" fill="${baseOf.get(k).color}" stroke="#000" stroke-width="0.03"/>`; }
    }
    if (st.plantRadius) for (const p of st.players) if (!p.left && allied(st.you, p.pid)) { const b = HEX.baseOf(p.side, st.R); for (const c of HEX.cells(st.R)) if (dist(c, b) === st.plantRadius) g += `<polygon points="${hexPts(c, 0.8)}" fill="none" stroke="#ffd08a" stroke-width="0.06" stroke-dasharray="0.2 0.15"/>`; }
    for (const w of st.walls || []) g += `<polygon points="${hexPts(w.cell, 0.85)}" fill="#8D99AE" stroke="#240046" stroke-width="0.08"/>`;
    for (const t of st.traps || []) { const [x, y] = P(t.cell); g += `<path d="M${x - 0.4},${y + 0.25} h0.8 l-0.15,0.25 h-0.5 Z M${x - 0.25},${y + 0.25} v-0.25 M${x},${y + 0.25} v-0.35 M${x + 0.25},${y + 0.25} v-0.25" fill="#9B5DE5" stroke="#E0C3FC" stroke-width="0.05"/>`; }
    // ฝ่ายกลางและหน่วย
    const tok = (o, ring, isUnit) => {
      const [x, y] = P(o.pos); const k = key(...o.pos); const r = 0.78;
      const id = 'c' + (o.uid || o.nid);
      let s = `<g opacity="${o.stealth ? 0.4 : 1}"><clipPath id="${id}"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath>`;
      s += `<circle cx="${x}" cy="${y}" r="${r}" fill="#E0C3FC"/><image href="${art(o.cardId)}" x="${x - r}" y="${y - r * 1.25}" width="${2 * r}" height="${2.5 * r}" preserveAspectRatio="xMidYMin slice" clip-path="url(#${id})"/>`;
      const sel = S.ui.sel === o.uid;
      s += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${sel ? '#FF9F1C' : ring}" stroke-width="${sel ? 0.2 : 0.13}"/>`;
      if (tgt.has(k) || (ui.aim && aim.has(k) && (isUnit || o.nid))) s += `<circle cx="${x}" cy="${y}" r="${r + 0.12}" fill="none" stroke="#ff4d6d" stroke-width="0.1"/>`;
      const pips = Math.min(o.maxHp, 8); const w = 0.18;
      for (let i = 0; i < pips; i++) s += `<rect x="${x - pips * w / 2 + i * w + 0.01}" y="${y + r - 0.12}" width="${w - 0.03}" height="0.16" rx="0.04" fill="${i < o.hp ? '#ff4d6d' : '#2a1450'}" stroke="#000" stroke-width="0.02"/>`;
      let icons = '';
      if (o.rooted) icons += '⛓'; if (o.slowed) icons += '🐌'; if (o.protected) icons += '✨';
      if (st.flag && st.flag.holder === o.uid) icons += '🚩' + (o.armor ? o.armor : '');
      if (isUnit && (st.shields || []).some(sh => { const g2 = (st.units || []).find(x2 => x2.uid === sh.uid); return g2 && g2.alive && g2.pos && g2.uid !== o.uid && allied(sh.pid, o.owner) && dist(g2.pos, o.pos) === 1; })) icons += '🛡';
      if (icons) s += `<text x="${x}" y="${y - r + 0.05}" font-size="0.42" text-anchor="middle">${icons}</text>`;
      if (isUnit) { const p = player(o.owner); s += `<text x="${x + r * 0.72}" y="${y - r * 0.55}" font-size="0.32" fill="#fff" stroke="#000" stroke-width="0.04" paint-order="stroke" font-family="Kanit">${esc((p ? p.name : '?').slice(0, 1))}</text>`; }
      return s + '</g>';
    };
    if (st.flag && !st.flag.holder && !st.flag.bossAlive) { const [x, y] = P(st.flag.pos); g += `<path d="M${x - 0.3},${y + 0.6} v-1.2 l0.8,0.3 l-0.8,0.3" fill="#FF9F1C" stroke="#240046" stroke-width="0.06"/>`; }
    for (const n of st.neutrals || []) if (n.alive && n.pos) g += tok(n, n.cardId === 'core-guardian' ? '#D00000' : '#9e9e9e', false);
    for (const x of (st.units || [])) if (x.alive && x.pos) g += tok(x, (player(x.owner) || {}).color || '#fff', true);
    // ตัวอย่างเส้นทาง
    if (ui.prev && ui.prev.kind === 'move' && ui.prev.path) {
      const pts = [u.pos].concat(ui.prev.path).map(c => P(c).join(',')).join(' ');
      g += `<polyline points="${pts}" fill="none" stroke="#FF9F1C" stroke-width="0.14" stroke-dasharray="${myTurn() ? 'none' : '0.3 0.2'}" stroke-linecap="round" opacity="${myTurn() ? 1 : 0.6}"/>`;
      const [x, y] = P(ui.prev.to); g += `<text x="${x}" y="${y + 0.18}" font-size="0.55" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="0.05" paint-order="stroke">−${ui.prev.cost}⚡</text>`;
    }
    for (const f of (S.floats || []).filter(f => f.until > Date.now())) {
      if (f.path) g += `<polyline points="${f.path.map(c => P(c).join(',')).join(' ')}" fill="none" stroke="#fff" stroke-width="0.08" opacity="0.5"/>`;
      else { const [x, y] = P(f.cell); g += `<text x="${x}" y="${y - 0.6}" font-size="0.7" text-anchor="middle" fill="${f.color}" stroke="#000" stroke-width="0.06" paint-order="stroke" font-family="Fredoka">${esc(f.text)}</text>`; }
    }
    const vb = viewBox();
    return `<svg id="board" viewBox="${vb.join(' ')}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="กระดาน">${g}</svg>`;
  }
  function mix(hex) { const n = parseInt(hex.slice(1), 16); const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255; const m = (a, bb) => Math.round(a * 0.28 + bb * 0.72); return `rgb(${m(r, 0x3b)},${m(gg, 0x22)},${m(b, 0x66)})`; }

  function gameView() {
    const st = S.st, m = me(); const placing = st.phase === 'PLACING';
    const cur = st.turn && player(st.turn.pid);
    const border = placing ? 'transparent' : cur ? cur.color : '#9e9e9e';
    let top = `<div class="topbar">`;
    if (placing) top += `<b>วางตัวในโซนเริ่ม</b><span class="timer" data-timer>${timerText()}</span>`;
    else {
      top += `<span class="dot" style="background:${cur ? cur.color : '#9e9e9e'}"></span><span class="turnname">${myTurn() ? '<b>ตาของคุณ</b>' : cur ? esc(cur.name) : 'ครีปและบอส'}</span><span class="timer ${st.turn && st.turn.usingBank ? 'bank' : ''}" data-timer>${timerText()}</span>`;
      top += `<span class="muted">รอบ ${st.round}/${st.sd[3]}</span>${sdWarn()}`;
    }
    top += `</div>`;
    const zoom = `<div class="zoombar"><span>🔍</span><input type="range" id="zoom" min="1" max="3" step="0.1" value="${S.zoom}" aria-label="ซูม"><button class="ghost" data-act="zoomfit">ดูทั้งกระดาน</button></div>`;
    let res = '';
    if (!placing) res = `<div class="resbar"><span class="res">⚡ <b>${m.energy}</b>/${st.energyCap}</span><span class="res">✦ <b>${m.spirit}</b>/3</span><span class="muted">${diceText()}</span><span class="muted">คิล ${m.kills}</span></div>`;
    const board = `<div class="boardwrap" id="bw" style="border-color:${border}">${boardSvg()}${bigTimer()}${S.neutralShow && S.neutralShow > Date.now() ? `<div class="banner"><span>เทิร์นครีปและบอส</span><button class="ghost" data-act="skipneutral">ข้าม</button></div>` : ''}</div>`;
    const bar = placing ? placeBar() : unitBar();
    return `<div class="game"><div class="side-l">${top}${zoom}${res}</div>${board}<div class="side-r">${bar}</div></div>`;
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
  function unitBar() {
    const st = S.st, u = selUnit(), ui = S.ui, mt = myTurn(); const h0 = hero();
    let h = `<div class="unitbar">`;
    const end = mt ? `<button class="ghost" data-act="endturn">จบเทิร์น</button>` : '';
    const tl = st.turn && st.turn.local;
    if (ui.inspect && !u) {
      const o = ui.inspect.o; h += `<div class="pic" style="background-image:url(${art(o.cardId)})"></div><div class="nm">${esc(cardName(o.cardId))}<div class="hp">${'♥'.repeat(Math.max(0, o.hp))}</div></div><span class="sp"></span><button class="ghost" data-act="popunit">การ์ด</button>${end}</div>`;
      return h;
    }
    if (!u) {
      const canRespawn = mt && h0 && !h0.alive && h0.respawnIn > 0 && tl && tl.firstCmd && me().spirit >= h0.respawnIn;
      h += `<span class="muted">${mt ? 'แตะตัวของคุณเพื่อเลือก' : 'วางแผนล่วงหน้าได้'}</span><span class="sp"></span>`;
      if (canRespawn) h += `<button data-act="respawn">เกิดทันที (${h0.respawnIn}✦)</button>`;
      if (mt && h0 && h0.alive && h0.cost && tl && !tl.powerUsed) h += `<button data-act="power">ใช้พลัง</button>`;
      if (mt && tl && tl.hunterShot) h += `<button data-act="aim" data-aim="hunter_shot">ยิงฟรี</button>`;
      return h + end + '</div>';
    }
    h += `<div class="pic" data-hold="${u.cardId}" style="background-image:url(${art(u.cardId)})"></div><div class="nm">${esc(cardName(u.cardId))}<div class="hp">${'♥'.repeat(u.hp)}${u.armor ? ' 🛡' + u.armor : ''} · เดิน ${stepsLeft(u)}</div></div><span class="sp"></span>`;
    const p = ui.prev;
    if (p) {
      if (p.kind === 'melee' && u.kind === 'hero') h += `<span class="dmg"><button data-act="dmg" data-d="-1">−</button><b>${ui.dmg}</b><button data-act="dmg" data-d="1">+</button></span>`;
      const label = { move: 'เดิน', melee: 'ตี', shoot: 'ยิง', cast: 'ร่าย', heal: 'ฮีล', trap: 'วางกับดัก', wall: 'ยืนยัน', power: 'ยืนยัน', hunter_shot: 'ยิง' }[p.kind];
      h += `<button class="pri" data-act="commit" ${mt ? '' : 'disabled'}>${mt ? label : 'รอตา'}</button>`;
      h += `<button class="ghost" data-act="cancel">✕</button>`;
    } else if (mt && !ui.aim) {
      if (u.cardId === 'guardian' && !actionUsed(u)) h += `<button data-act="direct" data-t="shield">โล่</button>`;
      if (u.cardId === 'nightblade' && !actionUsed(u) && !u.stealth && !u.stealthCd) h += `<button data-act="direct" data-t="stealth">ล่องหน</button>`;
      if (u.cardId === 'trapper' && !actionUsed(u)) h += `<button data-act="aim" data-aim="trap">วางกับดัก</button>`;
      if (u.kind === 'hero' && u.cost && tl && !tl.powerUsed) h += `<button data-act="power">ใช้พลัง</button>`;
      if (tl && tl.hunterShot && u.kind === 'hero') h += `<button data-act="aim" data-aim="hunter_shot">ยิงฟรี</button>`;
    } else if (ui.aim) {
      if (ui.aim === 'soulkeeper' && !ui.revive) { for (const d of (st.units || []).filter(x => x.owner === st.you && !x.alive && x.kind === 'class')) h += `<div class="pic" data-act="revive" data-uid="${d.uid}" style="background-image:url(${art(d.cardId)})"></div>`; }
      h += `<span class="muted">${ui.aim === 'soulkeeper' && !ui.revive ? 'เลือกตัวที่จะชุบ' : 'แตะช่องที่ไฮไลต์'}</span><button class="ghost" data-act="cancel">✕</button>`;
    }
    return h + end + '</div>';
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
    return `<div class="rules"><ol><li>แตะตัวของคุณเพื่อเลือก ช่องที่เดินได้จะสว่าง ศัตรูที่ตีได้มีวงแดง</li><li>แตะช่องหรือเป้า = ดูตัวอย่าง (เส้นทาง ค่า ⚡ ใครจะโดน)</li><li>กดปุ่ม "เดิน" / "ตี" / "ยิง" / "ร่าย" / "ฮีล" ในแถบล่างเพื่อทำจริง</li><li>Mage: แตะศัตรูซ้ำเพื่อหมุนสามเหลี่ยม · Architect: แตะช่องซ้ำเพื่อเปลี่ยนแนวกำแพง</li><li>ฮีโร่ตี: กด − / + เลือกดาเมจ 1–3</li><li>รอตาคนอื่นได้ ลองวางเส้นทางไว้ก่อน ถึงตาแล้วกด "เดิน" ได้ทันที</li><li>กดค้างที่ตัวไหนก็ได้ = ดูการ์ดเต็มใบ</li></ol>
    <h3>ซูม</h3><p>เลื่อนแถบ 🔍 เพื่อซูม แล้วลากกระดานเพื่อเลื่อน · "ดูทั้งกระดาน" กลับมาเห็นทั้งหมด</p></div>`;
  }
  function popView() {
    const p = S.pop; let stat = '';
    if (p.unit) { const o = p.unit; stat = `HP ${o.hp}/${o.maxHp}${o.rooted ? ' · ถูกตรึง' : ''}${o.slowed ? ' · ช้า' : ''}${o.stealthCd ? ' · คูลดาวน์ ' + o.stealthCd : ''}${o.respawnIn ? ' · เกิดใน ' + o.respawnIn + ' เทิร์น' : ''}`; }
    const pick = p.pickHero ? `<button class="pri" data-act="pickhero" data-id="${p.id}">เลือก ${esc(cardName(p.id))}</button>` : '';
    return `<div class="cardpop" data-act="closepop"><div data-card="${esc(p.id)}" data-mode="full"></div><div class="stat">${esc(stat)}</div>${pick}<div class="muted">แตะที่ใดก็ได้เพื่อปิด</div></div>`;
  }

  // ---------- เวลา ----------
  function tick() {
    document.querySelectorAll('[data-timer]').forEach(el => (el.textContent = timerText()));
    const bt = document.querySelector('[data-bigtime]'); if (bt && S.st && S.st.deadline) { const s = Math.ceil((S.st.deadline - now()) / 1000); bt.textContent = myTurn() && s <= 10 && s >= 0 ? s : ''; }
  }
  setInterval(tick, 250);

  // ---------- กระดาน: ซูม ลาก แตะ (R-10-21, R-10-22) ----------
  function bindBoard() {
    const svg = document.getElementById('board'); const bw = document.getElementById('bw'); if (!svg) return;
    let down = null, moved = false, holdT = null;
    const toCell = (ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse()); return pixelToHex(p.x, p.y); };
    bw.onpointerdown = (ev) => { down = { x: ev.clientX, y: ev.clientY, pan: S.pan.slice() }; moved = false; bw.setPointerCapture(ev.pointerId);
      clearTimeout(holdT); holdT = setTimeout(() => { if (down && !moved) { const c = toCell(ev); const oc = occAt(key(...c)); if (oc) { down = null; S.pop = { id: oc.o.cardId, unit: oc.o }; render(); } } }, 450); };
    bw.onpointermove = (ev) => {
      if (!down) return; const dx = ev.clientX - down.x, dy = ev.clientY - down.y;
      if (!moved && Math.hypot(dx, dy) > 10) moved = true;
      if (moved && S.zoom > 1) { const r = svg.getBoundingClientRect(); const vb = viewBox(); S.pan[0] = down.pan[0] - dx * vb[2] / r.width; S.pan[1] = down.pan[1] - dy * vb[3] / r.height; svg.setAttribute('viewBox', viewBox().join(' ')); }
    };
    bw.onpointerup = (ev) => { clearTimeout(holdT); if (!down) return; const was = down; down = null; if (!moved) tapCell(toCell(ev)); else if (S.zoom > 1) LS.set('hh_pan', S.pan); void was; };
    bw.onpointercancel = () => { clearTimeout(holdT); down = null; };
    const z = document.getElementById('zoom'); if (z) z.oninput = () => { S.zoom = +z.value; LS.set('hh_zoom', S.zoom); svg.setAttribute('viewBox', viewBox().join(' ')); };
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
    const nameOk = () => { const v = (document.getElementById('nm') || {}).value; if (v != null) { S.name = v.trim(); LS.set('hh_name', S.name); } if (!S.name) { S.err = 'ใส่ชื่อก่อน'; render(); return false; } S.err = ''; return true; };
    switch (a) {
      case 'book': S.book = S.book ? null : 'rules'; break;
      case 'closebook': S.book = null; break;
      case 'tab': S.book = el.dataset.tab; break;
      case 'popcard': S.pop = { id: el.dataset.id }; break;
      case 'closepop': if (ev.target.closest('button')) return; S.pop = null; break;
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
      case 'zoomfit': S.zoom = 1; S.pan = [0, 0]; LS.set('hh_zoom', 1); break;
      case 'endturn': S.ui = freshUi(); act('end_turn'); return;
      case 'commit': commit(); return;
      case 'cancel': { const sel = S.ui.sel; S.ui = freshUi(); S.ui.sel = sel; break; }
      case 'dmg': S.ui.dmg = Math.max(1, Math.min(3, S.ui.dmg + (+el.dataset.d))); break;
      case 'direct': act(el.dataset.t, { uid: S.ui.sel }); return;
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
    const el = ev.target; if (el.id === 'nm') { S.name = el.value.trim(); LS.set('hh_name', S.name); }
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
