/* ============================================================================
 * ALICRAFT — data.js
 * Foundation layer (no engine deps): global namespace, settings, block &
 * item definitions, procedural texture atlas, Web-Audio synthesizer, recipes.
 *
 * Loaded BEFORE engine.js and game.js. Exposes everything on window.AC.
 * Works from file:// (no ES modules, no fetch of local files).
 * ========================================================================== */
window.AC = window.AC || {};

/* ---------------------------------------------------------------------------
 * 1. DEFAULT SETTINGS  (persisted to localStorage by game.js)
 * ------------------------------------------------------------------------- */
AC.SETTINGS_DEFAULTS = {
  sensitivity: 0.0023,   // mouse look speed
  invertY: false,
  fov: 74,
  renderDistance: 6,     // in chunks (radius)
  shadowQuality: 'high', // 'off' | 'low' | 'med' | 'high'
  graphics: 'high',      // 'low' | 'med' | 'high'
  masterVolume: 0.5,
  soundEnabled: true,
  showFps: true
};

AC.GRAPHICS_PRESETS = {
  low:  { renderDistance: 3, shadowQuality: 'off', fog: 0.035, pixelRatioCap: 1 },
  med:  { renderDistance: 5, shadowQuality: 'low', fog: 0.022, pixelRatioCap: 1.5 },
  high: { renderDistance: 7, shadowQuality: 'high', fog: 0.014, pixelRatioCap: 2 }
};

/* ---------------------------------------------------------------------------
 * 2. TILE ATLAS  (256x256, 16x16 tiles => 16 columns x 16 rows = 256 tiles)
 *    Each block references tile names for its faces; the mesher maps names
 *    to UV rectangles. Procedurally drawn so the game is fully self-contained.
 * ------------------------------------------------------------------------- */
AC.TILES = {
  grass_top: 0, grass_side: 1, dirt: 2, stone: 3, cobble: 4,
  sand: 5, gravel: 6, log_top: 7, log_side: 8, planks: 9,
  leaves: 10, coal_ore: 11, iron_ore: 12, gold_ore: 13, diamond_ore: 14,
  bedrock: 15, glass: 16, water: 17, craft_top: 18, craft_side: 19,
  furnace_top: 20, furnace_side: 21, furnace_front: 22, chest_top: 23, chest_side: 24,
  brick: 25, snow: 26, planks_birch: 27, log_birch_top: 28, log_birch_side: 29,
  leaves_birch: 30, sandstone: 31
};

// Small deterministic PRNG for texture noise (seeded per tile).
function _rng(seed) {
  let s = seed | 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function _tileCanvas(draw) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 16;
  const ctx = c.getContext('2d');
  draw(ctx);
  return c;
}

// Drawers return a 16x16 canvas for a given tile name.
AC._drawTile = function (name) {
  const r = _rng(name.length * 91 + name.charCodeAt(0) * 7 + name.charCodeAt(name.length - 1));
  function noise(ctx, lo, hi) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const v = r();
        if (v < 0.18) { ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x, y, 1, 1); }
        else if (v > 0.82) { ctx.fillStyle = 'rgba(0,0,0,0.14)'; ctx.fillRect(x, y, 1, 1); }
      }
    }
  }
  function fill(ctx, hex) { ctx.fillStyle = hex; ctx.fillRect(0, 0, 16, 16); }
  function spots(ctx, color, cells) {
    ctx.fillStyle = color;
    cells.forEach(([x, y, s]) => ctx.fillRect(x, y, s, s));
  }

  switch (name) {
    case 'grass_top':
      return _tileCanvas(ctx => { fill(ctx, '#5b9c3a'); noise(ctx); });
    case 'grass_side':
      return _tileCanvas(ctx => {
        fill(ctx, '#7a5a3a'); noise(ctx);
        ctx.fillStyle = '#5b9c3a'; ctx.fillRect(0, 0, 16, 4);
        for (let x = 0; x < 16; x += 2) { ctx.fillRect(x, 4, 1, 2 + ((x * 3) % 3)); }
      });
    case 'dirt':
      return _tileCanvas(ctx => { fill(ctx, '#8a5a33'); noise(ctx); });
    case 'stone':
      return _tileCanvas(ctx => { fill(ctx, '#8a8a8a'); noise(ctx); });
    case 'cobble':
      return _tileCanvas(ctx => {
        fill(ctx, '#7a7a7a');
        ctx.fillStyle = '#5f5f5f';
        for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x += 4) {
          if (r() < 0.5) ctx.fillRect(x + 1, y + 1, 3, 3);
        }
        noise(ctx);
      });
    case 'sand':
      return _tileCanvas(ctx => { fill(ctx, '#e6d8a0'); noise(ctx); });
    case 'gravel':
      return _tileCanvas(ctx => {
        fill(ctx, '#9a9088');
        for (let i = 0; i < 14; i++) {
          ctx.fillStyle = r() < 0.5 ? '#6f665e' : '#b8afa6';
          ctx.fillRect(Math.floor(r() * 14), Math.floor(r() * 14), 2, 2);
        }
        noise(ctx);
      });
    case 'log_top':
      return _tileCanvas(ctx => {
        fill(ctx, '#9c7a4a');
        ctx.strokeStyle = '#6b4a26'; ctx.lineWidth = 1;
        for (let rad = 2; rad <= 7; rad += 2) {
          ctx.beginPath(); ctx.arc(8, 8, rad, 0, Math.PI * 2); ctx.stroke();
        }
      });
    case 'log_side':
      return _tileCanvas(ctx => {
        fill(ctx, '#6b4a26');
        ctx.fillStyle = '#4a311a';
        for (let x = 1; x < 16; x += 4) ctx.fillRect(x, 0, 2, 16);
        noise(ctx);
      });
    case 'planks':
      return _tileCanvas(ctx => {
        fill(ctx, '#b5853d');
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        for (let y = 0; y < 16; y += 4) ctx.fillRect(0, y, 16, 1);
        for (let x = 0; x < 16; x += 8) ctx.fillRect(x, 0, 1, 16);
        noise(ctx);
      });
    case 'leaves':
      return _tileCanvas(ctx => {
        ctx.clearRect(0, 0, 16, 16);
        ctx.fillStyle = '#2f7d28';
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          if (r() < 0.82) {
            ctx.fillStyle = r() < 0.5 ? '#3a9c30' : '#266a1f';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      });
    case 'coal_ore':
      return _tileCanvas(ctx => { fill(ctx, '#8a8a8a'); noise(ctx); spots(ctx, '#1a1a1a', [[3, 3, 2], [9, 4, 3], [5, 10, 2], [11, 11, 2]]); });
    case 'iron_ore':
      return _tileCanvas(ctx => { fill(ctx, '#8a8a8a'); noise(ctx); spots(ctx, '#c9a17a', [[3, 3, 2], [9, 4, 3], [5, 10, 2], [11, 11, 2]]); });
    case 'gold_ore':
      return _tileCanvas(ctx => { fill(ctx, '#8a8a8a'); noise(ctx); spots(ctx, '#f2d34a', [[3, 3, 2], [9, 4, 3], [5, 10, 2], [11, 11, 2]]); });
    case 'diamond_ore':
      return _tileCanvas(ctx => { fill(ctx, '#8a8a8a'); noise(ctx); spots(ctx, '#5be0d8', [[3, 3, 2], [9, 4, 3], [5, 10, 2], [11, 11, 2]]); });
    case 'bedrock':
      return _tileCanvas(ctx => {
        fill(ctx, '#3a3a3a');
        for (let i = 0; i < 20; i++) {
          ctx.fillStyle = r() < 0.5 ? '#222' : '#555';
          ctx.fillRect(Math.floor(r() * 15), Math.floor(r() * 15), 2, 2);
        }
      });
    case 'glass':
      return _tileCanvas(ctx => {
        ctx.clearRect(0, 0, 16, 16);
        ctx.strokeStyle = 'rgba(180,220,255,0.85)'; ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, 15, 15);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath(); ctx.moveTo(2, 2); ctx.lineTo(6, 6); ctx.stroke();
      });
    case 'water':
      return _tileCanvas(ctx => {
        fill(ctx, '#2f6fd6');
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x += 4) {
          if (r() < 0.4) ctx.fillRect(x, y, 4, 1);
        }
      });
    case 'craft_top':
      return _tileCanvas(ctx => { fill(ctx, '#9c6b32'); ctx.strokeStyle = '#5a3a18'; for (let i = 0; i <= 16; i += 4) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 16); ctx.moveTo(0, i); ctx.lineTo(16, i); ctx.stroke(); } });
    case 'craft_side':
      return _tileCanvas(ctx => { fill(ctx, '#8a5a26'); ctx.fillStyle = '#5a3a18'; ctx.fillRect(0, 0, 16, 4); ctx.fillRect(0, 8, 16, 1); noise(ctx); });
    case 'furnace_top':
      return _tileCanvas(ctx => { fill(ctx, '#6f6f6f'); ctx.fillStyle = '#333'; ctx.fillRect(4, 4, 8, 8); noise(ctx); });
    case 'furnace_side':
      return _tileCanvas(ctx => { fill(ctx, '#6f6f6f'); noise(ctx); });
    case 'furnace_front':
      return _tileCanvas(ctx => { fill(ctx, '#6f6f6f'); ctx.fillStyle = '#1a1a1a'; ctx.fillRect(4, 6, 8, 7); ctx.fillStyle = '#ff8c24'; ctx.fillRect(5, 9, 6, 3); });
    case 'chest_top':
      return _tileCanvas(ctx => { fill(ctx, '#9c6b32'); ctx.strokeStyle = '#5a3a18'; ctx.strokeRect(1, 1, 14, 14); });
    case 'chest_side':
      return _tileCanvas(ctx => { fill(ctx, '#8a5a26'); ctx.fillStyle = '#5a3a18'; ctx.fillRect(0, 6, 16, 4); noise(ctx); });
    case 'brick':
      return _tileCanvas(ctx => { fill(ctx, '#9c4a3a'); ctx.strokeStyle = 'rgba(0,0,0,0.3)'; for (let y = 0; y < 16; y += 4) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(16, y); ctx.stroke(); } for (let y = 0; y < 16; y += 4) { const off = (y / 4) % 2 ? 0 : 4; ctx.beginPath(); ctx.moveTo(off + 8, y); ctx.lineTo(off + 8, y + 4); ctx.stroke(); } });
    case 'snow':
      return _tileCanvas(ctx => { fill(ctx, '#f4f8ff'); noise(ctx); });
    case 'planks_birch':
      return _tileCanvas(ctx => { fill(ctx, '#d8c089'); ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < 16; y += 4) ctx.fillRect(0, y, 16, 1); noise(ctx); });
    case 'log_birch_top':
      return _tileCanvas(ctx => { fill(ctx, '#d8c089'); ctx.strokeStyle = '#b59a5e'; ctx.beginPath(); ctx.arc(8, 8, 5, 0, Math.PI * 2); ctx.stroke(); });
    case 'log_birch_side':
      return _tileCanvas(ctx => { fill(ctx, '#d8c089'); ctx.fillStyle = '#7a6a3a'; for (let x = 2; x < 16; x += 6) ctx.fillRect(x, 0, 1, 16); noise(ctx); });
    case 'leaves_birch':
      return _tileCanvas(ctx => {
        ctx.clearRect(0, 0, 16, 16);
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          if (r() < 0.8) { ctx.fillStyle = r() < 0.5 ? '#7aa84a' : '#5c8232'; ctx.fillRect(x, y, 1, 1); }
        }
      });
    case 'sandstone':
      return _tileCanvas(ctx => { fill(ctx, '#d8c890'); ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, 4, 16, 1); ctx.fillRect(0, 11, 16, 1); noise(ctx); });
    default:
      return _tileCanvas(ctx => { fill(ctx, '#ff00ff'); });
  }
};

// Build the atlas canvas + THREE texture + a UV lookup helper.
AC.buildAtlas = function (THREE) {
  const SIZE = 256, COLS = 16, TILE = 16;
  const atlas = document.createElement('canvas');
  atlas.width = SIZE; atlas.height = SIZE;
  const ctx = atlas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const uv = {}; // tileName -> [u0, v0, u1, v1]
  Object.keys(AC.TILES).forEach((name) => {
    const idx = AC.TILES[name];
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const tile = AC._drawTile(name);
    ctx.drawImage(tile, col * TILE, row * TILE);
    const inset = 0.2 / SIZE;
    const u0 = col / COLS + inset;
    const u1 = (col + 1) / COLS - inset;
    // Flip V so the tile is upright.
    const v1 = 1 - row / COLS - inset;
    const v0 = 1 - (row + 1) / COLS + inset;
    uv[name] = [u0, v0, u1, v1];
  });

  const tex = new THREE.CanvasTexture(atlas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipMapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  return { texture: tex, uv, atlas };
};

/* ---------------------------------------------------------------------------
 * 3. BLOCK DEFINITIONS
 *    toolClass: 'pickaxe' | 'axe' | 'shovel' | null (hand works)
 *    tier: minimum tool tier to actually get a drop (0 = hand ok)
 *    transparent: 'opaque' | 'cutout' | 'translucent' (render bucket)
 * ------------------------------------------------------------------------- */
AC.BLOCKS = {
  grass:          { name: "Çimli Tuproq",  faces: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, hardness: 0.6, tool: 'shovel', tier: 0, drop: 'dirt', bucket: 'opaque' },
  dirt:           { name: "Tuproq",        faces: { all: 'dirt' }, hardness: 0.5, tool: 'shovel', tier: 0, drop: 'dirt', bucket: 'opaque' },
  stone:          { name: "Tosh",          faces: { all: 'stone' }, hardness: 1.5, tool: 'pickaxe', tier: 1, drop: 'cobblestone', bucket: 'opaque' },
  cobblestone:    { name: "To'shak Tosh",  faces: { all: 'cobble' }, hardness: 2.0, tool: 'pickaxe', tier: 1, drop: 'cobblestone', bucket: 'opaque' },
  sand:           { name: "Qum",           faces: { all: 'sand' }, hardness: 0.5, tool: 'shovel', tier: 0, drop: 'sand', bucket: 'opaque' },
  sandstone:      { name: "Qumtosh",       faces: { all: 'sandstone' }, hardness: 1.2, tool: 'pickaxe', tier: 1, drop: 'sandstone', bucket: 'opaque' },
  gravel:         { name: "Shag'al",       faces: { all: 'gravel' }, hardness: 0.6, tool: 'shovel', tier: 0, drop: 'gravel', bucket: 'opaque' },
  log:            { name: "Daraxt G'odasi",faces: { top: 'log_top', side: 'log_side', bottom: 'log_top' }, hardness: 1.1, tool: 'axe', tier: 0, drop: 'log', bucket: 'opaque' },
  log_birch:      { name: "Qayin G'odasi", faces: { top: 'log_birch_top', side: 'log_birch_side', bottom: 'log_birch_top' }, hardness: 1.1, tool: 'axe', tier: 0, drop: 'log_birch', bucket: 'opaque' },
  planks:         { name: "Yog'och Taxta", faces: { all: 'planks' }, hardness: 1.0, tool: 'axe', tier: 0, drop: 'planks', bucket: 'opaque' },
  planks_birch:   { name: "Qayin Taxta",   faces: { all: 'planks_birch' }, hardness: 1.0, tool: 'axe', tier: 0, drop: 'planks_birch', bucket: 'opaque' },
  leaves:         { name: "Barg",          faces: { all: 'leaves' }, hardness: 0.3, tool: null, tier: 0, drop: null, bucket: 'cutout' },
  leaves_birch:   { name: "Qayin Bargi",   faces: { all: 'leaves_birch' }, hardness: 0.3, tool: null, tier: 0, drop: null, bucket: 'cutout' },
  glass:          { name: "Shisha",        faces: { all: 'glass' }, hardness: 0.4, tool: null, tier: 0, drop: null, bucket: 'cutout' },
  coal_ore:       { name: "Ko'mir Ruda",   faces: { all: 'coal_ore' }, hardness: 2.2, tool: 'pickaxe', tier: 1, drop: 'coal', bucket: 'opaque' },
  iron_ore:       { name: "Temir Ruda",    faces: { all: 'iron_ore' }, hardness: 2.8, tool: 'pickaxe', tier: 2, drop: 'iron_ore', bucket: 'opaque' },
  gold_ore:       { name: "Oltin Ruda",    faces: { all: 'gold_ore' }, hardness: 2.6, tool: 'pickaxe', tier: 2, drop: 'gold_ore', bucket: 'opaque' },
  diamond_ore:    { name: "Olmos Ruda",    faces: { all: 'diamond_ore' }, hardness: 3.5, tool: 'pickaxe', tier: 3, drop: 'diamond', bucket: 'opaque' },
  bedrock:        { name: "Tosh Poydevor", faces: { all: 'bedrock' }, hardness: 9999, tool: null, tier: 99, drop: null, bucket: 'opaque' },
  water:          { name: "Suv",           faces: { all: 'water' }, hardness: 9999, tool: null, tier: 99, drop: null, bucket: 'translucent', liquid: true },
  crafting_table: { name: "Yasash Stoli",  faces: { top: 'craft_top', side: 'craft_side', bottom: 'planks' }, hardness: 1.0, tool: 'axe', tier: 0, drop: 'crafting_table', bucket: 'opaque' },
  furnace:        { name: "Pe'ch",         faces: { top: 'furnace_top', side: 'furnace_side', bottom: 'furnace_top' }, hardness: 2.0, tool: 'pickaxe', tier: 1, drop: 'furnace', bucket: 'opaque' },
  chest:          { name: "Sandiq",        faces: { top: 'chest_top', side: 'chest_side', bottom: 'planks' }, hardness: 1.0, tool: 'axe', tier: 0, drop: 'chest', bucket: 'opaque' },
  brick:          { name: "G'isht",        faces: { all: 'brick' }, hardness: 2.0, tool: 'pickaxe', tier: 1, drop: 'brick', bucket: 'opaque' }
};

// Face tile resolver for the mesher.
AC.faceTile = function (blockDef, faceName) {
  const f = blockDef.faces;
  if (f[faceName]) return f[faceName];
  if (f.all) return f.all;
  if (faceName === 'top') return f.top || f.side || f.all;
  if (faceName === 'bottom') return f.bottom || f.side || f.all;
  return f.side || f.all;
};

/* ---------------------------------------------------------------------------
 * 4. ITEM DEFINITIONS
 *    kind: block | material | tool | food | armor
 *    Tools carry: toolClass, tier, speed, damage, durability
 *    Armor carries: slot, defense
 * ------------------------------------------------------------------------- */
function _blockItem(id) {
  const b = AC.BLOCKS[id];
  return { id, name: b.name, icon: '🧱', stack: 64, kind: 'block', blockId: id };
}

AC.ITEMS = {};
// Block items (auto-generated from block defs, minus unobtainable ones).
['dirt', 'grass', 'stone', 'cobblestone', 'sand', 'sandstone', 'gravel',
 'log', 'log_birch', 'planks', 'planks_birch', 'leaves', 'leaves_birch',
 'glass', 'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore',
 'crafting_table', 'furnace', 'chest', 'brick'].forEach(id => { AC.ITEMS[id] = _blockItem(id); });

// Materials
Object.assign(AC.ITEMS, {
  stick:        { id: 'stick', name: "Tayoqcha",        icon: '🪵', stack: 64, kind: 'material' },
  coal:         { id: 'coal', name: "Ko'mir",           icon: '⚫', stack: 64, kind: 'material' },
  iron_ore:     { id: 'iron_ore', name: "Xom Temir Ruda", icon: '🪨', stack: 64, kind: 'material' },
  iron_ingot:   { id: 'iron_ingot', name: "Temir Quyma", icon: '⛓️', stack: 64, kind: 'material' },
  gold_ore:     { id: 'gold_ore', name: "Xom Oltin Ruda", icon: '🪨', stack: 64, kind: 'material' },
  gold_ingot:   { id: 'gold_ingot', name: "Oltin Quyma", icon: '🟡', stack: 64, kind: 'material' },
  diamond:      { id: 'diamond', name: "Olmos",         icon: '💎', stack: 64, kind: 'material' }
});

// Tools — generated per class x tier.
AC.TOOL_TIERS = {
  wood:    { tier: 1, speed: 2, dmg: 1, swordDmg: 3, dur: 60,   color: 0xb5853d },
  stone:   { tier: 2, speed: 4, dmg: 2, swordDmg: 4, dur: 130,  color: 0x8a8a8a },
  iron:    { tier: 3, speed: 6, dmg: 3, swordDmg: 6, dur: 250,  color: 0xd8d8d8 },
  diamond: { tier: 4, speed: 8, dmg: 4, swordDmg: 7, dur: 1560, color: 0x5be0d8 }
};
const _TIERS_UZ = { wood: "Yog'och", stone: "Tosh", iron: "Temir", diamond: "Olmos" };
const _TOOL_UZ = { pickaxe: 'Ketmon', axe: 'Bolta', shovel: 'Kurak', sword: 'Qilich' };
const _TOOL_ICON = { pickaxe: '⛏️', axe: '🪓', shovel: '🥄', sword: '⚔️' };
['pickaxe', 'axe', 'shovel', 'sword'].forEach(cls => {
  Object.keys(AC.TOOL_TIERS).forEach(tier => {
    const td = AC.TOOL_TIERS[tier];
    const id = `${cls}_${tier}`;
    AC.ITEMS[id] = {
      id, name: `${_TIERS_UZ[tier]} ${_TOOL_UZ[cls]}`, icon: _TOOL_ICON[cls], stack: 1,
      kind: 'tool', toolClass: cls, tier: td.tier, speed: td.speed,
      damage: cls === 'sword' ? td.swordDmg : td.dmg, durability: td.dur, maxDur: td.dur, color: td.color
    };
  });
});

// Food
Object.assign(AC.ITEMS, {
  apple:       { id: 'apple', name: "Olma",        icon: '🍎', stack: 64, kind: 'food', hunger: 4, health: 2 },
  bread:       { id: 'bread', name: "Non",         icon: '🍞', stack: 64, kind: 'food', hunger: 6, health: 1 },
  raw_beef:    { id: 'raw_beef', name: "Xom Go'sht", icon: '🥩', stack: 64, kind: 'food', hunger: 3, health: 0 },
  cooked_beef: { id: 'cooked_beef', name: "Pishgan Go'sht", icon: '🍖', stack: 64, kind: 'food', hunger: 8, health: 4 },
  ration:      { id: 'ration', name: "Ozuqa Paketi", icon: '🍱', stack: 64, kind: 'food', hunger: 6, health: 3 }
});

// Torch (special block, not in atlas mesh)
AC.ITEMS.torch = { id: 'torch', name: "Mash'ala", icon: '🏮', stack: 64, kind: 'block', blockId: 'torch', special: true, light: 12 };

// Armor
AC.ARMOR_SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
const _ARMOR_UZ = { helmet: 'Dubulga', chestplate: "Ko'krak", leggings: 'Shim', boots: 'Etik' };
['leather', 'iron', 'diamond'].forEach(mat => {
  const def = mat === 'leather' ? { tier: 1, defs: [1, 3, 2, 1], color: 0x8a5a26 }
            : mat === 'iron' ? { tier: 2, defs: [2, 6, 5, 2], color: 0xd8d8d8 }
            : { tier: 3, defs: [3, 8, 6, 3], color: 0x5be0d8 };
  AC.ARMOR_SLOTS.forEach((slot, i) => {
    const id = `${slot}_${mat}`;
    AC.ITEMS[id] = { id, name: `${_ARMOR_UZ[slot]} (${mat})`, icon: '🛡️', stack: 1, kind: 'armor', slot, mat, tier: def.tier, defense: def.defs[i], color: def.color };
  });
});

// All block ids that produce a torch-style special render (handled outside chunk mesh).
AC.SPECIAL_BLOCKS = { torch: true };

/* ---------------------------------------------------------------------------
 * 5. RECIPES  (shapeless, count-based; presented in crafting UI)
 *    cost: { itemId: count }, out: { itemId: count }, needsTable: bool
 * ------------------------------------------------------------------------- */
AC.RECIPES = [
  // Basics
  { id: 'planks',          name: "Yog'och Taxta x4",  cost: { log: 1 }, out: { planks: 4 }, needsTable: false },
  { id: 'planks_birch',    name: "Qayin Taxta x4",    cost: { log_birch: 1 }, out: { planks_birch: 4 }, needsTable: false },
  { id: 'stick',           name: "Tayoqcha x4",        cost: { planks: 2 }, out: { stick: 4 }, needsTable: false },
  { id: 'crafting_table',  name: "Yasash Stoli",       cost: { planks: 4 }, out: { crafting_table: 1 }, needsTable: false },
  { id: 'chest',           name: "Sandiq",             cost: { planks: 8 }, out: { chest: 1 }, needsTable: true },
  { id: 'furnace',         name: "Pe'ch",              cost: { cobblestone: 8 }, out: { furnace: 1 }, needsTable: true },
  { id: 'torch',           name: "Mash'ala x4",        cost: { coal: 1, stick: 1 }, out: { torch: 4 }, needsTable: false },
  { id: 'glass',           name: "Shisha (qum + ko'mir)", cost: { sand: 1, coal: 1 }, out: { glass: 1 }, needsTable: false },
  { id: 'brick',           name: "G'isht x4",          cost: { clay_ball: 0 }, out: {}, needsTable: true, _placeholder: true },

  // Pickaxes
  { id: 'pickaxe_wood',    name: "Yog'och Ketmon",     cost: { planks: 3, stick: 2 }, out: { pickaxe_wood: 1 }, needsTable: true },
  { id: 'pickaxe_stone',   name: "Tosh Ketmon",        cost: { cobblestone: 3, stick: 2 }, out: { pickaxe_stone: 1 }, needsTable: true },
  { id: 'pickaxe_iron',    name: "Temir Ketmon",       cost: { iron_ingot: 3, stick: 2 }, out: { pickaxe_iron: 1 }, needsTable: true },
  { id: 'pickaxe_diamond', name: "Olmos Ketmon",       cost: { diamond: 3, stick: 2 }, out: { pickaxe_diamond: 1 }, needsTable: true },

  // Axes
  { id: 'axe_wood',        name: "Yog'och Bolta",      cost: { planks: 3, stick: 2 }, out: { axe_wood: 1 }, needsTable: true },
  { id: 'axe_stone',       name: "Tosh Bolta",         cost: { cobblestone: 3, stick: 2 }, out: { axe_stone: 1 }, needsTable: true },
  { id: 'axe_iron',        name: "Temir Bolta",        cost: { iron_ingot: 3, stick: 2 }, out: { axe_iron: 1 }, needsTable: true },
  { id: 'axe_diamond',     name: "Olmos Bolta",        cost: { diamond: 3, stick: 2 }, out: { axe_diamond: 1 }, needsTable: true },

  // Shovels
  { id: 'shovel_wood',     name: "Yog'och Kurak",      cost: { planks: 1, stick: 2 }, out: { shovel_wood: 1 }, needsTable: true },
  { id: 'shovel_stone',    name: "Tosh Kurak",         cost: { cobblestone: 1, stick: 2 }, out: { shovel_stone: 1 }, needsTable: true },
  { id: 'shovel_iron',     name: "Temir Kurak",        cost: { iron_ingot: 1, stick: 2 }, out: { shovel_iron: 1 }, needsTable: true },
  { id: 'shovel_diamond',  name: "Olmos Kurak",        cost: { diamond: 1, stick: 2 }, out: { shovel_diamond: 1 }, needsTable: true },

  // Swords
  { id: 'sword_wood',      name: "Yog'och Qilich",     cost: { planks: 2, stick: 1 }, out: { sword_wood: 1 }, needsTable: true },
  { id: 'sword_stone',     name: "Tosh Qilich",        cost: { cobblestone: 2, stick: 1 }, out: { sword_stone: 1 }, needsTable: true },
  { id: 'sword_iron',      name: "Temir Qilich",       cost: { iron_ingot: 2, stick: 1 }, out: { sword_iron: 1 }, needsTable: true },
  { id: 'sword_diamond',   name: "Olmos Qilich",       cost: { diamond: 2, stick: 1 }, out: { sword_diamond: 1 }, needsTable: true },

  // Armor
  { id: 'helmet_iron',     name: "Temir Dubulga",      cost: { iron_ingot: 5 }, out: { helmet_iron: 1 }, needsTable: true },
  { id: 'chestplate_iron', name: "Temir Ko'krak",      cost: { iron_ingot: 8 }, out: { chestplate_iron: 1 }, needsTable: true },
  { id: 'leggings_iron',   name: "Temir Shim",         cost: { iron_ingot: 7 }, out: { leggings_iron: 1 }, needsTable: true },
  { id: 'boots_iron',      name: "Temir Etik",         cost: { iron_ingot: 4 }, out: { boots_iron: 1 }, needsTable: true },

  // Smelting shortcuts (without furnace, primitive — documented in README)
  { id: 'iron_ingot',      name: "Temir Quyma (uy furnida)", cost: { iron_ore: 1, coal: 1 }, out: { iron_ingot: 1 }, needsTable: false, smelt: true },
  { id: 'gold_ingot',      name: "Oltin Quyma (uy furnida)", cost: { gold_ore: 1, coal: 1 }, out: { gold_ingot: 1 }, needsTable: false, smelt: true },
  { id: 'cooked_beef',     name: "Pishgan Go'sht",     cost: { raw_beef: 1, coal: 1 }, out: { cooked_beef: 1 }, needsTable: false, smelt: true }
];
// Drop the broken clay placeholder recipe (no clay item exists yet).
AC.RECIPES = AC.RECIPES.filter(r => !r._placeholder);

/* ---------------------------------------------------------------------------
 * 6. WEB AUDIO SYNTHESIZER  (chop, mine, place, craft, step, jump, hurt,
 *    eat, splash, mob hurt, fall, ambient) — no external assets.
 * ------------------------------------------------------------------------- */
AC.Audio = class AlicraftAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = 0.5;
  }
  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (C) this.ctx = new C();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  _vol(v) { return this.enabled ? this.master * v : 0; }
  tone(f0, f1, dur, type = 'triangle', vol = 0.09) {
    if (!this.ctx) return;
    const v = this._vol(vol); if (v <= 0) return;
    try {
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.01);
    } catch (e) {}
  }
  noise(dur, vol = 0.08, filterFreq = 800) {
    if (!this.ctx) return;
    const v = this._vol(vol); if (v <= 0) return;
    try {
      const t = this.ctx.currentTime;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const filt = this.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = filterFreq;
      const g = this.ctx.createGain(); g.gain.value = v;
      src.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
      src.start(t);
    } catch (e) {}
  }
  chop()    { this.tone(190, 85, 0.09, 'square', 0.08); }
  mine()    { this.tone(340, 130, 0.08, 'triangle', 0.07); }
  digDirt() { this.tone(220, 90, 0.07, 'sine', 0.06); }
  digSand() { this.noise(0.12, 0.05, 1200); }
  break_(wood) { wood ? this.tone(150, 55, 0.16, 'sawtooth', 0.11) : this.tone(260, 70, 0.15, 'square', 0.1); }
  place()   { this.tone(140, 230, 0.07, 'triangle', 0.08); }
  craft()   { if (!this.ctx) return; [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.05, 0.12, 'triangle', 0.1), i * 55)); }
  jump()    { this.tone(180, 390, 0.10, 'sine', 0.06); }
  land()    { this.noise(0.06, 0.06, 500); }
  hurt()    { this.tone(220, 75, 0.18, 'sawtooth', 0.12); }
  fall()    { this.noise(0.18, 0.12, 400); }
  step()    { this.tone(120, 80, 0.04, 'square', 0.03); }
  eat()     { if (!this.ctx) return; [320, 260, 200].forEach((f, i) => setTimeout(() => this.tone(f, f * 0.7, 0.06, 'sine', 0.08), i * 70)); }
  splash()  { this.noise(0.2, 0.08, 900); }
  mobHurt() { this.tone(160, 60, 0.14, 'sawtooth', 0.09); }
  mobDie()  { this.tone(140, 40, 0.3, 'sawtooth', 0.11); }
  swing()   { this.noise(0.05, 0.04, 1500); }
  pickup()  { this.tone(440, 660, 0.06, 'triangle', 0.06); }
  drop()    { this.tone(300, 150, 0.08, 'triangle', 0.06); }
  uiClick() { this.tone(520, 520, 0.03, 'square', 0.04); }
};

/* ---------------------------------------------------------------------------
 * 7. SMALL UTILITIES
 * ------------------------------------------------------------------------- */
AC.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
AC.lerp = (a, b, t) => a + (b - a) * t;

// Hashed value noise (2D + 3D) for procedural generation. Deterministic.
AC.noise2 = function (x, z, seed) {
  const s = seed | 0;
  const h = (i) => { let n = (i ^ s) * 374761393; n = (n << 13) | (n >>> 19); return ((n * 1274126177) & 0x7fffffff) / 0x7fffffff; };
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = h(xi * 73856093 + zi * 19349663);
  const b = h((xi + 1) * 73856093 + zi * 19349663);
  const c = h(xi * 73856093 + (zi + 1) * 19349663);
  const d = h((xi + 1) * 73856093 + (zi + 1) * 19349663);
  return AC.lerp(AC.lerp(a, b, u), AC.lerp(c, d, u), v);
};
AC.noise3 = function (x, y, z, seed) {
  const s = seed | 0;
  const h = (i) => { let n = (i ^ s) * 374761393; n = (n << 13) | (n >>> 19); return ((n * 1274126177) & 0x7fffffff) / 0x7fffffff; };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf), t = zf * zf * (3 - 2 * zf);
  const a000 = h(xi * 73856093 + yi * 83492791 + zi * 19349663);
  const a100 = h((xi + 1) * 73856093 + yi * 83492791 + zi * 19349663);
  const a010 = h(xi * 73856093 + (yi + 1) * 83492791 + zi * 19349663);
  const a110 = h((xi + 1) * 73856093 + (yi + 1) * 83492791 + zi * 19349663);
  const a001 = h(xi * 73856093 + yi * 83492791 + (zi + 1) * 19349663);
  const a101 = h((xi + 1) * 73856093 + yi * 83492791 + (zi + 1) * 19349663);
  const a011 = h(xi * 73856093 + (yi + 1) * 83492791 + (zi + 1) * 19349663);
  const a111 = h((xi + 1) * 73856093 + (yi + 1) * 83492791 + (zi + 1) * 19349663);
  const x00 = AC.lerp(a000, a100, u), x10 = AC.lerp(a010, a110, u);
  const x01 = AC.lerp(a001, a101, u), x11 = AC.lerp(a011, a111, u);
  const y0 = AC.lerp(x00, x10, w), y1 = AC.lerp(x01, x11, w);
  return AC.lerp(y0, y1, t);
};
// Fractal 2D noise (octaves).
AC.fbm2 = function (x, z, seed, oct = 4, lac = 2, gain = 0.5) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * AC.noise2(x * freq, z * freq, seed); norm += amp; amp *= gain; freq *= lac; }
  return sum / norm;
};

// Locales for HUD labels (Uzbek, matching original project language).
AC.LABELS = {
  health: "Jon", hunger: "Quvvat", armor: "Zirh",
  day: "Kun", score: "Ball", fps: "FPS"
};
