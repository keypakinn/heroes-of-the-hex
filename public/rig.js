// ตัวละครแบบแยกชิ้นส่วน (rig) — หัว ตัว แขน ขา อาวุธ ขยับแยกกันได้
// พิกัดภายในใช้กรอบ 256x320 เท่าภาพ token เดิม (เท้าแตะพื้นที่ y≈300)
// ถ้าภายหลังได้ภาพ AI แยกชิ้น ให้ใส่ใน IMG ด้านล่าง เช่น IMG.paladin = { head: '/cards/rig/paladin/head.webp', ... }
// แต่ละชิ้นจะถูกวาดด้วยภาพแทนโค้ด โดยใช้จุดหมุนเดิม
(function (root) {
  'use strict';
  const O = '#240046', SW = 7, SKIN = '#FFDDC2';
  const IMG = {}; // ภาพแยกชิ้น (ยังว่าง)

  // ---------- ตัวช่วยวาด ----------
  // part: กลุ่มที่หมุนรอบจุด (px,py) แต่ด้านในวาดด้วยพิกัดจริงของกรอบ 256x320
  const part = (cls, px, py, inner) => `<g class="${cls}" data-p="${px},${py}" transform="translate(${px},${py})"><g transform="translate(${-px},${-py})">${inner}</g></g>`;
  const img = (id, name, x, y, w, h) => IMG[id] && IMG[id][name] ? `<image href="${IMG[id][name]}" x="${x}" y="${y}" width="${w}" height="${h}"/>` : null;
  const st = (fill, w) => `fill="${fill}" stroke="${O}" stroke-width="${w || SW}" stroke-linejoin="round"`;

  const eyes = (y, col) => `<g class="rg-eyes"><circle cx="110" cy="${y}" r="6.5" fill="${col || O}"/><circle cx="146" cy="${y}" r="6.5" fill="${col || O}"/></g>` +
    `<g class="rg-eyesX" style="display:none"><path d="M102,${y - 7} l14,14 M102,${y + 7} l14,-14 M138,${y - 7} l14,14 M138,${y + 7} l14,-14" stroke="${O}" stroke-width="5" stroke-linecap="round"/></g>`;
  const smile = `<path d="M113,158 Q128,170 143,158" fill="none" stroke="${O}" stroke-width="5" stroke-linecap="round"/>`;
  const headBase = (skin) => `<circle cx="128" cy="135" r="54" ${st(skin || SKIN)}/>`;
  const robe = (fill, extra) => `<path d="M72,300 C70,226 92,194 128,194 C164,194 186,226 184,300 Z" ${st(fill)}/>${extra || ''}`;
  const arm = (fill, side) => { const x = side === 'F' ? 176 : 80; return `<rect x="${x - 11}" y="212" width="22" height="54" rx="11" ${st(fill, 6)}/><circle cx="${x}" cy="270" r="11" ${st(SKIN, 5)}/>`; };
  const feet = () => part('rg-fL', 108, 300, `<ellipse cx="108" cy="300" rx="16" ry="9" fill="${O}"/>`) + part('rg-fR', 148, 300, `<ellipse cx="148" cy="300" rx="16" ry="9" fill="${O}"/>`);
  const glow = (x, y) => `<circle class="rg-glow" cx="${x}" cy="${y}" r="0" fill="#FFD60A" opacity="0"/>`;

  // อาวุธ (วาดตั้งขึ้นจากมือหน้า ที่จุด 176,270)
  const W = {
    hammer: () => `<rect x="170" y="196" width="12" height="92" rx="4" ${st('#8D6E63', 5)}/><rect x="150" y="180" width="52" height="30" rx="5" ${st('#5C6878', 6)}/>` + glow(176, 180),
    staff: (orb) => `<rect x="171" y="150" width="10" height="150" rx="4" ${st('#8D6E63', 5)}/><circle cx="176" cy="146" r="15" ${st(orb, 6)}/>` + glow(176, 146),
    flag: () => `<rect x="172" y="108" width="8" height="190" rx="3" ${st('#8D6E63', 5)}/>` + part('rg-flag', 180, 112, `<path d="M180,112 L222,126 L180,142 Z" ${st('#E63946', 6)}/>`) + glow(176, 110),
    bow: () => `<path d="M170,212 Q214,270 170,328" fill="none" stroke="#8D6E63" stroke-width="9" stroke-linecap="round"/><path d="M170,212 L170,328" stroke="${O}" stroke-width="3"/>` + glow(176, 270),
    crossbow: () => `<rect x="150" y="262" width="72" height="14" rx="5" ${st('#8D6E63', 5)}/><path d="M214,240 Q226,269 214,298" fill="none" stroke="${O}" stroke-width="7" stroke-linecap="round"/>` + glow(222, 269),
    dagger: () => `<path d="M176,272 L170,210 L176,196 L182,210 Z" ${st('#E0E7EF', 4)}/><rect x="164" y="266" width="24" height="7" rx="3" fill="${O}"/>` + glow(176, 200),
    shield: () => `<path d="M140,228 L212,228 L212,276 Q212,312 176,326 Q140,312 140,276 Z" ${st('#3A86FF', 6)}/><path d="M176,240 V312 M152,268 H200" stroke="#fff" stroke-width="9"/>` + glow(176, 270),
    lantern: () => `<path d="M176,270 V286" stroke="${O}" stroke-width="4"/><rect x="158" y="286" width="36" height="46" rx="8" ${st('#F8F9FA', 6)}/><circle cx="176" cy="309" r="10" fill="#FFD60A"/>` + glow(176, 309),
    fist: () => glow(176, 270),
  };
  const WB = { // อาวุธมือหลัง (มือหลังอยู่ที่ 80,270)
    dagger: () => `<path d="M80,272 L74,210 L80,196 L86,210 Z" ${st('#E0E7EF', 4)}/><rect x="68" y="266" width="24" height="7" rx="3" fill="${O}"/>`,
  };

  // ---------- ตัวละคร ----------
  // type: human | blob | beast | demon · atk: melee | punch | shoot | cast · glow: สีพลัง
  const C = {
    architect: { robe: '#F4A340', wpn: 'hammer', glow: '#FFD60A', hat: `<path d="M74,116 A54,54 0 0 1 182,116 Z" ${st('#FFD60A')}/><rect x="62" y="110" width="132" height="13" rx="6" ${st('#FFD60A', 6)}/>` },
    blinker: { robe: '#3A2E8C', wpn: 'fist', glow: '#9B5DE5', deco: `<path d="M110,250 l4,9 9,1 -7,6 2,9 -8,-5 -8,5 2,-9 -7,-6 9,-1 Z M150,276 l3,7 7,1 -5,4 1,7 -6,-4 -6,4 1,-7 -5,-4 7,-1 Z" fill="#FFD60A"/>`,
      hat: `<path d="M80,102 Q128,76 176,102" fill="none" stroke="#C8B6FF" stroke-width="11" stroke-linecap="round"/>`,
      aura: `<ellipse class="rg-aura" cx="128" cy="220" rx="104" ry="104" fill="none" stroke="#9B5DE5" stroke-width="6" stroke-dasharray="18 12"/>` },
    commander: { robe: '#9B0A0A', wpn: 'flag', glow: '#FFD60A', hat: `<path d="M88,92 V62 L104,80 L118,54 L128,74 L138,54 L152,80 L168,62 V92 Z" ${st('#FFD60A', 6)}/>` },
    guardian: { robe: '#5C6F80', wpn: 'shield', atk: 'punch', glow: '#3A86FF', hat: `<path d="M74,132 A54,54 0 0 1 182,132 L182,120 Q128,106 74,120 Z" ${st('#A9B4C2')}/>` },
    hexbinder: { robe: '#3D6B4A', wpn: 'fist', glow: '#2DC653', hat: `<path d="M74,134 A54,54 0 0 1 182,134 Q128,108 74,134 Z" ${st('#3D6B4A')}/>`,
      aura: `<path class="rg-aura" d="M34,200 q-14,20 0,40 q14,20 0,40 q-14,20 0,40 M222,200 q-14,20 0,40 q14,20 0,40 q-14,20 0,40" fill="none" stroke="#2DC653" stroke-width="8" stroke-linecap="round"/>` },
    hunter: { robe: '#6B4220', wpn: 'crossbow', atk: 'shoot', glow: '#FFD60A', eyeY: 132, hat: `<path d="M74,128 A54,54 0 0 1 182,128 Q150,104 128,112 Q100,104 74,128 Z" ${st('#4A2C17')}/>` },
    mage: { robe: '#6A4C9C', wpn: 'staff', orb: '#FF8C1A', atk: 'cast', glow: '#FF8C1A', hat: `<ellipse cx="128" cy="98" rx="68" ry="13" ${st('#4B3A8C')}/><path d="M84,96 L132,14 L174,96 Z" ${st('#4B3A8C')}/><path d="M132,0 l5,11 12,1 -9,8 3,12 -11,-6 -11,6 3,-12 -9,-8 12,-1 Z" ${st('#FFD60A', 3)}/>` },
    nightblade: { robe: '#1E1B2E', wpn: 'dagger', wpnB: 'dagger', skin: '#1E1B2E', glow: '#9B5DE5', face: `<rect x="84" y="118" width="88" height="32" rx="10" fill="#E8D5B5"/><g class="rg-eyes"><path d="M98,134 H118 M138,134 H158" stroke="${O}" stroke-width="6" stroke-linecap="round"/></g><g class="rg-eyesX" style="display:none"><path d="M100,128 l14,12 M100,140 l14,-12 M140,128 l14,12 M140,140 l14,-12" stroke="${O}" stroke-width="5"/></g>` },
    paladin: { robe: '#FFFFFF', wpn: 'fist', atk: 'punch', glow: '#FFD60A', deco: `<rect x="122" y="206" width="12" height="56" fill="#FFD60A" stroke="${O}" stroke-width="3"/><rect x="108" y="222" width="40" height="11" fill="#FFD60A" stroke="${O}" stroke-width="3"/>`,
      hat: `<path d="M74,124 A54,54 0 0 1 182,124 L182,136 L74,136 Z" ${st('#FFD60A')}/>` },
    priest: { robe: '#F5F0E8', wpn: 'staff', orb: '#FFD60A', glow: '#2DC653', hat: `<ellipse cx="128" cy="70" rx="34" ry="8" fill="none" stroke="#FFD60A" stroke-width="7"/>`,
      deco: `<path d="M44,250 h26 M57,237 v26" stroke="#2DC653" stroke-width="9" stroke-linecap="round" class="rg-aura"/>` },
    ranger: { robe: '#2E6B4E', wpn: 'bow', atk: 'shoot', glow: '#FFD60A', hat: `<path d="M74,134 A54,54 0 0 1 182,134 Q128,108 74,134 Z" ${st('#2E6B4E')}/>` },
    soulkeeper: { robe: '#F8F9FA', wpn: 'lantern', glow: '#FFD60A', hat: `<path d="M80,102 Q128,78 176,102" fill="none" stroke="#BDE0FE" stroke-width="11" stroke-linecap="round"/>` },
    switcher: { robe: '#00BBF9', wpn: 'fist', atk: 'punch', glow: '#00BBF9', deco: `<path d="M128,196 C164,196 186,226 184,300 L128,300 Z" ${st('#FF9F1C')}/>`,
      face: `<rect x="74" y="116" width="108" height="30" rx="8" fill="${O}"/><g class="rg-eyes"><circle cx="110" cy="131" r="7" fill="#fff"/><circle cx="146" cy="131" r="7" fill="#fff"/></g><g class="rg-eyesX" style="display:none"><path d="M103,124 l14,14 M103,138 l14,-14 M139,124 l14,14 M139,138 l14,-14" stroke="#fff" stroke-width="5"/></g>` + smile },
    titan: { robe: '#6A7580', wpn: 'fist', atk: 'punch', glow: '#FFD60A', big: true, hat: `<path d="M74,134 A54,54 0 0 1 182,134 L182,122 Q128,108 74,122 Z" ${st('#4A525C')}/>` },
    trapper: { robe: '#6B4E35', wpn: 'fist', glow: '#9B5DE5', deco: `<rect x="80" y="262" width="96" height="14" fill="#7B2CBF" stroke="${O}" stroke-width="4"/>` },
    windrunner: { robe: '#FF9F1C', wpn: 'fist', atk: 'punch', glow: '#FF9F1C', run: true, hat: `<path d="M74,112 Q128,90 182,104" fill="none" stroke="#E85D04" stroke-width="10" stroke-linecap="round"/><path d="M176,104 L214,86 L200,112 Z" ${st('#E85D04', 4)}/>`,
      aura: `<path class="rg-aura" d="M14,226 h34 M24,250 h30 M14,274 h34" stroke="#FF9F1C" stroke-width="7" stroke-linecap="round"/>` },
    biter: { type: 'blob', col: '#4CC9A0', glow: '#4CC9A0' },
    slime: { type: 'blob', col: '#44B811', glow: '#44B811', big: true },
    bumpkin: { type: 'beast', glow: '#FF9F1C' },
    'core-guardian': { type: 'demon', glow: '#FF8C1A' },
  };

  function human(id, c) {
    const armB = part('rg-aB', 80, 218, (c.big ? `<rect x="56" y="200" width="44" height="36" rx="10" ${st('#4A525C', 6)}/>` : '') + arm(c.robe, 'B') + (c.wpnB ? part('rg-wB', 80, 270, WB[c.wpnB]()) : ''));
    const head = part('rg-head', 128, 194, (img(id, 'head', 60, 40, 136, 160) || (headBase(c.skin) + (c.face || eyes(c.eyeY || 135) + smile) + (c.hat || ''))));
    const armF = part('rg-aF', 176, 218, (c.big ? `<rect x="156" y="200" width="44" height="36" rx="10" ${st('#4A525C', 6)}/>` : '') + arm(c.robe, 'F') + part('rg-wF', 176, 270, W[c.wpn](c.orb)));
    const torso = img(id, 'body', 64, 190, 128, 116) || robe(c.robe, c.deco);
    return (c.aura || '') + part('rg-body', 128, 300, armB + feet() + torso + head + armF);
  }
  function blob(id, c) {
    const big = !!c.big;
    const body = big
      ? `<path d="M40,300 C40,186 88,150 128,150 C168,150 216,186 216,300 Q196,286 180,300 Q160,286 144,300 Q128,286 112,300 Q96,286 80,300 Q62,286 40,300 Z" ${st(c.col)}/><ellipse cx="94" cy="188" rx="16" ry="9" fill="#fff" opacity=".6"/>`
      : `<path d="M58,300 C58,204 96,178 128,178 C160,178 198,204 198,300 Z" ${st(c.col)}/>`;
    const ey = big ? 236 : 236;
    const face = `<g class="rg-eyes"><circle cx="106" cy="${ey}" r="${big ? 9 : 7}" fill="${O}"/><circle cx="150" cy="${ey}" r="${big ? 9 : 7}" fill="${O}"/></g><g class="rg-eyesX" style="display:none"><path d="M98,${ey - 8} l16,16 M98,${ey + 8} l16,-16 M142,${ey - 8} l16,16 M142,${ey + 8} l16,-16" stroke="${O}" stroke-width="5"/></g>`;
    const jaw = big ? part('rg-jaw', 128, 266, `<path d="M114,262 Q128,272 142,262" fill="none" stroke="${O}" stroke-width="5" stroke-linecap="round"/>`)
      : part('rg-jaw', 128, 262, `<path d="M100,258 Q128,280 156,258 Z" fill="${O}"/><path d="M106,259 l5,10 5,-9 5,10 5,-10 5,10 5,-10 5,10 5,-10 5,9" fill="#fff" stroke="${O}" stroke-width="2"/>`);
    return part('rg-body', 128, 300, (img(id, 'body', 40, 150, 176, 152) || body) + face + jaw + glow(128, 200));
  }
  function beast(id) { // Bumpkin วัวด้านข้าง หันขวา
    const leg = (cls, x) => part(cls, x, 250, `<rect x="${x - 8}" y="246" width="16" height="50" rx="6" ${st('#7A4E2D', 5)}/><rect x="${x - 9}" y="290" width="18" height="10" rx="3" fill="${O}"/>`);
    const head = part('rg-head', 178, 214, `<path d="M178,190 q10,-24 -4,-38 M210,190 q-10,-24 4,-38" fill="none" stroke="#F1E3C8" stroke-width="9" stroke-linecap="round"/><ellipse cx="194" cy="214" rx="32" ry="30" ${st('#9C6A40')}/><ellipse cx="208" cy="230" rx="16" ry="11" ${st('#D8A47F', 4)}/>` +
      `<g class="rg-eyes"><circle cx="190" cy="206" r="5.5" fill="${O}"/></g><g class="rg-eyesX" style="display:none"><path d="M184,200 l12,12 M184,212 l12,-12" stroke="${O}" stroke-width="4"/></g>` + glow(220, 214));
    return part('rg-body', 128, 300, leg('rg-l1', 84) + leg('rg-l3', 150) + `<path d="M58,214 q-24,4 -26,30" fill="none" stroke="${O}" stroke-width="6" stroke-linecap="round"/><ellipse cx="118" cy="226" rx="66" ry="42" ${st('#9C6A40')}/>` + leg('rg-l2', 104) + leg('rg-l4', 170) + head);
  }
  function demon(id) { // Core Guardian
    const wing = (cls, px, dir) => part(cls, px, 170, `<path d="M${px},170 L${px + dir * 120},86 L${px + dir * 104},150 L${px + dir * 124},196 L${px + dir * 88},206 L${px + dir * 96},246 L${px},220 Z" ${st('#9B0A0A')}/>`);
    const head = part('rg-head', 128, 150, `<path d="M96,92 L84,54 L110,80 Z M160,92 L172,54 L146,80 Z" ${st('#FFD60A', 5)}/><circle cx="128" cy="110" r="44" ${st('#D00000')}/>` +
      `<g class="rg-eyes"><ellipse cx="112" cy="104" rx="8" ry="7" fill="#FFD60A"/><ellipse cx="144" cy="104" rx="8" ry="7" fill="#FFD60A"/></g><g class="rg-eyesX" style="display:none"><path d="M104,96 l16,16 M104,112 l16,-16 M136,96 l16,16 M136,112 l16,-16" stroke="#FFD60A" stroke-width="5"/></g>` +
      part('rg-jaw', 128, 128, `<path d="M112,126 Q128,138 144,126" fill="none" stroke="${O}" stroke-width="5" stroke-linecap="round"/>`) +
      `<path class="rg-flame" d="M128,134 L96,240 Q128,262 160,240 Z" fill="#FF8C1A" stroke="#FEE440" stroke-width="6" opacity="0"/>`);
    const armD = (cls, px, dir) => part(cls, px, 200, `<rect x="${px - 12}" y="196" width="24" height="56" rx="12" ${st('#D00000', 6)}/><path d="M${px - 10},252 l-4,12 M${px},254 v12 M${px + 10},252 l4,12" stroke="#FFD60A" stroke-width="5" stroke-linecap="round"/>`);
    return part('rg-body', 128, 300, wing('rg-wL', 100, -1) + wing('rg-wR', 156, 1) + feet() + `<ellipse cx="128" cy="232" rx="62" ry="68" ${st('#D00000')}/><ellipse cx="128" cy="248" rx="34" ry="40" fill="#F25C54"/>` +
      armD('rg-aB', 72, -1) + armD('rg-aF', 184, 1) + head + glow(128, 150));
  }

  function inner(id) {
    const c = C[id] || C.paladin;
    const t = c.type || 'human';
    return t === 'blob' ? blob(id, c) : t === 'beast' ? beast(id) : t === 'demon' ? demon(id) : human(id, c);
  }
  // คืนกลุ่ม SVG ของตัวละคร ขนาดกว้าง w สูง h ในหน่วยกระดาน (เท้าอยู่ที่ y=+0.12 เหมือนภาพเดิม)
  function svg(id, w, h) {
    return `<g class="rig" transform="translate(${(-w / 2).toFixed(3)},${(-h + 0.12).toFixed(3)}) scale(${(w / 256).toFixed(5)})"><g class="rg-face">${inner(id)}</g></g>`;
  }

  // ---------- ท่าทาง ----------
  const clamp = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const ease = (x) => x * x * (3 - 2 * x);
  const bell = (p) => Math.sin(Math.PI * clamp(p));
  // ระยะเวลามาตรฐานของแต่ละท่า (ms)
  const DUR = { melee: 520, punch: 440, shoot: 560, cast: 720, block: 620, crouch: 560, vanish: 520, warp: 520, rally: 760, hurt: 420, die: 900, rise: 520, fire: 760 };

  function base(c, t, ph) {
    const b = (Math.sin(t * 3.1 + ph) + 1) / 2;
    return { x: 0, y: -3 * b, rot: 0, sx: 1 - 0.012 * b, sy: 1 + 0.02 * b, head: Math.sin(t * 1.3 + ph) * 2, aF: 10 + 3 * Math.sin(t * 3.1 + ph), aB: -10 - 3 * Math.sin(t * 3.1 + ph), ww: 4 * Math.sin(t * 2 + ph), wwB: 0,
      fL: [0, 0], fR: [0, 0], l: [0, 0, 0, 0], wing: 0, jaw: 0, flag: 6 * Math.sin(t * 5 + ph), flame: 0, op: 1, x_: false, glowR: 0, glowO: 0, glowC: c.glow, aura: 0.75 + 0.25 * Math.sin(t * 4 + ph) };
  }

  function pose(id, act, p, t, ph) {
    const c = C[id] || C.paladin; const type = c.type || 'human';
    const q = base(c, t, ph || 0);
    if (type === 'demon') q.wing = 6 * Math.sin(t * 2.4 + ph);
    if (act === 'walk') {
      const run = c.run; const f = run ? 18 : 13; const s = Math.sin(t * f), s2 = Math.cos(t * f);
      if (type === 'human' || type === 'demon') {
        q.fL = [s * 12, -Math.max(0, s2) * 12]; q.fR = [-s * 12, -Math.max(0, -s2) * 12];
        q.aF = 10 - s * (run ? 40 : 26); q.aB = -10 + s * (run ? 40 : 26); q.rot = run ? 12 : 4; q.y = -Math.abs(s2) * 5;
        q.ww = run ? -20 : 0; if (type === 'demon') q.wing = 14 * s;
      } else if (type === 'beast') { q.l = [s * 22, -s * 22, -s * 22, s * 22]; q.y = -Math.abs(s2) * 5; q.head = s * 4; }
      else { const h = Math.abs(s); q.sx = 1 + 0.14 * (1 - h) - 0.06; q.sy = 1 - 0.14 * (1 - h) + 0.08; q.y = -h * 10; }
      return q;
    }
    if (act === 'idle') return q;
    const k = bell(p);
    if (type === 'blob') {
      if (act === 'melee' || act === 'punch' || act === 'shoot' || act === 'cast') { const a = p < 0.4 ? ease(p / 0.4) : 1 - ease((p - 0.4) / 0.6); q.sx = 1 + 0.25 * a - 0.1 * (p < 0.4 ? a : 0); q.sy = 1 - 0.18 * a; q.rot = 8 * a; q.jaw = 1 * a; q.x = 10 * a; }
      else if (act === 'hurt') { q.sx = 1 + 0.2 * k; q.sy = 1 - 0.22 * k; q.x = -10 * k; q.x_ = k > 0.15; }
      else if (act === 'die') { const a = ease(clamp(p / 0.7)); q.sx = 1 + 0.5 * a; q.sy = 1 - 0.85 * a; q.x_ = true; q.op = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; }
      else if (act === 'rise') { const a = ease(p); q.sx = 1.5 - 0.5 * a; q.sy = 0.15 + 0.85 * a; q.op = a; }
      return q;
    }
    if (type === 'beast') {
      if (act === 'melee' || act === 'punch') { const a = p < 0.45 ? -ease(p / 0.45) * 0.5 : ease(clamp((p - 0.45) / 0.2)) * (1 - clamp((p - 0.7) / 0.3)); q.head = 30 * Math.max(0, a); q.x = 26 * a; q.rot = 8 * a; q.l = [20 * a, -20 * a, 20 * a, -20 * a]; }
      else if (act === 'hurt') { q.x = -10 * k; q.rot = -8 * k; q.x_ = k > 0.15; }
      else if (act === 'die') { const a = ease(clamp(p / 0.6)); q.rot = 90 * a; q.y = 0; q.x_ = true; q.op = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; }
      else if (act === 'rise') { const a = ease(p); q.rot = 90 * (1 - a); q.op = a; }
      return q;
    }
    if (type === 'demon') {
      if (act === 'fire' || act === 'melee' || act === 'cast') {
        const a = p < 0.35 ? ease(p / 0.35) : 1 - ease(clamp((p - 0.75) / 0.25));
        const shot = p >= 0.35 && p < 0.8 ? 1 : 0;
        q.head = shot ? 6 : -12 * a; q.wing = -24 * a; q.jaw = a; q.flame = shot * (1 - clamp((p - 0.65) / 0.15)); q.aF = -60 * a; q.aB = 60 * a; q.y = -8 * a;
      } else if (act === 'hurt') { q.x = -8 * k; q.rot = -6 * k; q.wing = 18 * k; q.x_ = k > 0.15; }
      else if (act === 'die') { const a = ease(clamp(p / 0.7)); q.rot = -70 * a; q.wing = 30 * a; q.x_ = true; q.op = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; }
      else if (act === 'rise') { const a = ease(p); q.sy = 0.4 + 0.6 * a; q.op = a; }
      return q;
    }
    // ---- คน ----
    if (act === 'melee') { // เงื้ออาวุธเหนือหัวแล้วฟันลง
      if (p < 0.38) { const a = ease(p / 0.38); q.aF = 10 + 150 * a; q.ww = -45 * a; q.rot = -7 * a; q.x = -4 * a; q.head = -4 * a; q.aB = -10 - 20 * a; }
      else if (p < 0.6) { const a = ease((p - 0.38) / 0.22); q.aF = 160 - 245 * a; q.ww = -45 + 160 * a; q.rot = -7 + 19 * a; q.x = -4 + 16 * a; q.aB = -30 + 40 * a; q.fL = [-6 * a, 0]; q.fR = [10 * a, 0]; }
      else { const a = ease((p - 0.6) / 0.4); q.aF = -85 + 95 * a; q.ww = 115 * (1 - a); q.rot = 12 * (1 - a); q.x = 12 * (1 - a); q.aB = 10 - 20 * a; q.fL = [-6 * (1 - a), 0]; q.fR = [10 * (1 - a), 0]; }
      if (c.wpnB) q.wwB = q.ww * 0.6;
    } else if (act === 'punch') { // ชกตรง
      if (p < 0.35) { const a = ease(p / 0.35); q.aF = 10 + 40 * a; q.rot = -6 * a; q.x = -6 * a; }
      else if (p < 0.55) { const a = ease((p - 0.35) / 0.2); q.aF = 50 - 145 * a; q.rot = -6 + 18 * a; q.x = -6 + 22 * a; q.fR = [12 * a, 0]; q.glowR = 18 * a; q.glowO = 0.8 * a; }
      else { const a = ease((p - 0.55) / 0.45); q.aF = -95 + 105 * a; q.rot = 12 * (1 - a); q.x = 16 * (1 - a); q.fR = [12 * (1 - a), 0]; q.glowR = 18 * (1 - a); q.glowO = 0.8 * (1 - a); }
      q.ww = 0;
    } else if (act === 'shoot') { // ยกอาวุธเล็ง ดึง แล้วปล่อย
      const up = ease(clamp(p / 0.3));
      q.aF = 10 - 100 * up; q.ww = 0; q.rot = 0;
      if (p < 0.5) { const a = ease(clamp((p - 0.15) / 0.35)); q.aB = -10 - 80 * up + 30 * a; q.head = -3 * up; }
      else { const a = ease(clamp((p - 0.5) / 0.15)); q.aB = -60 + 30 * a; q.rot = -6 * a * (1 - clamp((p - 0.7) / 0.3)); q.x = -6 * a * (1 - clamp((p - 0.7) / 0.3)); q.glowR = 14 * (1 - clamp((p - 0.5) / 0.3)); q.glowO = q.glowR / 14; }
      if (p > 0.8) { const a = ease((p - 0.8) / 0.2); q.aF = -90 + 100 * a; q.aB = -30 + 20 * a; }
    } else if (act === 'cast') { // ยกสองมือขึ้น แสงพลังที่ปลายอาวุธ
      const a = p < 0.3 ? ease(p / 0.3) : p < 0.75 ? 1 : 1 - ease((p - 0.75) / 0.25);
      q.aF = 10 - 150 * a; q.aB = -10 + 150 * a; q.ww = 0; q.head = -6 * a; q.y = -10 * a; q.sy = 1 + 0.04 * a;
      const g = p < 0.3 ? 0 : p < 0.75 ? Math.sin(Math.PI * (p - 0.3) / 0.45) : 0; q.glowR = 10 + 26 * g; q.glowO = 0.9 * g; q.aura = 1;
    } else if (act === 'block') { // ยกโล่ขึ้นตั้งรับ
      const a = p < 0.25 ? ease(p / 0.25) : p < 0.75 ? 1 : 1 - ease((p - 0.75) / 0.25);
      q.aF = 10 - 75 * a; q.ww = 0; q.rot = -4 * a; q.sy = 1 - 0.05 * a; q.sx = 1 + 0.03 * a; q.glowR = 30 * a; q.glowO = 0.5 * a * (p > 0.25 && p < 0.75 ? 1 : 0);
    } else if (act === 'crouch') { // ก้มวางกับดัก
      const a = p < 0.35 ? ease(p / 0.35) : p < 0.65 ? 1 : 1 - ease((p - 0.65) / 0.35);
      q.rot = 18 * a; q.sy = 1 - 0.12 * a; q.aF = 10 - 50 * a; q.aB = -10 - 40 * a; q.head = 8 * a; q.glowR = p > 0.35 && p < 0.65 ? 18 : 0; q.glowO = q.glowR ? 0.8 : 0;
    } else if (act === 'vanish') { // ย่อตัวแล้วหายเข้าเงา
      const a = p < 0.4 ? ease(p / 0.4) : 1 - ease((p - 0.4) / 0.6);
      q.sy = 1 - 0.15 * a; q.sx = 1 + 0.08 * a; q.rot = 6 * a; q.aF = 10 - 40 * a; q.aB = -10 + 40 * a; q.op = 1 - 0.6 * ease(clamp(p / 0.6));
    } else if (act === 'warp') { // หดหายแล้วโผล่ที่ใหม่
      const a = p < 0.5 ? 1 - ease(p / 0.5) : ease((p - 0.5) / 0.5);
      q.sx = 0.1 + 0.9 * a; q.sy = 0.1 + 0.9 * a + 0.3 * (1 - a); q.op = a; q.aura = 1; q.aF = 10 - 120 * (1 - a); q.aB = -10 + 120 * (1 - a);
    } else if (act === 'rally') { // ชูธงโบก กระโดด
      const a = p < 0.25 ? ease(p / 0.25) : p < 0.8 ? 1 : 1 - ease((p - 0.8) / 0.2);
      q.aF = 10 - 165 * a; q.ww = 0; q.flag = 30 * Math.sin(p * 30) * a; q.y = -22 * Math.abs(Math.sin(Math.PI * clamp((p - 0.2) / 0.3))) * (p > 0.2 && p < 0.5 ? 1 : 0); q.aB = -10 + 60 * a; q.glowR = 26 * a; q.glowO = 0.6 * a;
    } else if (act === 'hurt') { // สะดุ้งถอยหลัง
      q.rot = -14 * k; q.x = -10 * k; q.head = -12 * k; q.aF = 10 + 35 * k; q.aB = -10 - 35 * k; q.ww = 10 * k; q.x_ = k > 0.15; q.sy = 1 - 0.04 * k;
    } else if (act === 'die') { // ล้มหงายแล้วจางหาย
      const a = ease(clamp(p / 0.6)); q.rot = -88 * a; q.x = -18 * a; q.y = 6 * a; q.aF = 10 + 70 * a; q.aB = -10 + 50 * a; q.fL = [10 * a, -6 * a]; q.fR = [24 * a, -14 * a]; q.head = -10 * a; q.x_ = p > 0.15; q.op = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; q.ww = 40 * a;
    } else if (act === 'rise') { // เกิดใหม่: ลุกจากพื้นพร้อมแสง
      const a = ease(p); q.sy = 0.2 + 0.8 * a; q.sx = 1.3 - 0.3 * a; q.op = a; q.aF = 10 - 140 * (1 - a); q.aB = -10 + 140 * (1 - a); q.glowR = 30 * (1 - a); q.glowO = 0.8 * (1 - a);
    }
    return q;
  }

  // ---------- ใส่ท่าลง DOM ----------
  function refs(el) {
    if (el._rig && el._rig.root && el._rig.root.isConnected) return el._rig;
    const r = { root: el.querySelector('.rig') }; if (!r.root) return null;
    for (const k of ['face', 'body', 'head', 'aF', 'aB', 'wF', 'wB', 'fL', 'fR', 'l1', 'l2', 'l3', 'l4', 'wL', 'wR', 'jaw', 'flag']) {
      const e = r.root.querySelector('.rg-' + k); if (e) { r[k] = e; const d = e.getAttribute('data-p'); if (d) e._p = d.split(',').map(Number); }
    }
    r.eyes = r.root.querySelectorAll('.rg-eyes'); r.eyesX = r.root.querySelectorAll('.rg-eyesX');
    r.glow = r.root.querySelector('.rg-glow'); r.flame = r.root.querySelector('.rg-flame'); r.aura = r.root.querySelectorAll('.rg-aura');
    el._rig = r; return r;
  }
  const rt = (e, a, dx, dy) => { if (!e) return; const p = e._p; e.setAttribute('transform', `translate(${(p[0] + (dx || 0)).toFixed(1)},${(p[1] + (dy || 0)).toFixed(1)}) rotate(${a.toFixed(1)})`); };
  function apply(el, id, act, p, t, face, ph) {
    const r = refs(el); if (!r) return;
    const q = pose(id, act || 'idle', p || 0, t / 1000, ph || 0);
    r.face.setAttribute('transform', face < 0 ? 'translate(256,0) scale(-1,1)' : '');
    const b = r.body._p;
    r.body.setAttribute('transform', `translate(${(b[0] + q.x).toFixed(1)},${(b[1] + q.y).toFixed(1)}) rotate(${q.rot.toFixed(1)}) scale(${q.sx.toFixed(3)},${q.sy.toFixed(3)})`);
    rt(r.head, q.head); rt(r.aF, q.aF); rt(r.aB, q.aB); rt(r.wF, q.ww - q.aF); rt(r.wB, q.wwB - q.aB);
    rt(r.fL, 0, q.fL[0], q.fL[1]); rt(r.fR, 0, q.fR[0], q.fR[1]);
    rt(r.l1, q.l[0]); rt(r.l2, q.l[1]); rt(r.l3, q.l[2]); rt(r.l4, q.l[3]);
    rt(r.wL, q.wing); rt(r.wR, -q.wing); rt(r.jaw, 0, 0, 0); if (r.jaw) r.jaw.setAttribute('transform', r.jaw.getAttribute('transform') + ` scale(${(1 + 0.25 * q.jaw).toFixed(2)},${(1 + 1.6 * q.jaw).toFixed(2)})`);
    rt(r.flag, q.flag);
    if (r.flame) r.flame.setAttribute('opacity', q.flame.toFixed(2));
    for (const e of r.eyes) e.style.display = q.x_ ? 'none' : '';
    for (const e of r.eyesX) e.style.display = q.x_ ? '' : 'none';
    if (r.glow) { r.glow.setAttribute('r', q.glowR.toFixed(1)); r.glow.setAttribute('opacity', q.glowO.toFixed(2)); r.glow.setAttribute('fill', q.glowC || '#FFD60A'); }
    for (const e of r.aura) e.setAttribute('opacity', q.aura.toFixed(2));
    r.root.setAttribute('opacity', q.op.toFixed(2));
  }
  // หน่วงเวลาไม่ให้ทุกตัวหายใจพร้อมกัน
  function phase(key) { let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0; return ((h >>> 0) % 1000) / 1000 * Math.PI * 2; }
  // ท่าโจมตีปกติของตัวละคร
  function attackOf(id) { const c = C[id] || {}; if (c.type === 'demon') return 'fire'; if (c.type) return 'melee'; return c.wpn === 'fist' ? 'punch' : 'melee'; }

  root.RIG = { svg, apply, pose, phase, attackOf, DUR, IMG, CHARS: C };
})(typeof window !== 'undefined' ? window : globalThis);
