function makeVoxelTex(baseHex, topHexOrAccent, mode = 'noise') {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 64, 64);

  if (mode === 'grass') {
    ctx.fillStyle = topHexOrAccent;
    ctx.fillRect(0, 0, 64, 16);
    for (let x = 0; x < 64; x += 8) {
      const drip = 16 + ((x * 5) % 10);
      ctx.fillRect(x, 0, 8, drip);
    }
  } else if (mode === 'log') {
    ctx.fillStyle = topHexOrAccent;
    for (let x = 4; x < 64; x += 12) {
      ctx.fillRect(x, 0, 5, 64);
    }
  } else if (mode === 'ore') {
    ctx.fillStyle = topHexOrAccent;
    const spots = [[12, 14], [38, 18], [22, 42], [46, 44]];
    spots.forEach(([sx, sy]) => ctx.fillRect(sx, sy, 10, 10));
  } else if (mode === 'gravel') {
    ctx.fillStyle = topHexOrAccent;
    const pebbles = [[8, 10, 12, 8], [28, 22, 14, 10], [44, 12, 10, 12], [14, 42, 14, 10], [38, 44, 12, 9]];
    pebbles.forEach(([px, py, pw, ph]) => ctx.fillRect(px, py, pw, ph));
  }

  let seed = 4242;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const r = rnd();
      if (r < 0.2) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x, y, 8, 8);
      } else if (r > 0.8) {
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 62, 62);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipMapLinearFilter;
  return tex;
}

const ITEM_META = {
  grass: { name: 'Grass', uz: 'Chim Tuproq', icon: '🟩', block: 'grass', hardness: 0.65 },
  dirt: { name: 'Dirt', uz: 'Tuproq', icon: '🟫', block: 'dirt', hardness: 0.55 },
  stone: { name: 'Stone', uz: 'Tosh', icon: '🪨', block: 'stone', hardness: 1.5 },
  cobblestone: { name: 'Cobblestone', uz: 'Qayta Tosh', icon: '🧱', block: 'cobblestone', hardness: 1.4 },
  sand: { name: 'Sand', uz: 'Qum', icon: '🟨', block: 'sand', hardness: 0.5 },
  gravel: { name: 'Gravel', uz: 'Shag'al', icon: '🩶', block: 'gravel', hardness: 0.6 },
  wood: { name: 'Oak Log', uz: 'Eman Godasi', icon: '🪵', block: 'wood', hardness: 1.15 },
  plank: { name: 'Oak Planks', uz: 'Eman Taxta', icon: '🟧', block: 'plank', hardness: 0.9 },
  leaves: { name: 'Leaves', uz: 'Barg', icon: '🍃', block: 'leaves', hardness: 0.35 },
  coal_ore: { name: 'Coal Ore', uz: 'Komir Ruda', icon: '⚫', block: 'coal_ore', hardness: 1.6 },
  iron_ore: { name: 'Iron Ore', uz: 'Temir Ruda', icon: '🟠', block: 'iron_ore', hardness: 1.9 },
  gold_ore: { name: 'Gold Ore', uz: 'Oltin Ruda', icon: '🟡', block: 'gold_ore', hardness: 2.1 },
  diamond_ore: { name: 'Diamond Ore', uz: 'Olmos Ruda', icon: '💎', block: 'diamond_ore', hardness: 2.6 },
  bedrock: { name: 'Bedrock', uz: 'Asos Tosh', icon: '⬛', block: 'bedrock', hardness: 99999 },
  glass: { name: 'Glass', uz: 'Shisha', icon: '🪟', block: 'glass', hardness: 0.35 },
  torch: { name: 'Torch', uz: 'Mash'ala', icon: '🏮', block: 'torch', hardness: 0.2 },
  crafting_table: { name: 'Crafting Table', uz: 'Crafting Stol', icon: '🪚', block: 'crafting_table', hardness: 1.0 },
  furnace: { name: 'Furnace', uz: 'Pech (Furnace)', icon: '🏭', block: 'furnace', hardness: 1.5 },
  chest: { name: 'Chest', uz: 'Sandiq (Chest)', icon: '📦', block: 'chest', hardness: 1.0 },
  campfire: { name: 'Campfire', uz: 'Gulxan', icon: '🔥', block: 'campfire', hardness: 1.1 },
  coal: { name: 'Coal', uz: 'Komir', icon: '🪨', hardness: 1.0 },
  iron_ingot: { name: 'Iron Ingot', uz: 'Temir Quymasi', icon: '🔩', hardness: 1.0 },
  diamond: { name: 'Diamond', uz: 'Olmos', icon: '💠', hardness: 1.0 },
  ration: { name: 'Food Ration', uz: 'Ozuqa', icon: '🍖', consumable: true, hunger: 35, hp: 15 },
  armor_set: { name: 'Iron Armor', uz: 'Temir Armor', icon: '🛡️', armor: 10 },
  pickaxe_wood: { name: 'Wooden Pickaxe', uz: 'Yog'och Pickaxe', icon: '⛏️', tool: 'pickaxe', tier: 1.6 },
  pickaxe_stone: { name: 'Stone Pickaxe', uz: 'Tosh Pickaxe', icon: '⛏️', tool: 'pickaxe', tier: 2.6 },
  pickaxe_iron: { name: 'Iron Pickaxe', uz: 'Temir Pickaxe', icon: '⛏️', tool: 'pickaxe', tier: 3.8 },
  pickaxe_diamond: { name: 'Diamond Pickaxe', uz: 'Olmos Pickaxe', icon: '💎', tool: 'pickaxe', tier: 5.5 },
  axe_wood: { name: 'Wooden Axe', uz: 'Yog'och Bolta', icon: '🪓', tool: 'axe', tier: 1.9 },
  axe_stone: { name: 'Stone Axe', uz: 'Tosh Bolta', icon: '🪓', tool: 'axe', tier: 3.2 },
  shovel_stone: { name: 'Stone Shovel', uz: 'Tosh Kurak', icon: '🥄', tool: 'shovel', tier: 3.0 },
  sword_wood: { name: 'Wooden Sword', uz: 'Yog'och Qilich', icon: '⚔️', tool: 'sword', dmg: 22 },
  sword_diamond: { name: 'Diamond Sword', uz: 'Olmos Qilich', icon: '🗡️', tool: 'sword', dmg: 45 }
};

const RECIPES = [
  { id: 'plank', name: 'Oak Planks (x4)', icon: '🟧', desc: '1 Oak Log -> 4 Oak Planks.', cost: { wood: 1 }, give: { plank: 4 }, score: 10 },
  { id: 'crafting_table', name: 'Crafting Table', icon: '🪚', desc: 'Qurilish va hunarmandchilik stoli.', cost: { plank: 4 }, give: { crafting_table: 1 }, score: 20 },
  { id: 'torch', name: 'Torch (x4)', icon: '🏮', desc: 'Tunda yorug'lik beruvchi mash'ala.', cost: { wood: 1, coal: 1 }, give: { torch: 4 }, score: 25 },
  { id: 'pickaxe_wood', name: 'Wooden Pickaxe', icon: '⛏️', desc: 'Tosh va rudalarni qazish uchun.', cost: { plank: 3 }, give: { pickaxe_wood: 1 }, score: 35 },
  { id: 'pickaxe_stone', name: 'Stone Pickaxe', icon: '⛏️', desc: 'Iron va Gold rudalarni tez qazadi.', cost: { plank: 2, cobblestone: 3 }, give: { pickaxe_stone: 1 }, score: 60 },
  { id: 'pickaxe_iron', name: 'Iron Pickaxe', icon: '⛏️', desc: 'Diamond Ore qazish uchun zarur.', cost: { plank: 2, iron_ingot: 3 }, give: { pickaxe_iron: 1 }, score: 110 },
  { id: 'pickaxe_diamond', name: 'Diamond Pickaxe', icon: '💎', desc: 'Eng tezkor va kuchli pickaxe.', cost: { plank: 2, diamond: 3 }, give: { pickaxe_diamond: 1 }, score: 180 },
  { id: 'axe_wood', name: 'Wooden Axe', icon: '🪓', desc: 'Daraxt kesishni tezlashtiradi.', cost: { plank: 3 }, give: { axe_wood: 1 }, score: 35 },
  { id: 'shovel_stone', name: 'Stone Shovel', icon: '🥄', desc: 'Sand, Gravel va Dirt ni tez qaziydi.', cost: { plank: 2, cobblestone: 1 }, give: { shovel_stone: 1 }, score: 30 },
  { id: 'sword_wood', name: 'Wooden Sword', icon: '⚔️', desc: 'Tungi moblarga kuchli zarba (22 dmg).', cost: { plank: 2 }, give: { sword_wood: 1 }, score: 35 },
  { id: 'sword_diamond', name: 'Diamond Sword', icon: '🗡️', desc: 'Super qilich (45 dmg).', cost: { plank: 1, diamond: 2 }, give: { sword_diamond: 1 }, score: 160 },
  { id: 'furnace', name: 'Furnace', icon: '🏭', desc: 'Iron Ore -> Iron Ingot eritadi.', cost: { cobblestone: 8 }, give: { furnace: 1 }, score: 50 },
  { id: 'smelt_iron', name: 'Smelt Iron (1->1)', icon: '🔩', desc: '1 Iron Ore + 1 Coal -> 1 Iron Ingot.', cost: { iron_ore: 1, coal: 1 }, give: { iron_ingot: 1 }, score: 40 },
  { id: 'chest', name: 'Chest', icon: '📦', desc: 'Sandiq qurish va zaxira.', cost: { plank: 8 }, give: { chest: 1 }, score: 45 },
  { id: 'campfire', name: 'Campfire', icon: '🔥', desc: 'Quvvat va jonni tiklaydi, yorug'lik beradi.', cost: { wood: 3, cobblestone: 3 }, give: { campfire: 1 }, score: 60 },
  { id: 'glass', name: 'Glass (x2)', icon: '🪟', desc: 'Deraza va uy qurish uchun shisha.', cost: { sand: 2, coal: 1 }, give: { glass: 2 }, score: 25 },
  { id: 'armor_set', name: 'Iron Armor (+10)', icon: '🛡️', desc: 'Himoya kuchini +10 ga oshiradi.', cost: { iron_ingot: 4 }, give: { armor_set: 1 }, score: 80 },
  { id: 'ration', name: 'Food Ration (x2)', icon: '🍖', desc: 'Quvvat (+35%) va Jon (+15) tiklaydi.', cost: { wood: 2 }, give: { ration: 2 }, score: 20 }
];
