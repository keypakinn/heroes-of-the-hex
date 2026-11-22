// shared/hex.js — เรขาคณิตกระดานหกเหลี่ยม ใช้ร่วม server + browser (spec หัวข้อ 5.1–5.2, R-7-14, R-7-133)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HEX = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const SIDES = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
  const key = (q, r) => q + ',' + r;
  const parse = (k) => k.split(',').map(Number);
  const dist = (a, b) => { const dq = a[0] - b[0], dr = a[1] - b[1]; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2; };
  const add = (a, d) => [a[0] + d[0], a[1] + d[1]];
  const neighbors = (c) => DIRS.map(d => add(c, d));
  const px = (c) => [c[0] + c[1] / 2, c[1] * Math.sqrt(3) / 2];
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
  const radiusFor = (n) => (n <= 4 ? 6 : 8);

  function depth(c, k, R) {
    const q = c[0], r = c[1], s = -q - r;
    return [R - q, R + r, R - s, R + q, R - r, R + s][k];
  }
  function cells(R) {
    const out = [];
    for (let q = -R; q <= R; q++) for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) out.push([q, r]);
    return out;
  }
  function baseOf(k, R) {
    return cells(R).filter(c => depth(c, k, R) === 0)
      .sort((a, b) => Math.abs(depth(a, (k + 5) % 6, R) - depth(a, (k + 1) % 6, R)) - Math.abs(depth(b, (k + 5) % 6, R) - depth(b, (k + 1) % 6, R)) || cmp(a, b))[0];
  }
  function startZone(k, R) {
    const base = baseOf(k, R);
    return cells(R).filter(c => depth(c, k, R) <= 1 && depth(c, (k + 5) % 6, R) > 1 && depth(c, (k + 1) % 6, R) > 1)
      .sort((a, b) => dist(a, base) - dist(b, base) || cmp(a, b));
  }
  const rot = (c) => [-c[1], c[0] + c[1]];
  function camps(R, frac) {
    const m = baseOf(0, R), t = px([m[0] * frac, m[1] * frac]);
    const d2 = (c) => { const p = px(c); return (p[0] - t[0]) ** 2 + (p[1] - t[1]) ** 2; };
    let cur = cells(R).sort((a, b) => d2(a) - d2(b) || cmp(a, b)).slice(0, 2); // [Biter, Bumpkin]
    const out = [];
    for (let i = 0; i < 6; i++) { out.push(cur); cur = cur.map(rot); }
    return out; // out[k] = แคมป์ของด้าน k
  }
  function slimeCells() { let c = [1, 0]; const out = []; for (let i = 0; i < 6; i++) { out.push(c); c = rot(c); } return out; }
  // R-7-133
  function shrinkCells(n, R, laneWidth, coreRadius, frac) {
    const mids = [0, 1, 2, 3, 4, 5].map(k => px(baseOf(k, R)));
    const keep = new Set();
    for (const c of cells(R)) {
      if (dist(c, [0, 0]) <= coreRadius) { keep.add(key(...c)); continue; }
      const [x, y] = px(c);
      for (const [mx, my] of mids) {
        const L2 = mx * mx + my * my, t = Math.max(0, Math.min(1, (x * mx + y * my) / L2));
        const dx = x - t * mx, dy = y - t * my;
        if (Math.sqrt(dx * dx + dy * dy) <= laneWidth + 1e-9) { keep.add(key(...c)); break; }
      }
    }
    for (const k of SIDES[n]) { startZone(k, R).forEach(c => keep.add(key(...c))); keep.add(key(...baseOf(k, R))); }
    camps(R, frac).flat().forEach(c => keep.add(key(...c)));
    slimeCells().forEach(c => keep.add(key(...c)));
    return cells(R).filter(c => !keep.has(key(...c))).sort(cmp);
  }
  function onBoard(c, R) { const s = -c[0] - c[1]; return Math.max(Math.abs(c[0]), Math.abs(c[1]), Math.abs(s)) <= R; }
  // R-7-14 BFS ทางสั้นสุด ขยายเพื่อนบ้านตาม DIRS · passable(cell) = ผ่านได้ · standable(goal) ตรวจแยก
  function path(from, to, passable) {
    const start = key(...from), goal = key(...to);
    const prev = new Map([[start, null]]); const q = [from];
    while (q.length) {
      const c = q.shift(); const ck = key(...c);
      if (ck === goal) break;
      for (const n of neighbors(c)) {
        const nk = key(...n);
        if (prev.has(nk) || !passable(n)) continue;
        prev.set(nk, ck); q.push(n);
      }
    }
    if (!prev.has(goal)) return null;
    const out = []; let k = goal;
    while (k !== start) { out.push(parse(k)); k = prev.get(k); }
    return out.reverse();
  }
  // R-7-22 สามเหลี่ยม: 3 ช่องติดกันทุกคู่
  function isTriangle(cs) {
    if (cs.length !== 3) return false;
    const ks = new Set(cs.map(c => key(...c))); if (ks.size !== 3) return false;
    return dist(cs[0], cs[1]) === 1 && dist(cs[1], cs[2]) === 1 && dist(cs[0], cs[2]) === 1;
  }
  // สามเหลี่ยมทั้งหมดที่มีช่อง c (6 แบบ)
  function trianglesAt(c) {
    const out = [];
    for (let i = 0; i < 6; i++) out.push([c, add(c, DIRS[i]), add(c, DIRS[(i + 1) % 6])]);
    return out;
  }
  // แนวตรง 3 แกน สำหรับกำแพง (R-7-82)
  function wallLines(c) { return [0, 1, 2].map(i => [c, add(c, DIRS[i]), add(add(c, DIRS[i]), DIRS[i])]); }
  function ray(from, dir, maxR) { const out = []; let c = from; for (let i = 1; i <= maxR; i++) { c = add(c, DIRS[dir]); out.push(c); } return out; }
  return { DIRS, SIDES, key, parse, dist, add, neighbors, px, cmp, radiusFor, depth, cells, baseOf, startZone, camps, slimeCells,
    shrinkCells, onBoard, path, isTriangle, trianglesAt, wallLines, ray, rot };
});
