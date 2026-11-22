// server/cards.js — อ่าน cards/data.csv ตาม schema (R-4.1-01 ถึง R-4.1-07) · ห้ามทำให้ server ล่ม
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseCSV } = require('./parse-csv');
const SCHEMA = require('../shared/card-schema');
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

function validate(rows, log = console.error) {
  const out = { cards: [], byId: {}, ok: false, errors: [] };
  if (!rows.length) { out.errors.push('ไม่มีข้อมูล'); return out; }
  const head = rows[0].map(h => h.trim());
  const required = Object.entries(SCHEMA.columns).filter(([, c]) => c.required).map(([k]) => k);
  const missing = required.filter(k => !head.includes(k));
  if (missing.length) { const m = 'ขาดคอลัมน์ ' + missing.join(', '); log('[cards] ' + m); out.errors.push(m); return out; } // R-4.1-02
  for (let i = 1; i < rows.length; i++) {
    const line = i + 1; const r = {}; head.forEach((h, j) => (r[h] = (rows[i][j] || '').trim()));
    const bad = (why) => { log(`[cards] แถว ${line}: ${why} — ข้าม`); out.errors.push(`แถว ${line}: ${why}`); };
    if (!ID_RE.test(r.id)) { bad('id ผิดรูปแบบ'); continue; }
    if (out.byId[r.id]) { bad('id ซ้ำ ' + r.id); continue; }
    if (!SCHEMA.ids[r.id]) { bad('id ไม่อยู่ในรายการของเกม ' + r.id); continue; } // R-4.1-04
    let err = null; const card = { id: r.id };
    for (const [k, c] of Object.entries(SCHEMA.columns)) {
      if (k === 'id' || c.internal) continue;
      const v = r[k] == null ? '' : r[k];
      if (v === '') { if (c.required) { err = 'ไม่มีค่า ' + k; break; } continue; }
      if (c.type === 'int') { if (!/^-?\d+$/.test(v) || +v < c.min || +v > c.max) { err = `${k} ต้องเป็นจำนวนเต็ม ${c.min}–${c.max}`; break; } card[k] = +v; }
      else if (c.type === 'enum') { if (!c.values.includes(v)) { err = `${k} ต้องเป็น ${c.values.join('/')}`; break; } card[k] = v; }
      else { if (c.max && [...v].length > c.max) { err = `${k} ยาวเกิน ${c.max}`; break; } card[k] = v; }
    }
    if (!err && card.kind !== SCHEMA.ids[r.id]) err = `kind ของ ${r.id} ต้องเป็น ${SCHEMA.ids[r.id]}`; // R-4.1-05
    if (err) { bad(err); continue; }
    out.byId[card.id] = card; out.cards.push(card);
  }
  out.ok = Object.keys(SCHEMA.ids).every(id => out.byId[id]);
  return out;
}

function load(dir, log = console.error) {
  const res = { version: '0', templates: {}, cards: [], byId: {}, ok: false, errors: [] };
  try {
    const csvPath = path.join(dir, 'data.csv');
    if (!fs.existsSync(csvPath)) { log('[cards] ไม่มี cards/data.csv'); res.errors.push('ไม่มี data.csv'); }
    else Object.assign(res, validate(parseCSV(fs.readFileSync(csvPath, 'utf8')), log));
    const tplPath = path.join(dir, 'template.json');
    if (fs.existsSync(tplPath)) res.templates.main = JSON.parse(fs.readFileSync(tplPath, 'utf8'));
    const h = crypto.createHash('sha1');
    for (const f of ['template.json', 'data.csv']) { const p = path.join(dir, f); if (fs.existsSync(p)) h.update(fs.readFileSync(p)); }
    const artDir = path.join(dir, 'art');
    if (fs.existsSync(artDir)) for (const f of fs.readdirSync(artDir).sort()) h.update(f + fs.statSync(path.join(artDir, f)).size);
    res.version = h.digest('hex').slice(0, 10);
  } catch (e) { log('[cards] โหลดไม่ได้: ' + e.message); res.ok = false; }
  return res;
}
function publicCatalog(c) { // R-4.1-07 ตัดคอลัมน์ลับ/ภายใน
  const hide = new Set(SCHEMA.secret.concat(Object.entries(SCHEMA.columns).filter(([, v]) => v.internal).map(([k]) => k)));
  return { version: c.version, templates: c.templates, cards: c.cards.map(x => Object.fromEntries(Object.entries(x).filter(([k]) => !hide.has(k)))) };
}
module.exports = { load, validate, publicCatalog };
