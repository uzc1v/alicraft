/* ============================================================================
 * ALICRAFT — game.js
 * Depends on data.js + engine.js (window.AC). The orchestrator:
 *   - AC.Inventory : slot model (27 main + 9 hotbar + 4 armor + 1 offhand),
 *                    merge/split/swap, save/load.
 *   - AC.Game       : scene/camera/renderer, lights & day-night, input
 *                    (keyboard/mouse/touch), Minecraft-style controls
 *                    (sprint/sneak/edge-sneak/E-inventory/Q-drop/F-offhand),
 *                    mining & placement with tool tiers, crafting (list +
 *                    3x3 grid), survival (HP/hunger/armor/fall-damage/food),
 *                    mobs, dropped items, HUD, pause/settings, loading screen,
 *                    death/respawn, mobile controls, FPS, settings persistence.
 * ========================================================================== */
(function () {
  const AC = window.AC;

  // Representative solid colors for held-item + inventory swatch rendering.
  const BLOCK_COLORS = {
    grass: 0x5b9c3a, dirt: 0x8a5a33, stone: 0x8a8a8a, cobblestone: 0x7a7a7a,
    sand: 0xe6d8a0, sandstone: 0xd8c890, gravel: 0x9a9088, log: 0x6b4a26,
    log_birch: 0xd8c089, planks: 0xb5853d, planks_birch: 0xd8c089, leaves: 0x2f7d28,
    leaves_birch: 0x7aa84a, glass: 0xbfe3ff, coal_ore: 0x444, iron_ore: 0xc9a17a,
    gold_ore: 0xf2d34a, diamond_ore: 0x5be0d8, bedrock: 0x3a3a3a, water: 0x2f6fd6,
    crafting_table: 0x8a5a26, furnace: 0x6f6f6f, chest: 0x8a5a26, brick: 0x9c4a3a,
    snow: 0xf4f8ff, torch: 0xfacc15
  };
  const ITEM_COLORS = {
    stick: 0x9c7a4a, coal: 0x222, iron_ingot: 0xd8d8d8, gold_ingot: 0xf2d34a,
    diamond: 0x5be0d8, apple: 0xd63030, bread: 0xc88a3a, raw_beef: 0xc0564a,
    cooked_beef: 0x8a4a2a, ration: 0xe0a040
  };

  /* =========================================================================
   * AC.INVENTORY
   * ====================================================================== */
  AC.Inventory = class Inventory {
    constructor() {
      // 0..8 hotbar, 9..35 main (27), 36..39 armor (helmet..boots), 40 offhand.
      this.slots = new Array(41).fill(null);
      this.mainStart = 9;
      this.armorStart = 36;
      this.offhandIndex = 40;
    }

    get(i) { return this.slots[i] || null; }
    set(i, stack) { this.slots[i] = stack; }
    isHotbar(i) { return i >= 0 && i <= 8; }

    maxStack(id) {
      const it = AC.ITEMS[id];
      if (!it) return 64;
      if (it.kind === 'tool' || it.kind === 'armor') return 1;
      return it.stack || 64;
    }

    // Add `count` of `id`; returns leftover that did not fit.
    add(id, count) {
      if (count <= 0 || !AC.ITEMS[id]) return 0;
      const max = this.maxStack(id);
      // Merge into existing stacks first (hotbar then main then offhand).
      for (let i = 0; i <= 40; i++) {
        if (i >= 36 && i <= 39) continue; // skip armor
        const s = this.slots[i];
        if (s && s.id === id && s.count < max) {
          const room = max - s.count;
          const take = Math.min(room, count);
          s.count += take; count -= take;
          if (count <= 0) return 0;
        }
      }
      // Empty slots (hotbar then main then offhand).
      for (let i = 0; i <= 40; i++) {
        if (i >= 36 && i <= 39) continue;
        if (!this.slots[i]) {
          const take = Math.min(max, count);
          this.slots[i] = { id, count: take };
          count -= take;
          if (count <= 0) return 0;
        }
      }
      return count;
    }

    removeOne(i) {
      const s = this.slots[i];
      if (!s) return null;
      s.count -= 1;
      if (s.count <= 0) this.slots[i] = null;
      return s.id;
    }

    count(id) {
      let n = 0;
      for (let i = 0; i <= 40; i++) { const s = this.slots[i]; if (s && s.id === id) n += s.count; }
      return n;
    }

    has(id, n) { return this.count(id) >= n; }

    consume(id, n) {
      if (this.count(id) < n) return false;
      for (let i = 0; i <= 40 && n > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === id) {
          const take = Math.min(s.count, n);
          s.count -= take; n -= take;
          if (s.count <= 0) this.slots[i] = null;
        }
      }
      return true;
    }

    // Total armor defense from equipped armor slots.
    armorDefense() {
      let d = 0;
      for (let i = 36; i <= 39; i++) { const s = this.slots[i]; if (s) { const a = AC.ITEMS[s.id]; if (a && a.defense) d += a.defense; } }
      return d;
    }

    serialize() {
      return this.slots.map(s => s ? { id: s.id, count: s.count, dur: s.dur } : null);
    }
    deserialize(data) {
      if (!Array.isArray(data)) return;
      for (let i = 0; i < this.slots.length && i < data.length; i++) {
        const d = data[i];
        this.slots[i] = d ? { id: d.id, count: d.count, dur: d.dur } : null;
      }
    }
  };

  /* =========================================================================
   * AC.GAME
   * ====================================================================== */
  AC.Game = class Game {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.THREE = window.THREE;
      this.audio = new AC.Audio();

      this.settings = Object.assign({}, AC.SETTINGS_DEFAULTS, this._loadSettings());

      this.state = 'loading'; // loading | menu | playing | paused | inventory | dead
      this.invModalOpen = false;
      this.pauseOpen = false;
      this.settingsOpen = false;

      // Survival stats (20 = MC scale, 10 hearts).
      this.maxHp = 20; this.hp = 20;
      this.maxHunger = 20; this.hunger = 20;
      this.saturation = 5;
      this.score = 0;
      this.dayProgress = 0.08;
      this.dayNumber = 1;
      this.dayLengthSeconds = 120;
      this.hungerTimer = 0; this.regenTimer = 0; this.starveTimer = 0; this.saveTimer = 0;
      this.treesChopped = 0; this.itemsCrafted = 0;

      this.inventory = new AC.Inventory();
      this.cursorStack = null;     // item being dragged in inventory UI
      this.hotbarSel = 0;
      this.craftGrid = new Array(9).fill(null);
      this.craftResult = null;
      this.nearTable = false;

      this.keys = {};
      this.mouseDownLeft = false;
      this.pointerLocked = false;
      this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
      this.stickVec = { x: 0, y: 0 };
      this.touchLookPrev = null;
      this.touchSprint = false; this.touchSneak = false;

      this.droppedItems = [];
      this.particles = [];

      this.fpsAvg = 60; this.fpsTimer = 0;

      this._initThree();
      this._initWorld();
      this._initUI();
      this._bindInput();
      this._applySettings();

      // Boot inventory with a starter kit (so the player can play immediately).
      this.inventory.add('planks', 8);
      this.inventory.add('torch', 5);
      this.inventory.add('apple', 3);
      this.inventory.add('stick', 4);

      this.lastTime = performance.now();
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    /* ------------------------------------------------------------------- THREE */
    _initThree() {
      const T = this.THREE;
      this.scene = new T.Scene();
      this.scene.background = new T.Color(0x60a5fa);
      this.fog = new T.FogExp2(0x60a5fa, AC.GRAPHICS_PRESETS[this.settings.graphics].fog);
      this.scene.fog = this.fog;

      this.camera = new T.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.08, 1000);
      this.camera.rotation.order = 'YXZ';

      this.renderer = new T.WebGLRenderer({ canvas: this.canvas, antialias: this.settings.graphics !== 'low', powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, AC.GRAPHICS_PRESETS[this.settings.graphics].pixelRatioCap));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.shadowMap.enabled = this.settings.shadowQuality !== 'off';
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;

      // Lights.
      this.hemiLight = new T.HemisphereLight(0xbae6fd, 0x3f2e21, 0.95);
      this.scene.add(this.hemiLight);
      this.sunLight = new T.DirectionalLight(0xfffbeb, 1.15);
      this.sunLight.position.set(26, 60, 22);
      this.sunLight.castShadow = this.settings.shadowQuality !== 'off';
      const d = 40;
      this.sunLight.shadow.camera.left = -d; this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d; this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 1; this.sunLight.shadow.camera.far = 200;
      const sm = this.settings.shadowQuality === 'high' ? 2048 : this.settings.shadowQuality === 'med' ? 1024 : 512;
      this.sunLight.shadow.mapSize.width = sm; this.sunLight.shadow.mapSize.height = sm;
      this.scene.add(this.sunLight);
      this.scene.add(this.sunLight.target);
    }

    _initWorld() {
      const T = this.THREE;
      const atlas = AC.buildAtlas(T);
      this.atlasUV = atlas.uv;
      this.world = new AC.World({
        THREE: T, scene: this.scene, atlasTex: atlas.texture, atlasUV: atlas.uv,
        seed: (Math.random() * 1e9) | 0,
        renderDistance: this.settings.renderDistance,
        fogDensity: AC.GRAPHICS_PRESETS[this.settings.graphics].fog
      });
      this.player = new AC.Player({
        THREE: T, camera: this.camera, world: this.world, scene: this.scene,
        audio: this.audio,
        fallCallback: (dmg, reason) => this.damagePlayer(dmg, reason)
      });
      this.mobs = new AC.MobSystem({ THREE: T, scene: this.scene, world: this.world, audio: this.audio });
      this.mobs._onMobAttack = (dmg, reason) => this.damagePlayer(dmg, reason);
      this.mobs._onMobDeath = (m) => this._onMobDeath(m);
    }

    /* ------------------------------------------------------------------- UI */
    _initUI() {
      this._renderHotbar();
      this._renderInventorySlots();
      this._renderRecipes();
      this._updateHUD();
      this._updateLoadingProgress(0);
    }

    _blockColor(id) {
      if (BLOCK_COLORS[id] != null) return BLOCK_COLORS[id];
      if (ITEM_COLORS[id] != null) return ITEM_COLORS[id];
      const it = AC.ITEMS[id];
      if (it && it.kind === 'tool' && it.color != null) return it.color;
      if (it && it.kind === 'armor' && it.color != null) return it.color;
      return 0x666666;
    }

    _slotInnerHTML(stack, small) {
      if (!stack) return '';
      const it = AC.ITEMS[stack.id] || { icon: '?' };
      const col = '#' + this._blockColor(stack.id).toString(16).padStart(6, '0');
      const dur = (it.kind === 'tool' || it.kind === 'armor') && stack.dur != null && it.maxDur
        ? `<span class="slot-dur" style="height:${(stack.dur / it.maxDur) * 100}%"></span>` : '';
      const cnt = stack.count > 1 ? `<span class="slot-count">${stack.count}</span>` : '';
      const sz = small ? 'slot-icon-sm' : 'slot-icon';
      return `<span class="${sz}" style="background:${col}22;border-color:${col}55;">${it.icon || '🧱'}</span>${dur}${cnt}`;
    }

    _renderHotbar() {
      const c = document.getElementById('hotbar-container');
      if (!c) return;
      c.innerHTML = '';
      for (let i = 0; i < 9; i++) {
        const s = this.inventory.get(i);
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'hot-slot' + (i === this.hotbarSel ? ' active' : '');
        el.innerHTML = `<span class="hot-key">${i + 1}</span>` + this._slotInnerHTML(s, true);
        el.addEventListener('click', () => { this.hotbarSel = i; this._renderHotbar(); this._updateHeldVisual(); });
        c.appendChild(el);
      }
    }

    _renderInventorySlots() {
      const areas = [
        ['inv-main', 9, 35], ['inv-hotbar', 0, 8],
        ['inv-armor', 36, 39], ['inv-offhand', 40, 40],
        ['inv-craft', -1, -1] // craft grid handled separately
      ];
      areas.forEach(([elId, start, end]) => {
        if (elId === 'inv-craft') return;
        const el = document.getElementById(elId);
        if (!el) return;
        el.innerHTML = '';
        for (let i = start; i <= end; i++) {
          el.appendChild(this._makeSlotEl(i));
        }
      });
      // Craft grid (indices 0..8 into this.craftGrid).
      const cg = document.getElementById('inv-craft');
      if (cg) {
        cg.innerHTML = '';
        for (let i = 0; i < 9; i++) cg.appendChild(this._makeCraftSlotEl(i));
      }
      // Result slot.
      const rs = document.getElementById('inv-result');
      if (rs) {
        rs.innerHTML = this._slotInnerHTML(this.craftResult, false);
      }
      this._renderHotbar();
    }

    _makeSlotEl(slotIndex) {
      const el = document.createElement('div');
      el.className = 'inv-slot';
      el.dataset.slot = slotIndex;
      el.innerHTML = this._slotInnerHTML(this.inventory.get(slotIndex), false);
      el.addEventListener('mousedown', (e) => { e.preventDefault(); this._slotClick(slotIndex, e.button); });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('touchstart', (e) => { e.preventDefault(); this._slotClick(slotIndex, 2); }, { passive: false });
      return el;
    }

    _makeCraftSlotEl(gridIndex) {
      const el = document.createElement('div');
      el.className = 'inv-slot craft-slot';
      el.innerHTML = this._slotInnerHTML(this.craftGrid[gridIndex], false);
      // Treat craft grid as virtual slots indexed 100..108 for the click handler.
      el.addEventListener('mousedown', (e) => { e.preventDefault(); this._craftSlotClick(gridIndex, e.button); });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('touchstart', (e) => { e.preventDefault(); this._craftSlotClick(gridIndex, 2); }, { passive: false });
      return el;
    }

    // Core inventory click logic (MC-style with a floating cursor stack).
    _slotClick(slotIndex, button) {
      this.audio.uiClick();
      const cur = this.cursorStack;
      const slot = this.inventory.get(slotIndex);
      const max = slot ? this.inventory.maxStack(slot.id) : 64;

      if (button === 0) {
        if (!cur) {
          if (slot) { this.cursorStack = slot; this.inventory.set(slotIndex, null); }
        } else {
          if (!slot) {
            this.inventory.set(slotIndex, { id: cur.id, count: cur.count, dur: cur.dur });
            this.cursorStack = null;
          } else if (slot.id === cur.id) {
            const room = this.inventory.maxStack(cur.id) - slot.count;
            if (room > 0) {
              const take = Math.min(room, cur.count);
              slot.count += take; cur.count -= take;
              if (cur.count <= 0) this.cursorStack = null;
            } else { this.cursorStack = slot; this.inventory.set(slotIndex, { id: cur.id, count: cur.count, dur: cur.dur }); }
          } else {
            this.cursorStack = slot; this.inventory.set(slotIndex, { id: cur.id, count: cur.count, dur: cur.dur });
          }
        }
      } else { // right click: split / place one
        if (!cur) {
          if (slot && slot.count > 1) {
            const half = Math.ceil(slot.count / 2);
            this.cursorStack = { id: slot.id, count: half, dur: slot.dur };
            slot.count -= half;
            if (slot.count <= 0) this.inventory.set(slotIndex, null);
          } else if (slot) {
            this.cursorStack = slot; this.inventory.set(slotIndex, null);
          }
        } else {
          if (!slot) {
            this.inventory.set(slotIndex, { id: cur.id, count: 1, dur: cur.dur });
            cur.count -= 1; if (cur.count <= 0) this.cursorStack = null;
          } else if (slot.id === cur.id && slot.count < max) {
            slot.count += 1; cur.count -= 1; if (cur.count <= 0) this.cursorStack = null;
          }
        }
      }
      this._afterInvChange();
    }

    _craftSlotClick(gridIndex, button) {
      this.audio.uiClick();
      const cur = this.cursorStack;
      const slot = this.craftGrid[gridIndex];
      if (button === 0) {
        if (!cur) {
          if (slot) { this.cursorStack = slot; this.craftGrid[gridIndex] = null; }
        } else if (!slot) {
          this.craftGrid[gridIndex] = { id: cur.id, count: cur.count, dur: cur.dur };
          this.cursorStack = null;
        } else if (slot.id === cur.id) {
          this.cursorStack = slot; this.craftGrid[gridIndex] = { id: cur.id, count: cur.count, dur: cur.dur };
        } else {
          this.cursorStack = slot; this.craftGrid[gridIndex] = { id: cur.id, count: cur.count, dur: cur.dur };
        }
      } else {
        if (!cur) {
          if (slot && slot.count > 1) {
            const half = Math.ceil(slot.count / 2);
            this.cursorStack = { id: slot.id, count: half, dur: slot.dur };
            slot.count -= half;
          } else if (slot) { this.cursorStack = slot; this.craftGrid[gridIndex] = null; }
        } else if (!slot) {
          this.craftGrid[gridIndex] = { id: cur.id, count: 1, dur: cur.dur };
          cur.count -= 1; if (cur.count <= 0) this.cursorStack = null;
        } else if (slot.id === cur.id) {
          slot.count += 1; cur.count -= 1; if (cur.count <= 0) this.cursorStack = null;
        }
      }
      this._afterInvChange();
    }

    // Resolve shapeless craft from the grid; recompute result.
    _resolveCraftGrid() {
      // Aggregate grid items by id.
      const counts = {};
      let total = 0;
      for (const s of this.craftGrid) { if (s) { counts[s.id] = (counts[s.id] || 0) + s.count; total += s.count; } }
      if (total === 0) { this.craftResult = null; return; }
      // Find a recipe whose cost multiset exactly matches the grid (shapeless).
      for (const r of AC.RECIPES) {
        if (r.needsTable && !this.nearTable) continue;
        const keys = Object.keys(r.cost);
        let match = keys.length > 0;
        for (const k of keys) {
          if ((counts[k] || 0) !== r.cost[k]) { match = false; break; }
          delete counts[k];
        }
        if (match && Object.keys(counts).length === 0) {
          // Use the first output item for the result icon.
          const outId = Object.keys(r.out)[0];
          this.craftResult = { id: outId, count: r.out[outId] };
          this._pendingRecipe = r;
          return;
        }
      }
      this.craftResult = null; this._pendingRecipe = null;
    }

    takeCraftResult() {
      if (!this.craftResult || !this._pendingRecipe) return;
      const r = this._pendingRecipe;
      // Consume one of each cost from the grid.
      for (const k of Object.keys(r.cost)) {
        let need = r.cost[k];
        for (let i = 0; i < 9 && need > 0; i++) {
          const s = this.craftGrid[i];
          if (s && s.id === k) {
            const take = Math.min(need, s.count);
            s.count -= take; need -= take;
            if (s.count <= 0) this.craftGrid[i] = null;
          }
        }
      }
      // Give output to cursor (or inventory if cursor empty).
      const outId = Object.keys(r.out)[0];
      const outCount = r.out[outId];
      if (this.cursorStack && this.cursorStack.id === outId) {
        this.cursorStack.count += outCount;
      } else if (!this.cursorStack) {
        this.cursorStack = { id: outId, count: outCount };
      } else {
        this.inventory.add(outId, outCount);
      }
      this.itemsCrafted++; this.score += 10;
      this.audio.craft();
      this._afterInvChange();
    }

    _afterInvChange() {
      this._resolveCraftGrid();
      this._renderInventorySlots();
      this._updateCursorEl();
      this._updateHeldVisual();
      this._renderRecipes();
    }

    _updateCursorEl() {
      const el = document.getElementById('cursor-item');
      if (!el) return;
      if (this.cursorStack) {
        el.innerHTML = this._slotInnerHTML(this.cursorStack, false);
        el.style.display = 'block';
      } else {
        el.style.display = 'none';
        el.innerHTML = '';
      }
    }

    _renderRecipes() {
      const list = document.getElementById('recipe-list');
      if (!list) return;
      list.innerHTML = '';
      AC.RECIPES.forEach((r) => {
        const needsTable = r.needsTable && !this.nearTable;
        const ok = !needsTable && Object.entries(r.cost).every(([k, v]) => this.inventory.count(k) >= v);
        const outId = Object.keys(r.out)[0];
        const it = AC.ITEMS[outId] || {};
        const costStr = Object.entries(r.cost).map(([k, v]) => `${v} ${(AC.ITEMS[k] && AC.ITEMS[k].name) || k}`).join(' + ');
        const card = document.createElement('div');
        card.className = 'recipe-card' + (ok ? '' : ' disabled');
        card.innerHTML = `
          <div class="rc-icon" style="background:${'#' + this._blockColor(outId).toString(16).padStart(6, '0')}22">${it.icon || ''}</div>
          <div class="rc-body">
            <div class="rc-name">${r.name}</div>
            <div class="rc-cost">${needsTable ? '🪵 Yasash stoli kerak' : costStr}</div>
          </div>
          <button class="rc-btn" ${ok ? '' : 'disabled'}>Yasash</button>`;
        card.querySelector('.rc-btn').addEventListener('click', () => this._craftFromList(r));
        list.appendChild(card);
      });
    }

    _craftFromList(r) {
      const needsTable = r.needsTable && !this.nearTable;
      if (needsTable) { this._toast('Avval yasash stoli yasang va unga yaqin keling!'); return; }
      if (!Object.entries(r.cost).every(([k, v]) => this.inventory.count(k) >= v)) { this._toast('Resurs yetarli emas!'); return; }
      for (const [k, v] of Object.entries(r.cost)) this.inventory.consume(k, v);
      for (const [k, v] of Object.entries(r.out)) this.inventory.add(k, v);
      this.itemsCrafted++; this.score += 10;
      this.audio.craft();
      this._toast(`✅ Yasaldi: ${r.name}`);
      this._renderInventorySlots(); this._renderHotbar(); this._renderRecipes(); this._updateHUD();
    }

    /* ------------------------------------------------------------------- HELD */
    _updateHeldVisual() {
      const held = this.inventory.get(this.hotbarSel);
      const T = this.THREE;
      const grp = this.player.heldGroup;
      // Remove previous children except keep nothing — rebuild a single mesh.
      while (grp.children.length) {
        const c = grp.children[0];
        grp.remove(c);
        if (c.geometry) c.geometry.dispose();
      }
      const matFor = (id) => new T.MeshLambertMaterial({ color: this._blockColor(id) });
      if (!held) {
        // Bare hand.
        const m = new T.Mesh(new T.BoxGeometry(0.14, 0.32, 0.14), new T.MeshLambertMaterial({ color: 0xf4c8a0 }));
        m.position.set(0, -0.16, 0); grp.add(m);
        return;
      }
      const it = AC.ITEMS[held.id];
      if (!it) return;
      if (it.kind === 'tool') {
        const handle = new T.Mesh(new T.BoxGeometry(0.08, 0.08, 0.42), new T.MeshLambertMaterial({ color: 0x8a5a26 }));
        handle.position.set(0, 0, 0.08); grp.add(handle);
        const headColor = it.color || 0x888888;
        let head;
        if (it.toolClass === 'sword') head = new T.Mesh(new T.BoxGeometry(0.06, 0.06, 0.34), new T.MeshLambertMaterial({ color: headColor }));
        else if (it.toolClass === 'pickaxe') head = new T.Mesh(new T.BoxGeometry(0.26, 0.08, 0.08), new T.MeshLambertMaterial({ color: headColor }));
        else if (it.toolClass === 'axe') head = new T.Mesh(new T.BoxGeometry(0.22, 0.16, 0.06), new T.MeshLambertMaterial({ color: headColor }));
        else head = new T.Mesh(new T.BoxGeometry(0.16, 0.18, 0.06), new T.MeshLambertMaterial({ color: headColor })); // shovel
        head.position.set(0, 0.04, -0.16); grp.add(head);
        grp.rotation.x = -0.2;
      } else if (it.kind === 'block') {
        const m = new T.Mesh(new T.BoxGeometry(0.26, 0.26, 0.26), matFor(held.id));
        m.position.set(0, -0.1, -0.05); grp.add(m);
      } else if (it.kind === 'food') {
        const m = new T.Mesh(new T.BoxGeometry(0.16, 0.16, 0.16), matFor(held.id));
        m.position.set(0, -0.1, -0.05); grp.add(m);
      } else {
        const m = new T.Mesh(new T.BoxGeometry(0.16, 0.16, 0.16), matFor(held.id));
        m.position.set(0, -0.1, -0.05); grp.add(m);
      }
      grp.rotation.x = 0;
    }

    /* ------------------------------------------------------------------- INPUT */
    _bindInput() {
      window.addEventListener('resize', () => this._onResize());

      window.addEventListener('keydown', (e) => this._onKey(e, true));
      window.addEventListener('keyup', (e) => this._onKey(e, false));

      window.addEventListener('wheel', (e) => {
        if (this.state !== 'playing') return;
        const dir = e.deltaY > 0 ? 1 : -1;
        this.hotbarSel = (this.hotbarSel + dir + 9) % 9;
        this._renderHotbar(); this._updateHeldVisual();
      }, { passive: true });

      document.addEventListener('pointerlockchange', () => {
        this.pointerLocked = document.pointerLockElement === this.canvas;
        if (this.state === 'playing' && !this.pointerLocked && !this.invModalOpen && !this.pauseOpen) {
          this._openPause();
        }
      });

      window.addEventListener('mousemove', (e) => {
        if (this.state !== 'playing') return;
        if (this.pointerLocked) {
          const s = this.settings.sensitivity;
          this.player.yaw -= e.movementX * s;
          const dy = e.movementY * s * (this.settings.invertY ? -1 : 1);
          this.player.pitch = AC.clamp(this.player.pitch - dy, -1.45, 1.45);
        }
        if (this.cursorStack) {
          const el = document.getElementById('cursor-item');
          if (el) { el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px'; }
        }
      });

      this.canvas.addEventListener('mousedown', (e) => {
        if (this.state !== 'playing') return;
        this.audio.unlock();
        if (!this.pointerLocked && !this.isTouch && this.canvas.requestPointerLock) {
          try { this.canvas.requestPointerLock(); } catch (err) {}
        }
        if (e.button === 0) { this.mouseDownLeft = true; this.player.triggerSwing(); }
        else if (e.button === 2) { this._useItem(); }
      });
      window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDownLeft = false; });
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      // Touch look on the right half of the screen.
      this.canvas.addEventListener('touchstart', (e) => {
        if (this.state !== 'playing') return;
        const t = e.changedTouches[0];
        if (t && t.clientX > window.innerWidth * 0.4) this.touchLookPrev = { x: t.clientX, y: t.clientY };
      }, { passive: true });
      this.canvas.addEventListener('touchmove', (e) => {
        if (!this.touchLookPrev || this.state !== 'playing') return;
        const t = Array.from(e.changedTouches).find(p => p.clientX > window.innerWidth * 0.4) || e.changedTouches[0];
        if (!t) return;
        const s = this.settings.sensitivity * 3;
        this.player.yaw -= (t.clientX - this.touchLookPrev.x) * s;
        this.player.pitch = AC.clamp(this.player.pitch - (t.clientY - this.touchLookPrev.y) * s, -1.45, 1.45);
        this.touchLookPrev = { x: t.clientX, y: t.clientY };
      }, { passive: true });
      this.canvas.addEventListener('touchend', () => { this.touchLookPrev = null; }, { passive: true });

      this._bindTouchStick();
      this._bindTouchButtons();
      this._bindMenuButtons();
    }

    _onKey(e, down) {
      this.keys[e.code] = down;
      if (!down) return;
      switch (e.code) {
        case 'KeyE':
          if (this.state === 'playing') { e.preventDefault(); this._openInventory(); }
          else if (this.state === 'inventory') { e.preventDefault(); this._closeInventory(); }
          break;
        case 'Escape':
          if (this.state === 'inventory') this._closeInventory();
          else if (this.state === 'playing') this._openPause();
          else if (this.state === 'paused') this._closePause();
          break;
        case 'KeyQ':
          if (this.state === 'playing') this._dropItem(false);
          else if (this.state === 'inventory') this._dropItem(true);
          break;
        case 'KeyF':
          if (this.state === 'playing') this._swapOffhand();
          break;
        case 'KeyR':
          if (this.state === 'dead' || this.state === 'playing') this.respawn();
          break;
        default:
          if (e.code.startsWith('Digit')) {
            const n = parseInt(e.code.slice(5), 10);
            if (n >= 1 && n <= 9) { this.hotbarSel = n - 1; this._renderHotbar(); this._updateHeldVisual(); }
          }
      }
    }

    _bindTouchStick() {
      const stick = document.getElementById('touch-stick');
      const knob = document.getElementById('touch-knob');
      if (!stick || !knob) return;
      const upd = (t) => {
        const r = stick.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        let dx = t.clientX - cx, dy = t.clientY - cy;
        const max = 30, dist = Math.hypot(dx, dy);
        if (dist > max) { dx = dx / dist * max; dy = dy / dist * max; }
        knob.style.transform = `translate(${dx}px,${dy}px)`;
        this.stickVec.x = dx / max; this.stickVec.y = dy / max;
      };
      stick.addEventListener('touchstart', (e) => { e.preventDefault(); if (e.touches[0]) upd(e.touches[0]); }, { passive: false });
      stick.addEventListener('touchmove', (e) => { e.preventDefault(); if (e.touches[0]) upd(e.touches[0]); }, { passive: false });
      const reset = () => { knob.style.transform = 'translate(0,0)'; this.stickVec.x = 0; this.stickVec.y = 0; };
      stick.addEventListener('touchend', reset);
      stick.addEventListener('touchcancel', reset);
    }

    _bindTouchButtons() {
      const bind = (id, fn) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(true); }, { passive: false });
        el.addEventListener('touchend', (e) => { e.preventDefault(); fn(false); }, { passive: false });
      };
      bind('touch-jump', (down) => { if (down && this.player.onGround) { this.player.vel.y = 8.4; this.player.onGround = false; this.audio.jump(); } });
      bind('touch-sprint', (down) => { this.touchSprint = down; });
      bind('touch-sneak', (down) => { this.touchSneak = down; });
      bind('touch-mine', (down) => { this.mouseDownLeft = down; if (down) this.player.triggerSwing(); });
      bind('touch-place', (down) => { if (down) this._useItem(); });
      const inv = document.getElementById('touch-inv');
      if (inv) inv.addEventListener('touchstart', (e) => { e.preventDefault(); if (this.state === 'playing') this._openInventory(); }, { passive: false });
    }

    _bindMenuButtons() {
      const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
      on('btn-start-game', () => this._startNewGame());
      on('btn-continue', () => this._continueGame());
      on('btn-resume', () => this._closePause());
      on('btn-pause-settings', () => this._openSettings(true));
      on('btn-pause-menu', () => this._backToMenu());
      on('btn-restart', () => this.respawn());
      on('btn-end-menu', () => this._backToMenu());
      on('btn-open-inv', () => { if (this.state === 'playing') this._openInventory(); });
      on('btn-close-inv', () => this._closeInventory());
      on('btn-take-result', () => this.takeCraftResult());
      on('btn-sound', (e) => {
        this.audio.unlock();
        this.settings.soundEnabled = !this.settings.soundEnabled;
        this.audio.enabled = this.settings.soundEnabled;
        e.currentTarget.textContent = this.settings.soundEnabled ? '🔊' : '🔇';
        this._saveSettings();
      });
      on('btn-settings-close', () => this._closeSettings());
      on('btn-fullscreen', () => this._toggleFullscreen());
    }

    /* ------------------------------------------------------------------- STATE */
    _show(elId, show) {
      const el = document.getElementById(elId);
      if (!el) return;
      if (show) { el.classList.remove('hidden'); el.classList.add('flex'); }
      else { el.classList.add('hidden'); el.classList.remove('flex'); }
    }

    _startNewGame() {
      this.audio.unlock();
      // Fresh world + stats.
      this.hp = this.maxHp; this.hunger = this.maxHunger; this.saturation = 5;
      this.score = 0; this.dayNumber = 1; this.dayProgress = 0.08;
      this.treesChopped = 0; this.itemsCrafted = 0;
      this.inventory = new AC.Inventory();
      this.inventory.add('planks', 8);
      this.inventory.add('torch', 5);
      this.inventory.add('apple', 3);
      this.inventory.add('stick', 4);
      this.hotbarSel = 0;
      this.world.clear();
      this.mobs.clear();
      this._clearParticles();
      this._clearDropped();
      // New seed.
      this.world.seed = (Math.random() * 1e9) | 0;
      this.state = 'loading';
      this._show('start-modal', false);
      this._show('loading-screen', true);
      this._updateLoadingProgress(0);
      this._renderHotbar(); this._renderInventorySlots(); this._renderRecipes();
      this._updateHUD();
    }

    _continueGame() {
      this.audio.unlock();
      if (!this._loadSave()) { this._toast('Saqlangan o\'yin topilmadi.'); return; }
      this.world.clear(); this.mobs.clear(); this._clearParticles(); this._clearDropped();
      this.state = 'loading';
      this._show('start-modal', false);
      this._show('loading-screen', true);
      this._updateLoadingProgress(0);
      this._renderHotbar(); this._renderInventorySlots(); this._renderRecipes();
      this._updateHUD();
    }

    _enterPlaying() {
      this.state = 'playing';
      this._show('reticle-layer', true);
      this._show('loading-screen', false);
      this._show('start-modal', false);
      this._show('pause-modal', false);
      this._show('gameover-modal', false);
      this._show('inv-modal', false);
      this.invModalOpen = false; this.pauseOpen = false;
      if ((this.isTouch || window.innerWidth < 768)) this._show('touch-controls', true);
      if (!this.isTouch && this.canvas.requestPointerLock) {
        try { this.canvas.requestPointerLock(); } catch (e) {}
      }
      this._updateHeldVisual();
      this._toast('🌲 ALICRAFT ga xush kelibsiz! Daraxt kesib, bolta yasang.');
    }

    _openInventory() {
      if (this.state !== 'playing') return;
      this.invModalOpen = true; this.state = 'inventory';
      this._exitPointerLock();
      this._show('inv-modal', true);
      this._show('touch-controls', false);
      this._renderInventorySlots(); this._renderRecipes(); this._updateCursorEl();
    }

    _closeInventory() {
      if (this.state !== 'inventory') return;
      // Return cursor stack + craft grid to inventory.
      if (this.cursorStack) { const left = this.inventory.add(this.cursorStack.id, this.cursorStack.count); this.cursorStack = null; }
      for (let i = 0; i < 9; i++) { const s = this.craftGrid[i]; if (s) { this.inventory.add(s.id, s.count); this.craftGrid[i] = null; } }
      this.craftResult = null;
      this._show('inv-modal', false);
      this._enterPlaying();
    }

    _openPause() {
      if (this.state !== 'playing') return;
      this.pauseOpen = true; this.state = 'paused';
      this._exitPointerLock();
      this._show('pause-modal', true);
    }

    _closePause() {
      if (this.state !== 'paused') return;
      this.pauseOpen = false;
      this._show('pause-modal', false);
      this.state = 'playing';
      if (!this.isTouch && this.canvas.requestPointerLock) { try { this.canvas.requestPointerLock(); } catch (e) {} }
    }

    _openSettings(fromPause) {
      this.settingsOpen = true;
      this._show('settings-modal', true);
      this._populateSettings();
    }
    _closeSettings() {
      this.settingsOpen = false;
      this._show('settings-modal', false);
      this._applySettings();
      this._saveSettings();
    }

    _backToMenu() {
      this.state = 'menu';
      this._exitPointerLock();
      this._show('pause-modal', false);
      this._show('settings-modal', false);
      this._show('gameover-modal', false);
      this._show('inv-modal', false);
      this._show('touch-controls', false);
      this._show('reticle-layer', false);
      this._show('start-modal', true);
      this._saveGame();
    }

    _exitPointerLock() {
      if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
    }

    respawn() {
      this.hp = this.maxHp; this.hunger = this.maxHunger; this.saturation = 5;
      this._clearDropped();
      const top = this.world.columnTop(0, 0);
      this.player.reset(0.5, top + 1.5, 0.5);
      this.state = 'playing';
      this._show('gameover-modal', false);
      this._show('reticle-layer', true);
      if ((this.isTouch || window.innerWidth < 768)) this._show('touch-controls', true);
      if (!this.isTouch && this.canvas.requestPointerLock) { try { this.canvas.requestPointerLock(); } catch (e) {} }
      this._toast("🖤 Qayta tug'ildingiz. Inventar saqlandi.");
    }

    _onResize() {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      const showTouch = (this.state === 'playing') && (this.isTouch || window.innerWidth < 768);
      this._show('touch-controls', showTouch);
    }

    /* ------------------------------------------------------------------- ITEM USE */
    _useItem() {
      if (this.state !== 'playing') return;
      const held = this.inventory.get(this.hotbarSel);
      if (!held) return;
      const it = AC.ITEMS[held.id];
      if (!it) return;
      if (it.kind === 'food') { this._eat(held); return; }
      if (it.kind === 'block') { this._placeBlock(held); return; }
    }

    _eat(held) {
      if (this.hunger >= this.maxHunger && (AC.ITEMS[held.id].health || 0) <= 0) { this._toast('Quvvatingiz to\'la!'); return; }
      const it = AC.ITEMS[held.id];
      this.hunger = Math.min(this.maxHunger, this.hunger + (it.hunger || 0));
      this.hp = Math.min(this.maxHp, this.hp + (it.health || 0));
      this.inventory.removeOne(this.hotbarSel);
      this.player.triggerSwing();
      this.audio.eat();
      this._toast(`🍖 Yeyildi: ${it.name}`);
      this._renderHotbar(); this._updateHeldVisual(); this._updateHUD();
    }

    _placeBlock(held) {
      const hit = this._playerRaycast();
      if (!hit) return;
      const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
      // Don't place inside the player.
      const p = this.player.pos;
      if (px === Math.floor(p.x + 0.5) && pz === Math.floor(p.z + 0.5) && (py === Math.floor(p.y + 0.5) || py === Math.floor(p.y + 1.5))) {
        // would intersect player feet or head
      }
      if (this.world.getBlock(px, py, pz)) return;
      const id = held.id;
      // Special: torch can only go on a solid neighbour.
      this.world.setBlock(px, py, pz, id);
      this.inventory.removeOne(this.hotbarSel);
      this.player.triggerSwing();
      this.audio.place();
      this.score += 2;
      this._renderHotbar(); this._updateHeldVisual();
    }

    _dropItem(fromInventory) {
      if (fromInventory) {
        if (!this.cursorStack) return;
        this._spawnDropped(this.cursorStack.id, 1, this.player.pos);
        this.cursorStack.count -= 1;
        if (this.cursorStack.count <= 0) this.cursorStack = null;
        this._renderInventorySlots(); this._updateCursorEl();
      } else {
        const held = this.inventory.get(this.hotbarSel);
        if (!held) return;
        this._spawnDropped(held.id, 1, this.player.pos);
        this.inventory.removeOne(this.hotbarSel);
        this._renderHotbar(); this._updateHeldVisual();
      }
      this.audio.drop();
    }

    _swapOffhand() {
      const main = this.inventory.get(this.hotbarSel);
      const off = this.inventory.get(40);
      this.inventory.set(this.hotbarSel, off);
      this.inventory.set(40, main);
      this.audio.uiClick();
      this._renderHotbar(); this._renderInventorySlots(); this._updateHeldVisual();
      this._toast('↔ Asosiy va ikkinchi qo\'l almashtirildi (F)');
    }

    /* ------------------------------------------------------------------- MINING */
    _playerRaycast() {
      const T = this.THREE;
      const origin = this.camera.position.clone();
      const dir = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      return this.world.raycast(origin, dir, 5.5);
    }

    _mineInfo(blockType, heldStack) {
      const def = AC.BLOCKS[blockType];
      if (!def || def.hardness >= 9999) return { speed: 0, drop: false };
      let speed = 1; let drop = false;
      const toolOk = heldStack && AC.ITEMS[heldStack.id] && AC.ITEMS[heldStack.id].kind === 'tool';
      if (!def.tool) {
        // No tool required: hand works; matching tool is faster.
        speed = 1.5; drop = true;
        if (toolOk && AC.ITEMS[heldStack.id].toolClass === def.tool) speed = AC.TOOL_TIERS._tierSpeed(AC.ITEMS[heldStack.id]) || 2;
      } else {
        if (toolOk && AC.ITEMS[heldStack.id].toolClass === def.tool && AC.ITEMS[heldStack.id].tier >= def.tier) {
          speed = AC.ITEMS[heldStack.id].speed; drop = true;
        } else if (toolOk && AC.ITEMS[heldStack.id].toolClass === def.tool) {
          speed = 1; drop = false; // correct class, too low tier
        } else {
          speed = 0.6; drop = false; // wrong tool / hand
        }
      }
      return { speed, drop };
    }

    _updateMining(dt) {
      const hit = this._playerRaycast();
      const hb = document.getElementById('harvest-progress-wrap');
      const pb = document.getElementById('harvest-progress-bar');
      const hint = document.getElementById('target-hint');

      if (!hit) {
        this.player.highlightBox.visible = false;
        this.miningKey = null; this.miningProg = 0;
        if (hb) hb.style.opacity = '0';
        if (hint) hint.style.opacity = '0';
        return;
      }
      const block = this.world.getBlock(hit.x, hit.y, hit.z);
      if (!block) return;
      const def = AC.BLOCKS[block];
      this.player.highlightBox.position.set(hit.x, hit.y, hit.z);
      this.player.highlightBox.visible = true;
      if (hint) { hint.textContent = def ? def.name : block; hint.style.opacity = '1'; }

      // Mob attack takes priority when left-clicking and a mob is in front.
      if (this.mouseDownLeft) {
        const T = this.THREE;
        const lookDir = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
        const held = this.inventory.get(this.hotbarSel);
        const dmg = (held && AC.ITEMS[held.id] && AC.ITEMS[held.id].kind === 'tool' && AC.ITEMS[held.id].damage) ? AC.ITEMS[held.id].damage : 1;
        if (this.mobs.playerAttack(this.camera.position, lookDir, 4, dmg)) {
          this.player.triggerSwing(); this.audio.swing();
          this.mouseDownLeft = false; // single strike per click
          return;
        }
      }

      if (!this.mouseDownLeft) {
        this.miningKey = null; this.miningProg = 0;
        if (hb) hb.style.opacity = '0';
        return;
      }

      const key = hit.x + ',' + hit.y + ',' + hit.z;
      if (this.miningKey !== key) { this.miningKey = key; this.miningProg = 0; }
      const held = this.inventory.get(this.hotbarSel);
      const info = this._mineInfo(block, held);
      if (info.speed <= 0) { // unbreakable (bedrock)
        if (hb) hb.style.opacity = '0';
        return;
      }
      const time = def.hardness / info.speed;
      this.miningProg += dt / Math.max(0.05, time);
      this.player.triggerSwing();

      this.stepSnd -= dt;
      if (this.stepSnd <= 0) {
        this.stepSnd = 0.25;
        if (def.tool === 'axe') this.audio.chop();
        else if (def.tool === 'shovel') this.audio.digDirt();
        else if (block === 'sand') this.audio.digSand();
        else this.audio.mine();
      }

      if (hb) hb.style.opacity = '1';
      if (pb) pb.style.width = Math.min(100, this.miningProg * 100) + '%';

      if (this.miningProg >= 1) {
        this._breakBlock(hit.x, hit.y, hit.z, block, info.drop);
        this.miningKey = null; this.miningProg = 0;
        if (hb) hb.style.opacity = '0';
      }
    }

    _breakBlock(x, y, z, blockType, willDrop) {
      const def = AC.BLOCKS[blockType];
      this.world.removeBlock(x, y, z, true);
      this._spawnParticles(new this.THREE.Vector3(x, y, z), this._blockColor(blockType), 8);
      this.audio.break_(def.tool === 'axe');

      if (blockType === 'leaves' || blockType === 'leaves_birch') {
        if (Math.random() < 0.06) { this._spawnDropped('apple', 1, new this.THREE.Vector3(x, y + 0.3, z)); this._toast('🍎 Bargdan olma tushdi!'); }
        return;
      }
      if (blockType === 'glass') { this.audio.break_(false); return; }
      if (!willDrop || !def.drop) return;

      if (def.drop === 'log' || def.drop === 'log_birch') { this.treesChopped++; this.score += 5; }
      else this.score += 3;

      // Drop as a pickup entity (auto-collected when walked over).
      this._spawnDropped(def.drop, 1, new this.THREE.Vector3(x, y + 0.3, z));
    }

    /* ------------------------------------------------------------------- DROPPED ITEMS */
    _spawnDropped(itemId, count, pos) {
      const T = this.THREE;
      const m = new T.Mesh(new T.BoxGeometry(0.25, 0.25, 0.25), new T.MeshLambertMaterial({ color: this._blockColor(itemId), emissive: this._blockColor(itemId), emissiveIntensity: 0.15 }));
      m.position.copy(pos);
      m.castShadow = true;
      this.scene.add(m);
      this.droppedItems.push({ mesh: m, id: itemId, count, vel: new T.Vector3((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2), life: 120 });
    }

    _updateDropped(dt) {
      const p = this.player.pos;
      for (let i = this.droppedItems.length - 1; i >= 0; i--) {
        const d = this.droppedItems[i];
        d.life -= dt;
        d.vel.y -= 18 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        const gx = Math.floor(d.mesh.position.x), gz = Math.floor(d.mesh.position.z);
        const gy = this.world.columnTop(gx, gz) + 0.5;
        if (d.mesh.position.y < gy) { d.mesh.position.y = gy; d.vel.y = 0; }
        d.mesh.rotation.y += dt * 2;
        // Pickup.
        const dist = Math.hypot(d.mesh.position.x - p.x, d.mesh.position.y - p.y, d.mesh.position.z - p.z);
        if (dist < 1.2) {
          const left = this.inventory.add(d.id, d.count);
          if (left === 0) {
            this.scene.remove(d.mesh);
            this.droppedItems.splice(i, 1);
            this.audio.pickup();
            this._renderHotbar(); this._renderRecipes();
            continue;
          } else { d.count = left; }
        }
        if (d.life <= 0) { this.scene.remove(d.mesh); this.droppedItems.splice(i, 1); }
      }
    }

    _clearDropped() {
      for (const d of this.droppedItems) this.scene.remove(d.mesh);
      this.droppedItems = [];
    }

    /* ------------------------------------------------------------------- PARTICLES */
    _spawnParticles(origin, hex, count) {
      const T = this.THREE;
      const mat = new T.MeshBasicMaterial({ color: hex });
      for (let i = 0; i < count; i++) {
        const m = new T.Mesh(new T.BoxGeometry(0.16, 0.16, 0.16), mat);
        m.position.copy(origin);
        this.scene.add(m);
        this.particles.push({ mesh: m, vel: new T.Vector3((Math.random() - 0.5) * 5, Math.random() * 4 + 1.5, (Math.random() - 0.5) * 5), life: 0.5 });
      }
    }
    _updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) { this.scene.remove(p.mesh); this.particles.splice(i, 1); continue; }
        p.vel.y -= 16 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
      }
    }
    _clearParticles() {
      for (const p of this.particles) this.scene.remove(p.mesh);
      this.particles = [];
    }

    /* ------------------------------------------------------------------- SURVIVAL */
    damagePlayer(amount, reason) {
      if (this.state !== 'playing') return;
      if (this.player.hurtCooldown > 0) return;
      // Armor mitigation (MC-ish: 4% per defense point, capped 80%).
      const def = this.inventory.armorDefense();
      const mit = Math.min(0.8, def * 0.04);
      const dmg = Math.max(0.5, amount * (1 - mit));
      this.player.hurtCooldown = 0.55;
      this.hp = Math.max(0, this.hp - dmg);
      this.audio.hurt();
      const vig = document.getElementById('damage-vignette');
      if (vig) { vig.style.opacity = '1'; setTimeout(() => { vig.style.opacity = '0'; }, 160); }
      this._updateHUD();
      if (this.hp <= 0) this._die(reason);
    }

    _die(reason) {
      this.state = 'dead';
      this._exitPointerLock();
      this._show('reticle-layer', false);
      this._show('touch-controls', false);
      const r = document.getElementById('gameover-reason'); if (r) r.textContent = reason || 'Halok bo\'ldingiz.';
      const es = document.getElementById('end-score'); if (es) es.textContent = String(this.score);
      const ed = document.getElementById('end-days'); if (ed) ed.textContent = String(this.dayNumber);
      const et = document.getElementById('end-trees'); if (et) et.textContent = String(this.treesChopped);
      const ec = document.getElementById('end-crafted'); if (ec) ec.textContent = String(this.itemsCrafted);
      this._show('gameover-modal', true);
    }

    _onMobDeath(m) {
      this.score += 25;
      if (m.kind === 'passive') {
        const drop = m.type === 'cow' ? 'raw_beef' : m.type === 'sheep' ? 'planks' : m.type === 'pig' ? 'raw_beef' : null;
        if (drop) this._spawnDropped(drop, m.type === 'cow' ? 2 : 1, m.pos.clone());
      } else {
        this._spawnDropped('iron_ingot', Math.random() < 0.3 ? 1 : 0, m.pos.clone());
      }
    }

    _updateSurvival(dt) {
      const p = this.player.pos;
      // Near crafting table?
      let nearTable = false;
      for (let dx = -3; dx <= 3 && !nearTable; dx++)
        for (let dy = -2; dy <= 2 && !nearTable; dy++)
          for (let dz = -3; dz <= 3 && !nearTable; dz++)
            if (this.world.getBlock(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz) === 'crafting_table') nearTable = true;
      this.nearTable = nearTable;

      // Campfire proximity heal.
      // (Campfires are torch-like; simple proximity handled via world scan.)
      let nearFire = false;
      for (let dx = -4; dx <= 4 && !nearFire; dx++)
        for (let dy = -2; dy <= 2 && !nearFire; dy++)
          for (let dz = -4; dz <= 4 && !nearFire; dz++) {
            const b = this.world.getBlock(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz);
            if (b === 'torch') nearFire = true;
          }

      // Hunger drain (sprint drains faster).
      this.hungerTimer += dt;
      const drain = this.player.sprinting ? 0.6 : 0.25;
      if (this.hungerTimer >= 4) {
        this.hungerTimer = 0;
        if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - drain);
        else this.hunger = Math.max(0, this.hunger - drain);
      }
      // Regen / starve.
      this.regenTimer += dt; this.starveTimer += dt;
      if (this.hunger >= 16 && this.hp < this.maxHp && this.regenTimer >= 3) {
        this.regenTimer = 0; this.hp = Math.min(this.maxHp, this.hp + 1); this.saturation = Math.max(0, this.saturation - 1);
      } else if (nearFire && this.hp < this.maxHp && this.regenTimer >= 2) {
        this.regenTimer = 0; this.hp = Math.min(this.maxHp, this.hp + 1);
      }
      if (this.hunger <= 0 && this.starveTimer >= 4) {
        this.starveTimer = 0;
        if (this.hp > 1) this.damagePlayer(1, 'Ochlikdan');
      }

      // Day/night.
      const prevNight = this.isNight();
      this.dayProgress += dt / this.dayLengthSeconds;
      if (this.dayProgress >= 1) { this.dayProgress -= 1; this.dayNumber++; this.score += 20; this._toast(`☀️ ${this.dayNumber}-kun boshlandi (+20)`); }
      const night = this.isNight();
      if (night && !prevNight) this._toast('🌙 Tun tushdi! Zombilar chiqdi.');

      // Sky/lighting.
      const dayCol = new this.THREE.Color(0x60a5fa);
      const nightCol = new this.THREE.Color(0x0b1530);
      const blend = night ? Math.min(1, (this.dayProgress - 0.6) / 0.12) : Math.max(0, 1 - this.dayProgress / 0.12);
      const col = dayCol.clone().lerp(nightCol, blend);
      this.scene.background.copy(col); this.fog.color.copy(col);
      this.sunLight.intensity = night ? 0.25 : 1.15;
      this.hemiLight.intensity = night ? 0.35 : 0.95;
      // Move the sun across the sky.
      const ang = this.dayProgress * Math.PI * 2;
      this.sunLight.position.set(Math.cos(ang) * 60, Math.sin(ang) * 60 + 10, 30);

      // Mobs.
      this.mobs.tick(dt, this.player.pos, night, night ? 6 : 0, 6);

      // Autosave.
      this.saveTimer += dt;
      if (this.saveTimer >= 15) { this.saveTimer = 0; this._saveGame(); }
    }

    isNight() { return this.dayProgress >= 0.6; }

    /* ------------------------------------------------------------------- HUD */
    _updateHUD() {
      const hearts = document.getElementById('hud-hp');
      if (hearts) hearts.innerHTML = this._heartsHtml(this.hp, this.maxHp, '❤', '#fb7185');
      const hungerEl = document.getElementById('hud-hunger');
      if (hungerEl) hungerEl.innerHTML = this._heartsHtml(this.hunger, this.maxHunger, '🍗', '#fbbf24');
      const armorEl = document.getElementById('hud-armor');
      const def = this.inventory.armorDefense();
      if (armorEl) armorEl.innerHTML = this._heartsHtml(def, 20, '🛡️', '#e2e8f0');
      const sc = document.getElementById('hud-score'); if (sc) sc.textContent = String(this.score);
      const day = document.getElementById('hud-day'); if (day) day.textContent = String(this.dayNumber);
      const mins = Math.floor(6 * 60 + this.dayProgress * 18 * 60);
      const hh = String(Math.floor(mins / 60) % 24).padStart(2, '0');
      const mm = String(mins % 60).padStart(2, '0');
      const clk = document.getElementById('hud-clock'); if (clk) clk.textContent = `${hh}:${mm}`;
      const ph = document.getElementById('hud-phase-label');
      if (ph) { ph.textContent = this.isNight() ? '🌙 Tun' : '☀️ Kunduz'; }
    }

    _heartsHtml(cur, max, icon, color) {
      const full = Math.floor(cur / 2);
      const half = (cur - full * 2) >= 1;
      const total = Math.ceil(max / 2);
      let h = '';
      for (let i = 0; i < total; i++) {
        if (i < full) h += `<span class="heart" style="color:${color}">${icon}</span>`;
        else if (i === full && half) h += `<span class="heart half" style="color:${color};opacity:.6">${icon}</span>`;
        else h += `<span class="heart empty">${icon}</span>`;
      }
      return h;
    }

    _toast(msg) {
      const el = document.getElementById('toast-msg');
      if (!el) return;
      el.textContent = msg;
      el.style.opacity = '1'; el.style.transform = 'translate(-50%,0)';
      clearTimeout(this._toastT);
      this._toastT = setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translate(-50%,-8px)'; }, 2000);
    }

    _updateLoadingProgress(p) {
      const bar = document.getElementById('loading-bar');
      const txt = document.getElementById('loading-text');
      if (bar) bar.style.width = Math.round(p * 100) + '%';
      if (txt) txt.textContent = Math.round(p * 100) + '%';
    }

    /* ------------------------------------------------------------------- SETTINGS */
    _loadSettings() {
      try { return JSON.parse(localStorage.getItem('alicraft.settings')) || {}; } catch (e) { return {}; }
    }
    _saveSettings() {
      try { localStorage.setItem('alicraft.settings', JSON.stringify(this.settings)); } catch (e) {}
    }
    _populateSettings() {
      const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
      const chk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val; };
      set('set-sens', this.settings.sensitivity * 1000);
      set('set-fov', this.settings.fov);
      set('set-render', this.settings.renderDistance);
      set('set-shadow', this.settings.shadowQuality);
      set('set-graphics', this.settings.graphics);
      set('set-vol', this.settings.masterVolume);
      chk('set-invert', this.settings.invertY);
      chk('set-fps', this.settings.showFps);
    }
    _applySettings() {
      // Read from settings panel if present.
      const num = (id, d) => { const el = document.getElementById(id); return el ? parseFloat(el.value) : d; };
      const str = (id, d) => { const el = document.getElementById(id); return el ? el.value : d; };
      const chk = (id, d) => { const el = document.getElementById(id); return el ? el.checked : d; };
      this.settings.sensitivity = num('set-sens', this.settings.sensitivity * 1000) / 1000;
      this.settings.fov = num('set-fov', this.settings.fov);
      this.settings.renderDistance = Math.round(num('set-render', this.settings.renderDistance));
      this.settings.shadowQuality = str('set-shadow', this.settings.shadowQuality);
      this.settings.graphics = str('set-graphics', this.settings.graphics);
      this.settings.masterVolume = num('set-vol', this.settings.masterVolume);
      this.settings.invertY = chk('set-invert', this.settings.invertY);
      this.settings.showFps = chk('set-fps', this.settings.showFps);
      this.audio.master = this.settings.masterVolume;
      this.audio.enabled = this.settings.soundEnabled;
      // Apply to renderer.
      const preset = AC.GRAPHICS_PRESETS[this.settings.graphics];
      this.world.renderDistance = this.settings.renderDistance;
      this.fog.density = preset.fog;
      this.camera.fov = this.settings.fov; this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
      this.renderer.shadowMap.enabled = this.settings.shadowQuality !== 'off';
      const sm = this.settings.shadowQuality === 'high' ? 2048 : this.settings.shadowQuality === 'med' ? 1024 : 512;
      this.sunLight.shadow.mapSize.width = sm; this.sunLight.shadow.mapSize.height = sm;
      this.sunLight.castShadow = this.settings.shadowQuality !== 'off';
      const fps = document.getElementById('hud-fps-wrap');
      if (fps) fps.style.display = this.settings.showFps ? '' : 'none';
    }
    _toggleFullscreen() {
      try {
        if (!document.fullscreenElement) { document.documentElement.requestFullscreen(); }
        else { document.exitFullscreen(); }
      } catch (e) {}
    }

    /* ------------------------------------------------------------------- SAVE GAME */
    _saveGame() {
      if (this.state !== 'playing' && this.state !== 'paused' && this.state !== 'menu') return;
      try {
        localStorage.setItem('alicraft.save', JSON.stringify({
          inv: this.inventory.serialize(), hotbar: this.hotbarSel,
          hp: this.hp, hunger: this.hunger, sat: this.saturation,
          day: this.dayNumber, prog: this.dayProgress,
          score: this.score, trees: this.treesChopped, crafted: this.itemsCrafted,
          seed: this.world.seed,
          px: this.player.pos.x, py: this.player.pos.y, pz: this.player.pos.z,
          yaw: this.player.yaw
        }));
      } catch (e) {}
    }
    _loadSave() {
      try {
        const d = JSON.parse(localStorage.getItem('alicraft.save'));
        if (!d) return false;
        this.inventory = new AC.Inventory(); this.inventory.deserialize(d.inv);
        this.hotbarSel = d.hotbar || 0;
        this.hp = d.hp; this.hunger = d.hunger; this.saturation = d.sat || 5;
        this.dayNumber = d.day || 1; this.dayProgress = d.prog || 0.08;
        this.score = d.score || 0; this.treesChopped = d.trees || 0; this.itemsCrafted = d.crafted || 0;
        this.world.seed = d.seed || ((Math.random() * 1e9) | 0);
        this._pendingPlayerPos = { x: d.px, y: d.py, z: d.pz, yaw: d.yaw };
        return true;
      } catch (e) { return false; }
    }

    /* ------------------------------------------------------------------- LOOP */
    loop(now) {
      requestAnimationFrame(this.loop);
      const raw = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(0.05, Math.max(0.001, raw));

      // FPS.
      this.fpsTimer += dt;
      if (this.fpsTimer >= 0.4) {
        this.fpsAvg = 1 / Math.max(0.001, raw);
        this.fpsTimer = 0;
        const fe = document.getElementById('hud-fps');
        if (fe) fe.textContent = Math.round(this.fpsAvg);
      }

      if (this.state === 'loading') {
        // Stream chunks around spawn / pending player pos.
        const target = this._pendingPlayerPos || { x: 0, y: 30, z: 0 };
        this.world.update(target.x, target.z, dt);
        const R = this.world.renderDistance;
        const total = (R * 2 + 1) * (R * 2 + 1);
        const built = this.world.chunks.size;
        this._updateLoadingProgress(Math.min(1, built / Math.max(1, total * 0.6)));
        if (this.world.isReady(target.x, target.z)) {
          // Place player on the surface.
          const top = this.world.columnTop(Math.floor(target.x), Math.floor(target.z));
          this.player.reset(target.x + 0.5, top + 1.5, target.z + 0.5);
          if (this._pendingPlayerPos && this._pendingPlayerPos.yaw != null) this.player.yaw = this._pendingPlayerPos.yaw;
          this._pendingPlayerPos = null;
          this.world.rebuildDirty();
          this._enterPlaying();
        }
        this.renderer.render(this.scene, this.camera);
        return;
      }

      if (this.state === 'menu') {
        const ang = now * 0.00025;
        this.camera.position.set(Math.cos(ang) * 24, 14, Math.sin(ang) * 24);
        this.camera.lookAt(0, 4, 0);
        this.world.update(0, 0, dt);
        this.renderer.render(this.scene, this.camera);
        return;
      }

      if (this.state === 'playing') {
        this.miningProg = this.miningProg || 0;
        this.stepSnd = this.stepSnd || 0;

        // Build movement input.
        let fwd = 0, right = 0;
        if (this.keys['KeyW'] || this.keys['ArrowUp']) fwd += 1;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) fwd -= 1;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) right += 1;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) right -= 1;
        if (Math.abs(this.stickVec.y) > 0.05 || Math.abs(this.stickVec.x) > 0.05) {
          fwd -= this.stickVec.y; right += this.stickVec.x;
        }
        const jump = !!(this.keys['Space']);
        const sprint = this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.touchSprint;
        const sneak = this.keys['ControlLeft'] || this.keys['ControlRight'] || this.touchSneak;

        this.player.update(dt, { fwd, right, jump, sprint, sneak });
        this.world.update(this.player.pos.x, this.player.pos.z, dt);
        this.world.rebuildDirty();
        this._updateMining(dt);
        this._updateSurvival(dt);
        this._updateDropped(dt);
        this._updateParticles(dt);
        this._updateHUD();
      } else {
        // paused / inventory / dead — keep particles & dropped items idle.
        this._updateParticles(dt);
      }

      this.renderer.render(this.scene, this.camera);
    }
  };

  // Helper for mine speed when a block needs no tool but a matching tool helps.
  AC.TOOL_TIERS._tierSpeed = function (item) {
    if (!item || item.kind !== 'tool') return null;
    return item.speed;
  };
})();
