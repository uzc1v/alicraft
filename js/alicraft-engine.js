class AlicraftEngine {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.audio = new SurvivalAudio();

    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'dead'
    this.invOpen = false;
    this.craftOpen = false;

    // Settings
    this.settings = {
      gfx: 'high',
      renderDist: 2,
      sensitivity: 1.0
    };

    // Survival & Player stats
    this.hp = 100;
    this.maxHp = 100;
    this.hunger = 100;
    this.maxHunger = 100;
    this.stamina = 100;
    this.armor = 0;
    this.score = 0;
    this.treesChopped = 0;
    this.itemsCrafted = 0;
    this.hurtCooldown = 0;
    this.stepTimer = 0;
    this.bobPhase = 0;

    // Day/Night cycle
    this.dayProgress = 0.12;
    this.dayNumber = 1;
    this.dayLengthSeconds = 95;

    // 36-slot Minecraft inventory (9 hotbar + 27 main) + offhand
    this.slots = new Array(36).fill(null);
    this.selectedSlot = 0;
    this.selectedInvIndex = 0;
    this.offhandItem = null; // { id, count }

    this.initDefaultInventory();

    // Three.js setup
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x60a5fa);
    this.scene.fog = new THREE.FogExp2(0x60a5fa, 0.012);

    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.1, 180);
    this.camera.rotation.order = 'YXZ';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.blockMats = {
      grass: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#5c4033', '#4ade80', 'grass') }),
      dirt: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#6b4423', '#523218', 'noise') }),
      stone: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#64748b', '#475569', 'noise') }),
      cobblestone: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#52525b', '#3f3f46', 'gravel') }),
      sand: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#eab308', '#ca8a04', 'noise') }),
      gravel: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#71717a', '#a1a1aa', 'gravel') }),
      wood: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#78350f', '#451a03', 'log') }),
      plank: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#d97706', '#b45309', 'log') }),
      leaves: new THREE.MeshLambertMaterial({ color: 0x22c55e }),
      coal_ore: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#64748b', '#18181b', 'ore') }),
      iron_ore: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#64748b', '#f97316', 'ore') }),
      gold_ore: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#64748b', '#facc15', 'ore') }),
      diamond_ore: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#64748b', '#22d3ee', 'ore') }),
      bedrock: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#18181b', '#09090b', 'noise') }),
      glass: new THREE.MeshLambertMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.45 }),
      torch: new THREE.MeshLambertMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.95 }),
      campfire: new THREE.MeshLambertMaterial({ color: 0xea580c, emissive: 0xf97316, emissiveIntensity: 0.9 }),
      crafting_table: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#b45309', '#78350f', 'log') }),
      furnace: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#52525b', '#f97316', 'ore') }),
      chest: new THREE.MeshLambertMaterial({ map: makeVoxelTex('#a16207', '#713f12', 'log') }),
      water: new THREE.MeshLambertMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.72 })
    };

    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);

    // Chunk & World collections
    this.chunkSize = 12;
    this.loadedChunks = new Set();
    this.worldBlocks = new Map();
    this.solidMeshes = [];
    this.campfires = [];
    this.mobs = []; // { mesh, pos, hp, hostile, speed, animPhase, hitCooldown }
    this.particles = [];

    // Highlight box
    const edgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02));
    this.highlightBox = new THREE.LineSegments(
      edgesGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })
    );
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    // First-person hand + tool/block group
    this.heldGroup = new THREE.Group();
    this.heldGroup.position.set(0.38, -0.34, -0.56);
    this.handMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.34),
      new THREE.MeshLambertMaterial({ color: 0xfdba74 })
    );
    this.heldMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.44), this.blockMats.plank);
    this.heldMesh.position.set(0, 0.04, -0.14);
    this.heldGroup.add(this.handMesh);
    this.heldGroup.add(this.heldMesh);
    this.camera.add(this.heldGroup);
    this.scene.add(this.camera);

    // Player physics state (sprint, sneak, edge-sneaking)
    this.player = {
      pos: new THREE.Vector3(0.5, 6, 0.5),
      vel: new THREE.Vector3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      radius: 0.34,
      standingHeight: 1.72,
      sneakHeight: 1.28,
      height: 1.72,
      onGround: false,
      sprinting: false,
      sneaking: false,
      swingTime: 0,
      fallStartY: null
    };

    // Input & timers
    this.miningTargetKey = null;
    this.miningProgress = 0;
    this.mouseDownLeft = false;
    this.keys = {};
    this.pointerLocked = false;
    this.spawnTimer = 0;
    this.hungerDrainTimer = 0;
    this.fpsFrames = 0;
    this.fpsClock = 0;
    this.currentFps = 60;

    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.stickVec = { x: 0, y: 0 };
    this.touchLookPrev = null;
    this.touchSprintToggle = false;
    this.touchSneakToggle = false;

    this.setupLights();
    this.runLoadingSequence();
    this.updateHeldVisual();
    this.renderHotbar();
    this.renderInventoryModal();
    this.renderRecipes();
    this.updateHUD();
    this.bindEvents();

    this.lastTime = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  initDefaultInventory() {
    this.slots.fill(null);
    this.slots[0] = { id: 'axe_wood', count: 1 };
    this.slots[1] = { id: 'pickaxe_wood', count: 1 };
    this.slots[2] = { id: 'sword_wood', count: 1 };
    this.slots[3] = { id: 'plank', count: 8 };
    this.slots[4] = { id: 'cobblestone', count: 6 };
    this.slots[5] = { id: 'torch', count: 6 };
    this.slots[6] = { id: 'campfire', count: 1 };
    this.slots[7] = { id: 'ration', count: 3 };
    this.slots[8] = { id: 'dirt', count: 8 };
    this.offhandItem = { id: 'torch', count: 4 };
    this.armor = 0;
  }

  runLoadingSequence() {
    const bar = document.getElementById('loading-bar');
    const txt = document.getElementById('loading-text');
    const screen = document.getElementById('loading-screen');

    this.ensureChunksAround(0, 0);
    this.spawnAmbientMobs(5);
    this.respawnPlayerOnSurface();

    setTimeout(() => {
      if (bar) bar.style.width = '65%';
      if (txt) txt.textContent = 'Biome, daraxt va rudalar joylashtirilmoqda...';
    }, 120);

    setTimeout(() => {
      if (bar) bar.style.width = '100%';
      if (txt) txt.textContent = 'ALICRAFT tayyor!';
      if (screen) {
        screen.style.opacity = '0';
        setTimeout(() => screen.classList.add('hidden'), 450);
      }
    }, 320);
  }

  setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xbae6fd, 0x3f2e21, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.15);
    this.sunLight.position.set(28, 44, 24);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    const d = 36;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
  }

  applyGraphicsSettings() {
    const gfx = this.settings.gfx;
    const labelEl = document.getElementById('hud-gfx-label');
    if (gfx === 'low') {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.scene.fog.density = 0.018;
      if (labelEl) labelEl.textContent = 'Low';
    } else if (gfx === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.scene.fog.density = 0.014;
      if (labelEl) labelEl.textContent = 'Medium';
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.scene.fog.density = 0.011;
      if (labelEl) labelEl.textContent = 'High';
    }
  }

  blockKey(x, y, z) { return `${x},${y},${z}`; }
  chunkKey(cx, cz) { return `${cx},${cz}`; }

  // =========================================================================
  // CHUNK LOADING & UNLOADING (Mountains, Forests, Plains, Rivers, Lakes, Caves, Ores, Sand)
  // =========================================================================
  ensureChunksAround(px, pz) {
    const cs = this.chunkSize;
    const pcx = Math.floor(px / cs);
    const pcz = Math.floor(pz / cs);
    const rd = this.settings.renderDist;

    const needed = new Set();
    for (let dx = -rd; dx <= rd; dx++) {
      for (let dz = -rd; dz <= rd; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const ck = this.chunkKey(cx, cz);
        needed.add(ck);
        if (!this.loadedChunks.has(ck)) {
          this.generateChunk(cx, cz);
          this.loadedChunks.add(ck);
        }
      }
    }

    // Unload distant chunks to keep FPS smooth
    for (const ck of Array.from(this.loadedChunks)) {
      if (!needed.has(ck)) {
        const [ucx, ucz] = ck.split(',').map(Number);
        this.unloadChunk(ucx, ucz);
        this.loadedChunks.delete(ck);
      }
    }
  }

  generateChunk(cx, cz) {
    const cs = this.chunkSize;
    const startX = cx * cs;
    const startZ = cz * cs;
    const heightMap = new Map();

    for (let lx = 0; lx < cs; lx++) {
      for (let lz = 0; lz < cs; lz++) {
        const x = startX + lx;
        const z = startZ + lz;

        // Mountains + Plains + River/Lake contour
        const mountain = Math.max(0, Math.sin(x * 0.055) * Math.cos(z * 0.055) - 0.35) * 8.5;
        const rolling = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 2.2 + Math.sin((x + z) * 0.07) * 1.4;
        const riverBand = Math.abs(Math.sin(x * 0.06 + Math.cos(z * 0.05) * 1.6));
        const isRiver = riverBand < 0.09;
        const isLake = Math.hypot(x + 10, z - 8) < 4.2;

        let surfaceY = Math.max(1, Math.round(2 + rolling + mountain));
        if (isRiver || isLake) surfaceY = 1;
        heightMap.set(`${x},${z}`, { surfaceY, isRiver, isLake, mountain });

        this.setBlock(x, 0, z, 'bedrock', false);

        for (let y = 1; y <= surfaceY; y++) {
          // Simple cave pocket below surface
          const caveNoise = Math.sin(x * 0.27) * Math.cos(y * 0.37) * Math.sin(z * 0.27);
          if (y < surfaceY && y >= 2 && caveNoise > 0.56) {
            continue;
          }

          if (y < surfaceY) {
            const r = Math.random();
            if (r < 0.03) this.setBlock(x, y, z, 'diamond_ore', false);
            else if (r < 0.08) this.setBlock(x, y, z, 'gold_ore', false);
            else if (r < 0.18) this.setBlock(x, y, z, 'iron_ore', false);
            else if (r < 0.26) this.setBlock(x, y, z, 'coal_ore', false);
            else if (y <= surfaceY - 2) this.setBlock(x, y, z, 'stone', false);
            else this.setBlock(x, y, z, isRiver || isLake ? 'sand' : 'dirt', false);
          } else {
            if (isRiver || isLake) {
              this.setBlock(x, y, z, 'water', false);
              if (!this.worldBlocks.has(this.blockKey(x, y - 1, z))) {
                this.setBlock(x, y - 1, z, 'sand', false);
              }
            } else if (mountain > 3.2) {
              this.setBlock(x, y, z, Math.random() < 0.25 ? 'gravel' : 'stone', false);
            } else if (Math.abs(x - 14) < 5 && Math.abs(z + 12) < 5) {
              this.setBlock(x, y, z, 'sand', false);
            } else {
              const sRoll = Math.random();
              if (sRoll < 0.03) this.setBlock(x, y, z, 'coal_ore', false);
              else if (sRoll < 0.055) this.setBlock(x, y, z, 'iron_ore', false);
              else this.setBlock(x, y, z, 'grass', false);
            }
          }
        }
      }
    }

    // Trees on grass
    for (let lx = 1; lx < cs - 1; lx += 3) {
      for (let lz = 1; lz < cs - 1; lz += 3) {
        const x = startX + lx;
        const z = startZ + lz;
        if (Math.hypot(x, z) < 3.5) continue;
        const info = heightMap.get(`${x},${z}`);
        if (!info) continue;
        const top = this.worldBlocks.get(this.blockKey(x, info.surfaceY, z));
        if (!top || top.type !== 'grass') continue;

        if (Math.random() < 0.55) {
          const trunkH = 3 + ((Math.abs(x * 7 + z * 11)) % 2);
          for (let ty = 1; ty <= trunkH; ty++) {
            this.setBlock(x, info.surfaceY + ty, z, 'wood', false);
          }
          const crownY = info.surfaceY + trunkH + 1;
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              for (let dy = -1; dy <= 1; dy++) {
                if (Math.abs(dx) === 1 && Math.abs(dz) === 1 && dy === 1) continue;
                const k = this.blockKey(x + dx, crownY + dy, z + dz);
                if (!this.worldBlocks.has(k)) this.setBlock(x + dx, crownY + dy, z + dz, 'leaves', false);
              }
            }
          }
        }
      }
    }
  }

  unloadChunk(cx, cz) {
    const cs = this.chunkSize;
    const x0 = cx * cs;
    const z0 = cz * cs;
    for (let x = x0; x < x0 + cs; x++) {
      for (let z = z0; z < z0 + cs; z++) {
        for (let y = 0; y <= 18; y++) {
          const k = this.blockKey(x, y, z);
          const b = this.worldBlocks.get(k);
          if (b) {
            this.scene.remove(b.mesh);
            const idx = this.solidMeshes.indexOf(b.mesh);
            if (idx !== -1) this.solidMeshes.splice(idx, 1);
            this.worldBlocks.delete(k);
          }
        }
      }
    }
  }

  setBlock(x, y, z, type, trackChunk = true) {
    const key = this.blockKey(x, y, z);
    if (this.worldBlocks.has(key)) this.removeBlock(x, y, z, false);
    const mat = this.blockMats[type];
    if (!mat) return null;

    const mesh = new THREE.Mesh(this.boxGeo, mat);
    mesh.position.set(x, y, z);
    if (type === 'torch') {
      mesh.scale.set(0.28, 0.65, 0.28);
      mesh.position.y = y - 0.17;
    } else if (type === 'campfire') {
      mesh.scale.set(0.95, 0.45, 0.95);
      mesh.position.y = y - 0.27;
    } else {
      mesh.castShadow = this.settings.gfx !== 'low' && type !== 'water' && type !== 'glass';
      mesh.receiveShadow = this.settings.gfx !== 'low';
    }

    this.scene.add(mesh);
    const entry = { x, y, z, type, mesh, isSolid: type !== 'water' && type !== 'torch' };
    this.worldBlocks.set(key, entry);
    if (entry.isSolid) this.solidMeshes.push(mesh);

    if (type === 'campfire' || type === 'torch') {
      const light = new THREE.PointLight(type === 'campfire' ? 0xff8c24 : 0xfacc15, type === 'campfire' ? 1.8 : 1.1, type === 'campfire' ? 12 : 8);
      light.position.set(x, y + 0.6, z);
      this.scene.add(light);
      this.campfires.push({ x, y, z, light });
    }

    if (trackChunk) {
      const ck = this.chunkKey(Math.floor(x / this.chunkSize), Math.floor(z / this.chunkSize));
      this.loadedChunks.add(ck);
    }
    return entry;
  }

  removeBlock(x, y, z, grantLoot = true) {
    const key = this.blockKey(x, y, z);
    const entry = this.worldBlocks.get(key);
    if (!entry || entry.type === 'bedrock') return;

    this.scene.remove(entry.mesh);
    this.worldBlocks.delete(key);
    const sIdx = this.solidMeshes.indexOf(entry.mesh);
    if (sIdx !== -1) this.solidMeshes.splice(sIdx, 1);

    for (let i = this.campfires.length - 1; i >= 0; i--) {
      if (this.campfires[i].x === x && this.campfires[i].y === y && this.campfires[i].z === z) {
        this.scene.remove(this.campfires[i].light);
        this.campfires.splice(i, 1);
      }
    }

    if (grantLoot) {
      const colorMap = { wood: 0xb45309, leaves: 0x22c55e, diamond_ore: 0x22d3ee, gold_ore: 0xfacc15, iron_ore: 0xf97316 };
      this.spawnParticles(new THREE.Vector3(x, y, z), colorMap[entry.type] || 0x94a3b8, 8);

      const dropMap = {
        grass: 'dirt',
        dirt: 'dirt',
        stone: 'cobblestone',
        cobblestone: 'cobblestone',
        sand: 'sand',
        gravel: 'gravel',
        wood: 'wood',
        plank: 'plank',
        leaves: 'leaves',
        coal_ore: 'coal',
        iron_ore: 'iron_ore',
        gold_ore: 'gold_ore',
        diamond_ore: 'diamond',
        glass: 'glass',
        torch: 'torch',
        crafting_table: 'crafting_table',
        furnace: 'furnace',
        chest: 'chest',
        campfire: 'campfire'
      };

      const dropId = dropMap[entry.type];
      if (dropId) {
        const extra = (entry.type === 'wood' && this.getHeldTool('axe') && Math.random() < 0.35) ? 2 : 1;
        this.addItemToInventory(dropId, extra);
        if (entry.type === 'wood') {
          this.treesChopped++;
          this.score += 15 * extra;
          this.audio.breakBlock(true);
        } else {
          this.score += (entry.type === 'diamond_ore' ? 40 : 10);
          this.audio.breakBlock(false);
        }
        this.showToast(`+${extra} ${ITEM_META[dropId]?.name || dropId}`);
      }
      this.updateHUD();
      this.renderHotbar();
      this.renderInventoryModal();
      this.renderRecipes();
    }
  }

  respawnPlayerOnSurface() {
    let highestY = 3;
    for (let y = 14; y >= 1; y--) {
      if (this.worldBlocks.has(this.blockKey(0, y, 0))) {
        highestY = y;
        break;
      }
    }
    this.player.pos.set(0.5, highestY + 1.2, 0.5);
    this.player.vel.set(0, 0, 0);
    this.player.yaw = 0;
    this.player.pitch = 0;
    this.player.fallStartY = null;
  }

  // =========================================================================
  // INVENTORY (36 slots + Offhand + Armor + Split + Drop + Merge)
  // =========================================================================
  addItemToInventory(id, count = 1) {
    let rem = count;
    // Stack into existing slots first
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s && s.id === id && s.count < 64) {
        const add = Math.min(64 - s.count, rem);
        s.count += add;
        rem -= add;
        if (rem <= 0) return true;
      }
    }
    // Empty slot
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i]) {
        const add = Math.min(64, rem);
        this.slots[i] = { id, count: add };
        rem -= add;
        if (rem <= 0) return true;
      }
    }
    return rem <= 0;
  }

  getItemCount(id) {
    let sum = 0;
    for (const s of this.slots) {
      if (s && s.id === id) sum += s.count;
    }
    if (this.offhandItem && this.offhandItem.id === id) sum += this.offhandItem.count;
    return sum;
  }

  consumeItemFromInventory(id, count = 1) {
    let rem = count;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s && s.id === id) {
        const take = Math.min(s.count, rem);
        s.count -= take;
        rem -= take;
        if (s.count <= 0) this.slots[i] = null;
        if (rem <= 0) return true;
      }
    }
    return rem <= 0;
  }

  getActiveSlotItem() {
    return this.slots[this.selectedSlot];
  }

  getHeldTool(preferredType = null) {
    const active = this.getActiveSlotItem();
    if (active && ITEM_META[active.id]?.tool) {
      const m = ITEM_META[active.id];
      if (!preferredType || m.tool === preferredType) return m;
    }
    return null;
  }

  swapOffhand() {
    const activeIdx = this.selectedSlot;
    const active = this.slots[activeIdx];
    const tmp = this.offhandItem;
    this.offhandItem = active ? { ...active } : null;
    this.slots[activeIdx] = tmp ? { ...tmp } : null;
    this.audio.placeBlock();
    this.updateHeldVisual();
    this.renderHotbar();
    this.renderInventoryModal();
    this.updateHUD();
  }

  dropSelectedItem() {
    const idx = this.invOpen ? this.selectedInvIndex : this.selectedSlot;
    const item = this.slots[idx];
    if (!item) return;

    const dropPos = this.camera.position.clone().addScaledVector(
      new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion),
      1.2
    );
    this.spawnParticles(dropPos, 0xfbbf24, 5);
    item.count -= 1;
    if (item.count <= 0) this.slots[idx] = null;

    this.audio.placeBlock();
    this.showToast(`🗑️ ${ITEM_META[item.id]?.name || item.id} tashlandi`);
    this.renderHotbar();
    this.renderInventoryModal();
    this.updateHeldVisual();
  }

  splitSelectedStack() {
    const item = this.slots[this.selectedInvIndex];
    if (!item || item.count < 2) return;
    const emptyIdx = this.slots.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      this.showToast('Bo\'sh slot yo\'q!');
      return;
    }
    const half = Math.floor(item.count / 2);
    item.count -= half;
    this.slots[emptyIdx] = { id: item.id, count: half };
    this.audio.placeBlock();
    this.renderHotbar();
    this.renderInventoryModal();
  }

  // =========================================================================
  // RAYCASTING, MINING, BLOCK PLACEMENT & CONSUMABLES
  // =========================================================================
  getLookRaycast() {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const raycaster = new THREE.Raycaster(origin, dir, 0.1, 5.5);
    const hits = raycaster.intersectObjects(this.solidMeshes, false);
    if (!hits.length) return null;
    const hit = hits[0];
    const bx = Math.round(hit.object.position.x);
    const by = Math.round(hit.object.position.y);
    const bz = Math.round(hit.object.position.z);
    const block = this.worldBlocks.get(this.blockKey(bx, by, bz));
    if (!block) return null;
    const normal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    return { block, normal };
  }

  getHarvestSpeedMultiplier(blockType) {
    const active = this.getActiveSlotItem();
    const meta = active ? ITEM_META[active.id] : null;
    if (!meta || !meta.tool) return 1.0;

    if (meta.tool === 'axe' && (blockType === 'wood' || blockType === 'plank' || blockType === 'leaves')) {
      return meta.tier;
    }
    if (meta.tool === 'pickaxe' && (blockType.includes('stone') || blockType.includes('ore') || blockType === 'furnace')) {
      return meta.tier;
    }
    if (meta.tool === 'shovel' && (blockType === 'dirt' || blockType === 'grass' || blockType === 'sand' || blockType === 'gravel')) {
      return meta.tier;
    }
    return 1.25;
  }

  updateTargetingAndHarvest(dt) {
    const wrap = document.getElementById('harvest-progress-wrap');
    const bar = document.getElementById('harvest-progress-bar');
    const hint = document.getElementById('target-hint');

    const hitInfo = this.getLookRaycast();
    if (!hitInfo) {
      this.highlightBox.visible = false;
      this.miningTargetKey = null;
      this.miningProgress = 0;
      if (wrap) wrap.style.opacity = '0';
      if (hint) hint.style.opacity = '0';
      return;
    }

    const { block } = hitInfo;
    this.highlightBox.position.copy(block.mesh.position);
    this.highlightBox.scale.copy(block.mesh.scale);
    this.highlightBox.visible = true;

    if (hint) {
      hint.textContent = ITEM_META[block.type]?.name || block.type;
      hint.style.opacity = '1';
    }

    const key = this.blockKey(block.x, block.y, block.z);
    const activeMining = this.mouseDownLeft;

    if (activeMining && block.type !== 'bedrock') {
      if (this.miningTargetKey !== key) {
        this.miningTargetKey = key;
        this.miningProgress = 0;
      }
      this.player.swingTime = 0.18;
      const mult = this.getHarvestSpeedMultiplier(block.type);
      const hardness = ITEM_META[block.type]?.hardness || 0.8;
      this.miningProgress += (dt * mult) / hardness;

      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.22;
        if (block.type === 'wood' || block.type === 'plank') this.audio.chopWood();
        else this.audio.mineStone();
      }

      if (wrap && bar) {
        wrap.style.opacity = '1';
        bar.style.width = `${Math.min(100, this.miningProgress * 100)}%`;
      }

      if (this.miningProgress >= 1) {
        this.removeBlock(block.x, block.y, block.z, true);
        this.miningTargetKey = null;
        this.miningProgress = 0;
        if (wrap) wrap.style.opacity = '0';
      }
    } else {
      this.miningTargetKey = null;
      this.miningProgress = 0;
      if (wrap) wrap.style.opacity = '0';
    }
  }

  useOrPlaceActiveItem() {
    if (this.state !== 'playing' || this.invOpen || this.craftOpen) return;
    const slotItem = this.getActiveSlotItem();
    if (!slotItem) return;
    const meta = ITEM_META[slotItem.id];
    if (!meta) return;

    if (meta.consumable) {
      this.hunger = Math.min(this.maxHunger, this.hunger + (meta.hunger || 30));
      this.hp = Math.min(this.maxHp, this.hp + (meta.hp || 10));
      slotItem.count -= 1;
      if (slotItem.count <= 0) this.slots[this.selectedSlot] = null;
      this.audio.craftItem();
      this.showToast(`🍖 ${meta.name} yeyildi!`);
      this.updateHUD();
      this.renderHotbar();
      this.renderInventoryModal();
      return;
    }

    if (meta.armor) {
      this.armor = Math.min(20, this.armor + (meta.armor || 10));
      slotItem.count -= 1;
      if (slotItem.count <= 0) this.slots[this.selectedSlot] = null;
      this.audio.craftItem();
      this.showToast(`🛡️ Armor +${meta.armor}!`);
      this.updateHUD();
      this.renderHotbar();
      this.renderInventoryModal();
      return;
    }

    if (!meta.block) return;
    const hitInfo = this.getLookRaycast();
    if (!hitInfo) return;

    const px = Math.round(hitInfo.block.x + hitInfo.normal.x);
    const py = Math.round(hitInfo.block.y + hitInfo.normal.y);
    const pz = Math.round(hitInfo.block.z + hitInfo.normal.z);

    if (py < 1 || py > 24) return;
    if (this.worldBlocks.has(this.blockKey(px, py, pz))) return;

    if (meta.block !== 'torch') {
      const pMinX = this.player.pos.x - this.player.radius;
      const pMaxX = this.player.pos.x + this.player.radius;
      const pMinY = this.player.pos.y;
      const pMaxY = this.player.pos.y + this.player.height;
      const pMinZ = this.player.pos.z - this.player.radius;
      const pMaxZ = this.player.pos.z + this.player.radius;
      if (px + 0.5 > pMinX && px - 0.5 < pMaxX && py + 0.5 > pMinY && py - 0.5 < pMaxY && pz + 0.5 > pMinZ && pz - 0.5 < pMaxZ) {
        return;
      }
    }

    this.setBlock(px, py, pz, meta.block, true);
    slotItem.count -= 1;
    if (slotItem.count <= 0) this.slots[this.selectedSlot] = null;
    this.player.swingTime = 0.16;
    this.score += 5;
    this.audio.placeBlock();
    this.updateHUD();
    this.renderHotbar();
    this.renderInventoryModal();
    this.updateHeldVisual();
  }

  // =========================================================================
  // CRAFTING
  // =========================================================================
  canCraft(recipe) {
    return Object.entries(recipe.cost).every(([k, amt]) => this.getItemCount(k) >= amt);
  }

  craftRecipe(recipeId) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe || !this.canCraft(recipe)) return;

    Object.entries(recipe.cost).forEach(([k, amt]) => this.consumeItemFromInventory(k, amt));
    Object.entries(recipe.give).forEach(([k, amt]) => this.addItemToInventory(k, amt));

    this.itemsCrafted++;
    this.score += recipe.score;
    this.audio.craftItem();
    this.showToast(`✅ Yasaldi: ${recipe.name} (+${recipe.score})`);
    this.updateHeldVisual();
    this.updateHUD();
    this.renderHotbar();
    this.renderInventoryModal();
    this.renderRecipes();
  }

  // =========================================================================
  // MOVEMENT: WALK, SPRINT (Shift), SNEAK + EDGE-SNEAKING (Ctrl), JUMP, FALL DMG
  // =========================================================================
  isNight() {
    return this.dayProgress >= 0.65;
  }

  hasSolidGroundAt(x, z, footY) {
    const gx = Math.round(x);
    const gz = Math.round(z);
    const gy = Math.round(footY - 0.65);
    const b = this.worldBlocks.get(this.blockKey(gx, gy, gz));
    return !!(b && b.isSolid);
  }

  updatePlayerMovement(dt) {
    const p = this.player;

    // Sneak state (Ctrl or touch toggle)
    const wantsSneak = !!(this.keys['ControlLeft'] || this.keys['ControlRight'] || this.touchSneakToggle);
    p.sneaking = wantsSneak;
    const targetHeight = p.sneaking ? p.sneakHeight : p.standingHeight;
    p.height += (targetHeight - p.height) * Math.min(1, 14 * dt);

    // Sprint state (Shift or touch toggle, requires stamina & not sneaking)
    const wantsSprint = !!(this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.touchSprintToggle);
    const movingForward = !!(this.keys['KeyW'] || this.keys['ArrowUp'] || this.stickVec.y < -0.15);
    if (wantsSprint && movingForward && !p.sneaking && this.stamina > 2 && this.hunger > 10) {
      p.sprinting = true;
      this.stamina = Math.max(0, this.stamina - 22 * dt);
    } else {
      p.sprinting = false;
      this.stamina = Math.min(100, this.stamina + 15 * dt);
    }

    let speed = 6.8;
    if (p.sprinting) speed = 10.6;
    else if (p.sneaking) speed = 3.2;

    let fwd = 0;
    let right = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) fwd += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) fwd -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) right += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) right -= 1;

    if (Math.abs(this.stickVec.y) > 0.05 || Math.abs(this.stickVec.x) > 0.05) {
      fwd -= this.stickVec.y;
      right += this.stickVec.x;
    }

    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw);
    const rz = -Math.sin(p.yaw);

    let mx = fx * fwd + rx * right;
    let mz = fz * fwd + rz * right;
    const len = Math.hypot(mx, mz);
    if (len > 0.001) {
      mx = (mx / len) * speed;
      mz = (mz / len) * speed;
    }

    p.vel.x = mx;
    p.vel.z = mz;
    p.vel.y -= 24 * dt;

    if (this.keys['Space'] && p.onGround) {
      p.vel.y = 8.7;
      p.onGround = false;
      this.audio.jump();
    }

    // Track fall start for fall damage
    if (!p.onGround && p.vel.y < 0 && p.fallStartY === null) {
      p.fallStartY = p.pos.y;
    }

    // Collide X with Minecraft Edge-Sneaking protection
    const nextX = p.pos.x + p.vel.x * dt;
    const edgeBlockedX = p.onGround && p.sneaking && !this.hasSolidGroundAt(nextX, p.pos.z, p.pos.y);
    if (!edgeBlockedX && !this.collidesWorld(nextX, p.pos.y, p.pos.z)) {
      p.pos.x = nextX;
    }

    // Collide Z with Minecraft Edge-Sneaking protection
    const nextZ = p.pos.z + p.vel.z * dt;
    const edgeBlockedZ = p.onGround && p.sneaking && !this.hasSolidGroundAt(p.pos.x, nextZ, p.pos.y);
    if (!edgeBlockedZ && !this.collidesWorld(p.pos.x, p.pos.y, nextZ)) {
      p.pos.z = nextZ;
    }

    // Collide Y
    p.pos.y += p.vel.y * dt;
    const wasOnGround = p.onGround;
    p.onGround = false;
    if (this.collidesWorld(p.pos.x, p.pos.y, p.pos.z)) {
      p.pos.y -= p.vel.y * dt;
      if (p.vel.y < 0) {
        p.onGround = true;
        if (!wasOnGround && p.fallStartY !== null) {
          const dropDist = p.fallStartY - p.pos.y;
          if (dropDist > 5.2) {
            const fallDmg = Math.min(45, Math.round((dropDist - 4.5) * 6));
            this.damagePlayer(fallDmg, 'Balandlikdan yiqilib tushdingiz!');
          }
          p.fallStartY = null;
        }
      }
      p.vel.y = 0;
    }

    if (p.pos.y < 1.5) {
      p.pos.y = 6;
      p.vel.y = 0;
      p.fallStartY = null;
    }

    // Stream chunks around player
    this.ensureChunksAround(p.pos.x, p.pos.z);

    // Camera height + natural bobbing
    const horizSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (p.onGround && horizSpeed > 0.5) {
      this.bobPhase += dt * (p.sprinting ? 14 : p.sneaking ? 7 : 10);
    }
    const bobY = (p.onGround && horizSpeed > 0.5) ? Math.sin(this.bobPhase) * (p.sneaking ? 0.025 : 0.055) : 0;
    const bobX = (p.onGround && horizSpeed > 0.5) ? Math.cos(this.bobPhase * 0.5) * 0.035 : 0;

    const eyeOffset = p.height - 0.24;
    this.camera.position.set(p.pos.x + bobX, p.pos.y + eyeOffset + bobY, p.pos.z);
    this.camera.rotation.y = p.yaw;
    this.camera.rotation.x = p.pitch;

    // Held hand/tool swing & crouch/sprint positioning
    const crouchY = p.sneaking ? -0.41 : -0.34;
    if (p.swingTime > 0) {
      p.swingTime = Math.max(0, p.swingTime - dt);
      const sw = Math.sin((p.swingTime / 0.18) * Math.PI) * 0.45;
      this.heldGroup.position.set(0.38 - sw * 0.2, crouchY + sw * 0.15, -0.56 - sw * 0.25);
      this.heldGroup.rotation.x = -sw * 1.15;
    } else {
      this.heldGroup.position.set(0.38 + bobX * 0.4, crouchY + Math.abs(bobY) * 0.5, -0.56);
      this.heldGroup.rotation.x = 0;
    }
  }

  collidesWorld(px, py, pz) {
    const minX = px - this.player.radius;
    const maxX = px + this.player.radius;
    const minY = py;
    const maxY = py + this.player.height;
    const minZ = pz - this.player.radius;
    const maxZ = pz + this.player.radius;

    for (let x = Math.floor(minX + 0.5); x <= Math.floor(maxX + 0.5); x++) {
      for (let y = Math.floor(minY + 0.5); y <= Math.floor(maxY + 0.5); y++) {
        for (let z = Math.floor(minZ + 0.5); z <= Math.floor(maxZ + 0.5); z++) {
          const blk = this.worldBlocks.get(this.blockKey(x, y, z));
          if (blk && blk.isSolid) {
            if (maxX > x - 0.5 && minX < x + 0.5 && maxY > y - 0.5 && minY < y + 0.5 && maxZ > z - 0.5 && minZ < z + 0.5) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  // =========================================================================
  // DAY/NIGHT, SURVIVAL & MOBS (Friendly + Forest + Night Hostile)
  // =========================================================================
  spawnAmbientMobs(count = 5) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const dist = 7 + Math.random() * 8;
      this.createMob(Math.cos(ang) * dist, Math.sin(ang) * dist, false);
    }
  }

  createMob(x, z, hostile = false) {
    const color = hostile ? 0x3b0764 : 0xf8fafc;
    const emissive = hostile ? 0x9333ea : 0x000000;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.82, 0.82),
      new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: hostile ? 0.35 : 0 })
    );
    mesh.position.set(x, 4, z);
    mesh.castShadow = this.settings.gfx !== 'low';
    this.scene.add(mesh);

    this.mobs.push({
      mesh,
      pos: mesh.position,
      hp: hostile ? 45 : 25,
      hostile,
      speed: hostile ? 4.0 : 2.0,
      animPhase: Math.random() * 6,
      hitCooldown: 0
    });
  }

  updateDayNightAndSurvival(dt) {
    const prevNight = this.isNight();
    this.dayProgress += dt / this.dayLengthSeconds;
    if (this.dayProgress >= 1) {
      this.dayProgress -= 1;
      this.dayNumber++;
      this.score += 50;
      this.showToast(`☀️ ${this.dayNumber}-kun boshlandi! (+50 ball)`);
    }

    const night = this.isNight();
    if (night && !prevNight) this.showToast('🌙 Tun boshlandi! Dushman moblar paydo bo\'ladi.');

    const dayColor = new THREE.Color(0x60a5fa);
    const nightColor = new THREE.Color(0x091124);
    const blend = night ? Math.min(1, (this.dayProgress - 0.65) / 0.12) : Math.max(0, 1 - this.dayProgress / 0.12);
    const activeColor = dayColor.clone().lerp(nightColor, blend);
    this.scene.background.copy(activeColor);
    this.scene.fog.color.copy(activeColor);
    this.sunLight.intensity = night ? 0.22 : 1.15;
    this.hemiLight.intensity = night ? 0.32 : 0.95;

    let nearCampfire = false;
    for (const cf of this.campfires) {
      if (Math.hypot(this.player.pos.x - cf.x, this.player.pos.z - cf.z) < 5.5) {
        nearCampfire = true;
        break;
      }
    }

    this.hungerDrainTimer += dt;
    if (this.hungerDrainTimer >= 2.2) {
      this.hungerDrainTimer = 0;
      const drain = nearCampfire ? 0.25 : (this.player.sprinting ? 1.6 : 1.05);
      this.hunger = Math.max(0, this.hunger - drain);
      if (nearCampfire && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 2.5);
      if (this.hunger <= 0) this.damagePlayer(3, 'Quvvatingiz tugab ketdi!');
    }

    if (night) {
      this.spawnTimer -= dt;
      const hostileCount = this.mobs.filter((m) => m.hostile).length;
      if (this.spawnTimer <= 0 && hostileCount < 5) {
        this.spawnTimer = 5.0;
        const ang = Math.random() * Math.PI * 2;
        const dist = 11 + Math.random() * 6;
        this.createMob(this.player.pos.x + Math.cos(ang) * dist, this.player.pos.z + Math.sin(ang) * dist, true);
      }
    }

    this.updateMobs(dt);
  }

  updateMobs(dt) {
    const attacking = this.mouseDownLeft;
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const sword = this.getHeldTool('sword');

    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const mob = this.mobs[i];
      mob.hitCooldown = Math.max(0, mob.hitCooldown - dt);
      mob.animPhase += dt * 7;

      const toPlayer = new THREE.Vector3().subVectors(this.player.pos, mob.pos);
      toPlayer.y = 0;
      const dist = toPlayer.length();

      if (mob.hostile && dist > 0.2) {
        toPlayer.normalize();
        mob.pos.x += toPlayer.x * mob.speed * dt;
        mob.pos.z += toPlayer.z * mob.speed * dt;
      } else {
        mob.pos.x += Math.cos(mob.animPhase * 0.25) * mob.speed * 0.45 * dt;
        mob.pos.z += Math.sin(mob.animPhase * 0.25) * mob.speed * 0.45 * dt;
      }

      mob.mesh.position.y += Math.abs(Math.sin(mob.animPhase)) * 0.02;

      let groundY = 1.45;
      const gx = Math.round(mob.pos.x);
      const gz = Math.round(mob.pos.z);
      for (let y = 10; y >= 0; y--) {
        if (this.worldBlocks.has(this.blockKey(gx, y, gz))) {
          groundY = y + 0.9;
          break;
        }
      }
      mob.pos.y += (groundY - mob.pos.y) * Math.min(1, 10 * dt);

      const toMob = new THREE.Vector3().subVectors(mob.pos, this.camera.position);
      const aimDist = toMob.length();
      if (attacking && aimDist < 4.5 && this.player.swingTime > 0.1) {
        if (toMob.normalize().dot(lookDir) > 0.85) {
          const dmg = sword ? sword.dmg : 12;
          mob.hp -= dmg;
          this.player.swingTime = 0.08;
          this.audio.chopWood();
          this.spawnParticles(mob.pos, mob.hostile ? 0xa855f7 : 0xffffff, 6);
          if (mob.hp <= 0) {
            this.scene.remove(mob.mesh);
            this.mobs.splice(i, 1);
            this.addItemToInventory(mob.hostile ? 'diamond' : 'ration', 1);
            this.score += mob.hostile ? 45 : 20;
            this.showToast(mob.hostile ? '👾 Tungi mob yo\'q qilindi! +1 Diamond' : '🐑 Ozuqa olindi! +1 Food Ration');
            this.updateHUD();
            this.renderHotbar();
            this.renderInventoryModal();
            continue;
          }
        }
      }

      if (mob.hostile && dist < 1.35 && mob.hitCooldown <= 0) {
        mob.hitCooldown = 1.25;
        this.damagePlayer(14, 'Tungi mob hujum qildi!');
      }
    }
  }

  damagePlayer(amount, reason) {
    if (this.state !== 'playing' || this.hurtCooldown > 0) return;
    this.hurtCooldown = 0.55;
    const reduced = Math.max(1, Math.round(amount * (1 - this.armor * 0.03)));
    this.hp = Math.max(0, this.hp - reduced);
    this.audio.hurt();

    const vig = document.getElementById('damage-vignette');
    if (vig) {
      vig.style.opacity = '1';
      setTimeout(() => { vig.style.opacity = '0'; }, 160);
    }
    this.updateHUD();
    if (this.hp <= 0) this.triggerGameOver(reason);
  }

  triggerGameOver(reason) {
    this.state = 'dead';
    if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    document.getElementById('reticle-layer').classList.add('hidden');
    document.getElementById('touch-controls').classList.add('hidden');
    document.getElementById('gameover-reason').textContent = reason;
    document.getElementById('end-score').textContent = String(this.score);
    document.getElementById('end-days').textContent = String(this.dayNumber);
    document.getElementById('end-trees').textContent = String(this.treesChopped);
    document.getElementById('end-crafted').textContent = String(this.itemsCrafted);

    const modal = document.getElementById('gameover-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  restartGame() {
    this.audio.unlock();
    this.hp = 100;
    this.hunger = 100;
    this.stamina = 100;
    this.score = 0;
    this.treesChopped = 0;
    this.itemsCrafted = 0;
    this.dayProgress = 0.12;
    this.dayNumber = 1;
    this.selectedSlot = 0;
    this.selectedInvIndex = 0;
    this.initDefaultInventory();

    this.mobs.forEach((m) => this.scene.remove(m.mesh));
    this.mobs = [];
    this.particles.forEach((p) => this.scene.remove(p.mesh));
    this.particles = [];

    this.worldBlocks.forEach((b) => this.scene.remove(b.mesh));
    this.worldBlocks.clear();
    this.solidMeshes = [];
    this.loadedChunks.clear();
    this.campfires.forEach((c) => this.scene.remove(c.light));
    this.campfires = [];

    this.ensureChunksAround(0, 0);
    this.spawnAmbientMobs(5);
    this.respawnPlayerOnSurface();
    this.updateHeldVisual();
    this.renderHotbar();
    this.renderInventoryModal();
    this.renderRecipes();
    this.updateHUD();

    document.getElementById('start-modal').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('gameover-modal').classList.remove('flex');
    document.getElementById('reticle-layer').classList.remove('hidden');
    if (this.isTouch || window.innerWidth < 768) {
      document.getElementById('touch-controls').classList.remove('hidden');
    }

    this.state = 'playing';
    if (!this.isTouch && this.canvas.requestPointerLock) {
      try { this.canvas.requestPointerLock(); } catch (e) {}
    }
    this.showToast('⛏️ ALICRAFT dunyosiga xush kelibsiz!');
  }

  spawnParticles(origin, hex, count = 8) {
    if (this.settings.gfx === 'low') return;
    const mat = new THREE.MeshBasicMaterial({ color: hex });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), mat);
      m.position.copy(origin);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5 + 1.5, (Math.random() - 0.5) * 6),
        life: 0.45
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vel.y -= 16 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
    }
  }

  // =========================================================================
  // UI RENDERING (Hotbar, Inventory E, Crafting C, HUD)
  // =========================================================================
  updateHeldVisual() {
    const slot = this.getActiveSlotItem();
    if (!slot) {
      this.heldMesh.visible = false;
      return;
    }
    this.heldMesh.visible = true;
    const meta = ITEM_META[slot.id];
    if (meta && meta.block && this.blockMats[meta.block]) {
      this.heldMesh.material = this.blockMats[meta.block];
      this.heldMesh.scale.set(0.9, 0.9, 0.9);
    } else if (slot.id.includes('diamond')) {
      this.heldMesh.material = new THREE.MeshLambertMaterial({ color: 0x22d3ee, emissive: 0x0284c7, emissiveIntensity: 0.35 });
      this.heldMesh.scale.set(0.7, 1.35, 0.7);
    } else if (slot.id.includes('iron')) {
      this.heldMesh.material = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
      this.heldMesh.scale.set(0.7, 1.25, 0.7);
    } else {
      this.heldMesh.material = this.blockMats.plank;
      this.heldMesh.scale.set(0.75, 1.2, 0.75);
    }
  }

  renderHotbar() {
    const container = document.getElementById('hotbar-container');
    if (!container) return;
    container.innerHTML = '';

    for (let i = 0; i < 9; i++) {
      const item = this.slots[i];
      const meta = item ? ITEM_META[item.id] : null;
      const isActive = i === this.selectedSlot;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `relative flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-xl border border-white/15 bg-slate-800/80 text-center transition-all cursor-pointer ${
        isActive ? 'hotbar-active' : 'hover:bg-slate-700/80'
      }`;
      btn.innerHTML = `
        <span class="absolute top-0.5 left-1 text-[9px] font-bold text-slate-400">${i + 1}</span>
        <span class="text-lg leading-none">${meta ? meta.icon : '·'}</span>
        <span class="text-[9px] font-extrabold text-amber-300 leading-none mt-1">${item && item.count > 1 ? item.count : ''}</span>
      `;
      btn.addEventListener('click', () => {
        this.selectedSlot = i;
        this.updateHeldVisual();
        this.renderHotbar();
      });
      container.appendChild(btn);
    }
  }

  renderInventoryModal() {
    const mainGrid = document.getElementById('inv-main-grid');
    const hbGrid = document.getElementById('inv-hotbar-grid');
    if (!mainGrid || !hbGrid) return;
    mainGrid.innerHTML = '';
    hbGrid.innerHTML = '';

    const makeSlotEl = (idx) => {
      const item = this.slots[idx];
      const meta = item ? ITEM_META[item.id] : null;
      const isSel = idx === this.selectedInvIndex;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = meta ? `${meta.name} (${item.count})` : 'Bo\'sh slot';
      btn.className = `relative flex flex-col items-center justify-center h-12 rounded-xl border border-white/15 bg-slate-800/85 hover:bg-slate-700 cursor-pointer ${
        isSel ? 'inv-slot-selected' : ''
      }`;
      btn.innerHTML = `
        <span class="text-lg leading-none">${meta ? meta.icon : ''}</span>
        <span class="text-[10px] font-extrabold text-amber-300 leading-none mt-0.5">${item ? item.count : ''}</span>
      `;

      btn.addEventListener('click', () => {
        // Merge or swap with previously selected slot
        if (this.selectedInvIndex !== idx) {
          const prev = this.slots[this.selectedInvIndex];
          const curr = this.slots[idx];
          if (prev && curr && prev.id === curr.id && curr.count < 64) {
            const move = Math.min(64 - curr.count, prev.count);
            curr.count += move;
            prev.count -= move;
            if (prev.count <= 0) this.slots[this.selectedInvIndex] = null;
          } else {
            this.slots[idx] = prev;
            this.slots[this.selectedInvIndex] = curr;
          }
        }
        this.selectedInvIndex = idx;
        if (idx < 9) this.selectedSlot = idx;
        this.updateHeldVisual();
        this.renderHotbar();
        this.renderInventoryModal();
      });
      return btn;
    };

    for (let i = 9; i < 36; i++) mainGrid.appendChild(makeSlotEl(i));
    for (let i = 0; i < 9; i++) hbGrid.appendChild(makeSlotEl(i));

    const sel = this.slots[this.selectedInvIndex];
    const selMeta = sel ? ITEM_META[sel.id] : null;
    document.getElementById('inv-selected-info').textContent = selMeta ? `${selMeta.name} x${sel.count}` : 'Hech narsa';
    document.getElementById('inv-armor-val').textContent = `${this.armor} / 20`;
    document.getElementById('inv-offhand-val').textContent = this.offhandItem
      ? `${ITEM_META[this.offhandItem.id]?.icon || ''} ${ITEM_META[this.offhandItem.id]?.name || ''} (${this.offhandItem.count})`
      : 'Bo\'sh';
  }

  renderRecipes() {
    const strip = document.getElementById('craft-res-strip');
    const grid = document.getElementById('recipes-grid');
    if (!strip || !grid) return;

    const tracked = ['wood', 'plank', 'cobblestone', 'coal', 'iron_ore', 'iron_ingot', 'diamond', 'sand'];
    strip.innerHTML = tracked.map((id) => `
      <div class="bg-slate-900/80 rounded-xl p-2 border border-white/5">
        <div class="text-slate-300 truncate">${ITEM_META[id]?.icon || ''} ${ITEM_META[id]?.name || id}</div>
        <div class="font-arcade text-base font-bold text-amber-300">${this.getItemCount(id)}</div>
      </div>
    `).join('');

    grid.innerHTML = '';
    RECIPES.forEach((r) => {
      const ok = this.canCraft(r);
      const costStr = Object.entries(r.cost).map(([k, v]) => `${v} ${ITEM_META[k]?.name || k}`).join(' + ');
      const card = document.createElement('div');
      card.className = `flex items-center justify-between gap-3 p-3 rounded-2xl border ${
        ok ? 'bg-slate-800/90 border-amber-400/40' : 'bg-slate-950/60 border-white/10 opacity-75'
      }`;
      card.innerHTML = `
        <div class="flex items-start gap-2.5">
          <div class="text-2xl mt-0.5">${r.icon}</div>
          <div>
            <div class="font-bold text-sm text-white">${r.name}</div>
            <div class="text-[11px] text-slate-300 leading-snug">${r.desc}</div>
            <div class="text-[11px] text-amber-300 font-semibold mt-1">Kerak: ${costStr}</div>
          </div>
        </div>
        <button ${ok ? '' : 'disabled'} class="btn-voxel shrink-0 px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs cursor-pointer">
          Yasash
        </button>
      `;
      card.querySelector('button').addEventListener('click', () => this.craftRecipe(r.id));
      grid.appendChild(card);
    });
  }

  toggleInventory(force = null) {
    if (this.state !== 'playing' && force !== false) return;
    this.invOpen = force !== null ? force : !this.invOpen;
    if (this.invOpen) this.toggleCraftModal(false);

    const modal = document.getElementById('inventory-modal');
    if (this.invOpen) {
      this.renderInventoryModal();
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
    } else {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      if (this.state === 'playing' && !this.craftOpen && !this.isTouch && this.canvas.requestPointerLock) {
        try { this.canvas.requestPointerLock(); } catch (e) {}
      }
    }
  }

  toggleCraftModal(force = null) {
    if (this.state !== 'playing' && force !== false) return;
    this.craftOpen = force !== null ? force : !this.craftOpen;
    if (this.craftOpen) this.toggleInventory(false);

    const modal = document.getElementById('craft-modal');
    if (this.craftOpen) {
      this.renderRecipes();
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
    } else {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      if (this.state === 'playing' && !this.invOpen && !this.isTouch && this.canvas.requestPointerLock) {
        try { this.canvas.requestPointerLock(); } catch (e) {}
      }
    }
  }

  updateHUD() {
    document.getElementById('hud-hp-bar').style.width = `${(this.hp / this.maxHp) * 100}%`;
    document.getElementById('hud-hp-text').textContent = `${Math.ceil(this.hp)} / ${this.maxHp}`;
    document.getElementById('hud-hunger-bar').style.width = `${(this.hunger / this.maxHunger) * 100}%`;
    document.getElementById('hud-hunger-text').textContent = `${Math.round(this.hunger)}%`;
    document.getElementById('hud-stamina-bar').style.width = `${this.stamina}%`;
    document.getElementById('hud-stamina-text').textContent = `${Math.round(this.stamina)}%`;
    document.getElementById('hud-armor-bar').style.width = `${(this.armor / 20) * 100}%`;
    document.getElementById('hud-armor-text').textContent = String(this.armor);

    document.getElementById('hud-score').textContent = String(this.score);
    document.getElementById('hud-day').textContent = String(this.dayNumber);

    const totalMinutes = Math.floor(6 * 60 + this.dayProgress * 18 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    document.getElementById('hud-clock').textContent = `${hh}:${mm}`;

    const phaseEl = document.getElementById('hud-phase-label');
    if (this.isNight()) {
      phaseEl.textContent = '🌙 Tun';
      phaseEl.className = 'text-[10px] uppercase tracking-wider font-bold text-purple-300';
    } else {
      phaseEl.textContent = '☀️ Kunduz';
      phaseEl.className = 'text-[10px] uppercase tracking-wider font-bold text-sky-300';
    }

    const fpsEl = document.getElementById('hud-fps');
    if (fpsEl) fpsEl.textContent = String(this.currentFps);
    const coordsEl = document.getElementById('hud-coords');
    if (coordsEl) coordsEl.textContent = `${Math.round(this.player.pos.x)}, ${Math.round(this.player.pos.y)}, ${Math.round(this.player.pos.z)}`;
    const stanceEl = document.getElementById('hud-stance');
    if (stanceEl) stanceEl.textContent = this.player.sneaking ? 'Sneak (Edge-Safe)' : this.player.sprinting ? 'Sprint ⚡' : 'Normal';
    const offEl = document.getElementById('hud-offhand');
    if (offEl) offEl.textContent = this.offhandItem ? `${ITEM_META[this.offhandItem.id]?.name || ''} (${this.offhandItem.count})` : 'Bo\'sh';
  }

  showToast(msg) {
    const el = document.getElementById('toast-msg');
    if (!el) return;
    el.textContent = msg;
    el.style.opacity = '1';
    el.style.transform = 'translate(-50%, 0)';
    clearTimeout(this._toastId);
    this._toastId = setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translate(-50%, -8px)';
    }, 1800);
  }

  // =========================================================================
  // EVENTS & MAIN LOOP
  // =========================================================================
  bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.state === 'playing' && !this.invOpen && !this.craftOpen && (this.isTouch || window.innerWidth < 768)) {
        document.getElementById('touch-controls').classList.remove('hidden');
      } else {
        document.getElementById('touch-controls').classList.add('hidden');
      }
    });

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;

      if (e.code === 'KeyE') {
        if (this.state === 'playing') {
          e.preventDefault();
          this.toggleInventory();
        }
      } else if (e.code === 'KeyC' || e.code === 'Tab') {
        if (this.state === 'playing') {
          e.preventDefault();
          this.toggleCraftModal();
        }
      } else if (e.code === 'KeyF') {
        if (this.state === 'playing' && !this.invOpen && !this.craftOpen) {
          this.swapOffhand();
        }
      } else if (e.code === 'KeyQ') {
        if (this.state === 'playing' && !this.craftOpen) {
          this.dropSelectedItem();
        }
      } else if (e.code === 'Escape') {
        if (this.invOpen) this.toggleInventory(false);
        else if (this.craftOpen) this.toggleCraftModal(false);
      } else if (e.code === 'KeyR') {
        if (this.state === 'playing' || this.state === 'dead') this.restartGame();
      } else if (e.code.startsWith('Digit')) {
        const num = parseInt(e.code.replace('Digit', ''), 10);
        if (num >= 1 && num <= 9) {
          this.selectedSlot = num - 1;
          this.selectedInvIndex = num - 1;
          this.updateHeldVisual();
          this.renderHotbar();
          this.renderInventoryModal();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    window.addEventListener('wheel', (e) => {
      if (this.state !== 'playing' || this.invOpen || this.craftOpen) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      this.selectedSlot = (this.selectedSlot + dir + 9) % 9;
      this.selectedInvIndex = this.selectedSlot;
      this.updateHeldVisual();
      this.renderHotbar();
    }, { passive: true });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || this.invOpen || this.craftOpen) return;
      if (this.pointerLocked || this.mouseDownLeft) {
        const sens = 0.0023 * this.settings.sensitivity;
        this.player.yaw -= e.movementX * sens;
        this.player.pitch = Math.max(-1.45, Math.min(1.45, this.player.pitch - e.movementY * sens));
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing' || this.invOpen || this.craftOpen) return;
      this.audio.unlock();
      if (!this.pointerLocked && !this.isTouch && this.canvas.requestPointerLock) {
        try { this.canvas.requestPointerLock(); } catch (err) {}
      }
      if (e.button === 0) {
        this.mouseDownLeft = true;
        this.player.swingTime = 0.16;
      } else if (e.button === 2) {
        this.useOrPlaceActiveItem();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDownLeft = false;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Touch controls
    this.canvas.addEventListener('touchstart', (e) => {
      if (this.state !== 'playing' || this.invOpen || this.craftOpen) return;
      const t = e.changedTouches[0];
      if (t && t.clientX > window.innerWidth * 0.35) {
        this.touchLookPrev = { x: t.clientX, y: t.clientY };
      }
    }, { passive: true });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.touchLookPrev || this.state !== 'playing' || this.invOpen || this.craftOpen) return;
      const t = Array.from(e.changedTouches).find((pt) => pt.clientX > window.innerWidth * 0.35) || e.changedTouches[0];
      if (!t) return;
      this.player.yaw -= (t.clientX - this.touchLookPrev.x) * 0.0065 * this.settings.sensitivity;
      this.player.pitch = Math.max(-1.45, Math.min(1.45, this.player.pitch - (t.clientY - this.touchLookPrev.y) * 0.0065 * this.settings.sensitivity));
      this.touchLookPrev = { x: t.clientX, y: t.clientY };
    }, { passive: true });

    this.canvas.addEventListener('touchend', () => { this.touchLookPrev = null; }, { passive: true });

    const stick = document.getElementById('touch-stick');
    const knob = document.getElementById('touch-knob');
    const updateStick = (touch) => {
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = touch.clientX - cx;
      let dy = touch.clientY - cy;
      const maxR = 32;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stickVec.x = dx / maxR;
      this.stickVec.y = dy / maxR;
    };
    stick.addEventListener('touchstart', (e) => { e.preventDefault(); if (e.touches[0]) updateStick(e.touches[0]); }, { passive: false });
    stick.addEventListener('touchmove', (e) => { e.preventDefault(); if (e.touches[0]) updateStick(e.touches[0]); }, { passive: false });
    const resetStick = () => {
      knob.style.transform = 'translate(0px, 0px)';
      this.stickVec.x = 0;
      this.stickVec.y = 0;
    };
    stick.addEventListener('touchend', resetStick);
    stick.addEventListener('touchcancel', resetStick);

    document.getElementById('touch-sprint').addEventListener('click', (e) => {
      this.touchSprintToggle = !this.touchSprintToggle;
      e.currentTarget.classList.toggle('ring-2', this.touchSprintToggle);
    });
    document.getElementById('touch-sneak').addEventListener('click', (e) => {
      this.touchSneakToggle = !this.touchSneakToggle;
      e.currentTarget.classList.toggle('ring-2', this.touchSneakToggle);
    });
    document.getElementById('touch-jump').addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.player.onGround) {
        this.player.vel.y = 8.7;
        this.player.onGround = false;
        this.audio.jump();
      }
    }, { passive: false });
    document.getElementById('touch-inv').addEventListener('click', () => this.toggleInventory());
    document.getElementById('touch-place').addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.useOrPlaceActiveItem();
    }, { passive: false });
    const mineBtn = document.getElementById('touch-mine');
    mineBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.mouseDownLeft = true;
      this.player.swingTime = 0.16;
    }, { passive: false });
    mineBtn.addEventListener('touchend', () => { this.mouseDownLeft = false; });

    // Settings & Modals
    document.getElementById('set-gfx').addEventListener('change', (e) => {
      this.settings.gfx = e.target.value;
      this.applyGraphicsSettings();
    });
    document.getElementById('set-render-dist').addEventListener('input', (e) => {
      this.settings.renderDist = parseInt(e.target.value, 10);
      document.getElementById('val-render-dist').textContent = String(this.settings.renderDist);
      this.ensureChunksAround(this.player.pos.x, this.player.pos.z);
    });
    document.getElementById('set-sens').addEventListener('input', (e) => {
      this.settings.sensitivity = parseFloat(e.target.value);
      document.getElementById('val-sens').textContent = `${this.settings.sensitivity.toFixed(1)}x`;
    });
    document.getElementById('btn-fullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    document.getElementById('btn-start-game').addEventListener('click', () => {
      this.applyGraphicsSettings();
      this.restartGame();
    });
    document.getElementById('btn-restart').addEventListener('click', () => this.restartGame());
    document.getElementById('btn-open-inv').addEventListener('click', () => this.toggleInventory());
    document.getElementById('btn-close-inv').addEventListener('click', () => this.toggleInventory(false));
    document.getElementById('btn-open-craft').addEventListener('click', () => this.toggleCraftModal());
    document.getElementById('btn-close-craft').addEventListener('click', () => this.toggleCraftModal(false));

    document.getElementById('inv-armor-btn').addEventListener('click', () => {
      if (this.getItemCount('armor_set') > 0) {
        this.consumeItemFromInventory('armor_set', 1);
        this.armor = Math.min(20, this.armor + 10);
        this.audio.craftItem();
        this.renderInventoryModal();
        this.updateHUD();
      }
    });
    document.getElementById('inv-offhand-btn').addEventListener('click', () => this.swapOffhand());
    document.getElementById('btn-inv-split').addEventListener('click', () => this.splitSelectedStack());
    document.getElementById('btn-inv-drop').addEventListener('click', () => this.dropSelectedItem());

    document.querySelectorAll('[data-quick-craft]').forEach((btn) => {
      btn.addEventListener('click', () => this.craftRecipe(btn.getAttribute('data-quick-craft')));
    });

    document.getElementById('btn-menu').addEventListener('click', () => {
      this.state = 'paused';
      this.toggleInventory(false);
      this.toggleCraftModal(false);
      document.getElementById('reticle-layer').classList.add('hidden');
      document.getElementById('touch-controls').classList.add('hidden');
      document.getElementById('start-modal').classList.remove('hidden');
    });

    document.getElementById('btn-end-menu').addEventListener('click', () => {
      document.getElementById('gameover-modal').classList.add('hidden');
      document.getElementById('gameover-modal').classList.remove('flex');
      document.getElementById('start-modal').classList.remove('hidden');
      this.state = 'menu';
    });

    document.getElementById('btn-sound').addEventListener('click', (e) => {
      this.audio.unlock();
      this.audio.enabled = !this.audio.enabled;
      e.currentTarget.textContent = this.audio.enabled ? '🔊' : '🔇';
    });
  }

  loop(now) {
    requestAnimationFrame(this.loop);

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this.fpsFrames++;
    this.fpsClock += rawDt;
    if (this.fpsClock >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsClock);
      this.fpsFrames = 0;
      this.fpsClock = 0;
    }

    if (this.state === 'menu') {
      const ang = now * 0.00025;
      this.camera.position.set(Math.cos(ang) * 18, 11, Math.sin(ang) * 18);
      this.camera.lookAt(0, 2, 0);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state === 'playing' && !this.invOpen && !this.craftOpen) {
      this.hurtCooldown = Math.max(0, this.hurtCooldown - dt);
      this.updatePlayerMovement(dt);
      this.updateTargetingAndHarvest(dt);
      this.updateDayNightAndSurvival(dt);
      this.updateParticles(dt);
      this.updateHUD();
    } else {
      this.updateParticles(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    if (typeof THREE === 'undefined') {
      document.body.innerHTML =
        '<div class="min-h-screen flex items-center justify-center p-6 text-center bg-slate-950 text-white"><div><h2 class="text-2xl font-bold text-amber-300 mb-2">Three.js yuklanmadi</h2><p class="text-slate-300 text-sm">Internet ulanishini tekshiring va sahifani yangilang.</p></div></div>';
      return;
    }
    window.alicraftEngine = new AlicraftEngine();
  } catch (err) {
    console.error('ALICRAFT init error:', err);
  }
});
