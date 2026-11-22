// shared/card-schema.js — ตารางคอลัมน์จาก spec หัวข้อ 4.1 (UMD)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CARD_SCHEMA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const KINDS = {
    mage: 'class', ranger: 'class', priest: 'class', guardian: 'class', nightblade: 'class', trapper: 'class',
    blinker: 'hero', switcher: 'hero', architect: 'hero', hunter: 'hero', hexbinder: 'hero', soulkeeper: 'hero',
    commander: 'hero', titan: 'hero', paladin: 'hero', windrunner: 'hero',
    'core-guardian': 'boss', biter: 'creep', bumpkin: 'creep', slime: 'creep',
  };
  return {
    columns: {
      id: { type: 'id', required: true },
      name: { type: 'text', required: true, max: 16 },
      kind: { type: 'enum', values: ['class', 'hero', 'boss', 'creep'], required: true, rule: true },
      hp: { type: 'int', min: 1, max: 8, required: true, rule: true },
      move: { type: 'int', min: 0, max: 4, required: true, rule: true },
      cost: { type: 'int', min: 0, max: 3, required: true, rule: true },
      ability: { type: 'text', required: true, max: 120 },
      tip: { type: 'text', max: 60 },
      image: { type: 'text', internal: true },
      token: { type: 'text', internal: true }, // [ใหม่ v1.1] ภาพตัวเต็มพื้นโปร่งใสบนกระดาน
    },
    secret: [],
    ids: KINDS,
  };
});
