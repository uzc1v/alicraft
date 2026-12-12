/* ============================================================================
 * ALICRAFT — engine.js
 * Depends on data.js (window.AC). Contains the core simulation:
 *   - AC.World   : chunked voxel world, procedural biomes/caves/ores/trees,
 *                  atlas meshing (opaque/cutout/translucent), streaming
 *                  load/unload, fast DDA voxel raycast.
 *   - AC.Player  : Minecraft-style movement (sprint / sneak / edge-sneak /
 *                  jump / gravity / fall damage), AABB voxel collision,
 *                  head-bobbing, held-item swing animation.
 *   - AC.MobSystem: passive animals + night hostiles with simple AI.
 * Three.js r128. No ES modules — attaches to window.AC.
 * ========================================================================== */
(function () {
  const AC = window.AC;

  /* =========================================================================
   * AC.WORLD
   * ====================================================================== */
  const CHUNK = 16;          // chunk size in X and Z
  const WORLD_H = 48;        // world height in blocks

  // Face table: dir (neighbour offset), 4 corner offsets (CCW from outside),
  // uvCorner (tile-local 0..1 with v=1 at top), face name for tile lookup.
  const FACES = [
    { dir: [ 1, 0, 0], name: 'side',   corners: [[ 0.5, -0.5, -0.5], [ 0.5, -0.5,  0.5], [ 0.5,  0.5,  0.5], [ 0.5,  0.5, -0.5]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    { dir: [-1, 0, 0], name: 'side',   corners: [[-0.5, -0.5,  0.5], [-0.5, -0.5, -0.5], [-0.5,  0.5, -0.5], [-0.5,  0.5,  0.5]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    { dir: [ 0, 1, 0], name: 'top',    corners: [[-0.5,  0.5,  0.5], [ 0.5,  0.5,  0.5], [ 0.5,  0.5, -0.5], [-0.5,  0.5, -0.5]], uv: [[0, 1], [1, 1], [1, 0], [0, 0]] },
    { dir: [ 0,-1, 0], name: 'bottom', corners: [[-0.5, -0.5, -0.5], [ 0.5, -0.5, -0.5], [ 0.5, -0.5,  0.5], [-0.5, -0.5,  0.5]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    { dir: [ 0, 0, 1], name: 'side',   corners: [[ 0.5, -0.5,  0.5], [-0.5, -0.5,  0.5], [-0.5,  0.5,  0.5], [ 0.5,  0.5,  0.5]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    { dir: [ 0, 0,-1], name: 'side',   corners: [[-0.5, -0.5, -0.5], [ 0.5, -0.5, -0.5], [ 0.5,  0.5, -0.5], [-0.5,  0.5, -0.5]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] }
  ];

  AC.CHUNK = CHUNK;
  AC.WORLD_H = WORLD_H;

  AC.World = class World {
    constructor(opts) {
      this.THREE = opts.THREE;
      this.scene = opts.scene;
      this.atlasTex = opts.atlasTex;
      this.atlasUV = opts.atlasUV;          // tileName -> [u0,v0,u1,v1]
      this.seed = opts.seed || 1337;
      this.seaLevel = opts.seaLevel != null ? opts.seaLevel : 10;
      this.renderDistance = opts.renderDistance || 6; // chunks radius
      this.fogDensity = opts.fogDensity != null ? opts.fogDensity : 0.014;

      this.blocks = new Map();              // "x,y,z" -> blockId
      this.chunks = new Map();              // "cx,cz" -> chunk object
      this.torchMeshes = new Map();         // "x,y,z" -> {mesh, light}
      this.genQueue = [];                   // pending chunk coords [{cx,cz,d}]
      this.genSet = new Set();              // chunk keys ever queued (avoid dupes)
      this.maxGenPerFrame = 2;

      this._setupMaterials();
      this._boxGeo = new this.THREE.BoxGeometry(1, 1, 1);
    }

    _setupMaterials() {
      const T = this.THREE;
      const map = this.atlasTex;
      // DoubleSide used for robustness against winding errors (the world always
      // renders; cost is negligible because only exposed faces are generated).
      this.matOpaque = new T.MeshLambertMaterial({ map, side: T.DoubleSide });
      this.matCutout = new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.5, transparent: false });
      this.matTrans  = new T.MeshLambertMaterial({ map, side: T.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false });
    }

    key(x, y, z) { return x + ',' + y + ',' + z; }
    chunkKey(cx, cz) { return cx + ',' + cz; }

    getBlock(x, y, z) {
      if (y < 0 || y >= WORLD_H) return null;
      return this.blocks.get(this.key(x, y, z)) || null;
    }

    // Solid for player/mob collision: a block exists and is not water/torch.
    isSolidAt(x, y, z) {
      const id = this.getBlock(x, y, z);
      if (!id) return false;
      if (id === 'water' || id === 'torch') return false;
      return true;
    }

    blockBucket(id) {
      const def = AC.BLOCKS[id];
      return def ? def.bucket : 'opaque';
    }

    // Does the face of `curId` toward neighbour `neiId` need to be drawn?
    _emitFace(curId, neiId) {
      if (!neiId) return true;
      if (curId === 'water') return neiId !== 'water';
      const nb = this.blockBucket(neiId);
      if (nb === 'opaque') return false;
      if (nb === 'translucent') return true;
      // cutout neighbour
      if (this.blockBucket(curId) === 'cutout' && neiId === curId) return false;
      return true;
    }

    /* ---------------------------------------------------------------------
     * Block editing (used by player placement / mining)
     * ------------------------------------------------------------------- */
    setBlock(x, y, z, id, rebuild = true) {
      if (y < 0 || y >= WORLD_H) return false;
      const k = this.key(x, y, z);
      const old = this.blocks.get(k);
      if (old === id) return false;
      this.blocks.set(k, id);

      // Torch: also manage its own emissive mesh + point light.
      if (id === 'torch') this._addTorchMesh(x, y, z);
      else if (old === 'torch') this._removeTorchMesh(x, y, z);

      if (rebuild) {
        const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
        this._markDirty(cx, cz);
        // Border blocks affect the neighbour chunk mesh too.
        const lx = x - cx * CHUNK, lz = z - cz * CHUNK;
        if (lx === 0) this._markDirty(cx - 1, cz);
        if (lx === CHUNK - 1) this._markDirty(cx + 1, cz);
        if (lz === 0) this._markDirty(cx, cz - 1);
        if (lz === CHUNK - 1) this._markDirty(cx, cz + 1);
      }
      return true;
    }

    removeBlock(x, y, z, rebuild = true) {
      const k = this.key(x, y, z);
      const old = this.blocks.get(k);
      if (!old) return null;
      this.blocks.delete(k);
      if (old === 'torch') this._removeTorchMesh(x, y, z);
      if (rebuild) {
        const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
        this._markDirty(cx, cz);
        const lx = x - cx * CHUNK, lz = z - cz * CHUNK;
        if (lx === 0) this._markDirty(cx - 1, cz);
        if (lx === CHUNK - 1) this._markDirty(cx + 1, cz);
        if (lz === 0) this._markDirty(cx, cz - 1);
        if (lz === CHUNK - 1) this._markDirty(cx, cz + 1);
      }
      return old;
    }

    _addTorchMesh(x, y, z) {
      const T = this.THREE;
      const k = this.key(x, y, z);
      if (this.torchMeshes.has(k)) return;
      const grp = new T.Group();
      const stick = new T.Mesh(
        new T.CylinderGeometry(0.06, 0.06, 0.42, 6),
        new T.MeshLambertMaterial({ color: 0x6b4a26 })
      );
      stick.position.set(0, -0.2, 0);
      const flame = new T.Mesh(
        new T.BoxGeometry(0.16, 0.16, 0.16),
        new T.MeshLambertMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 1.0 })
      );
      flame.position.set(0, 0.08, 0);
      grp.add(stick); grp.add(flame);
      grp.position.set(x, y - 0.1, z);
      this.scene.add(grp);
      const light = new T.PointLight(0xffb347, 0.9, 9);
      light.position.set(x, y + 0.3, z);
      this.scene.add(light);
      this.torchMeshes.set(k, { mesh: grp, light });
    }

    _removeTorchMesh(x, y, z) {
      const k = this.key(x, y, z);
      const t = this.torchMeshes.get(k);
      if (!t) return;
      this.scene.remove(t.mesh); this.scene.remove(t.light);
      this.torchMeshes.delete(k);
    }

    _markDirty(cx, cz) {
      const c = this.chunks.get(this.chunkKey(cx, cz));
      if (c) c.dirty = true;
    }

    /* ---------------------------------------------------------------------
     * Procedural generation
     * ------------------------------------------------------------------- */
    _biome(x, z) {
      const s = this.seed;
      const temp = AC.fbm2(x * 0.0085, z * 0.0085, s + 11, 3);
      const moist = AC.fbm2(x * 0.009, z * 0.009, s + 23, 3);
      let b = 'plains';
      if (temp < 0.36) b = 'snow';
      else if (moist < 0.32) b = 'desert';
      else if (moist > 0.62) b = 'forest';
      return { biome: b, temp, moist };
    }

    _heightAt(x, z) {
      const s = this.seed;
      const base = this.seaLevel + 2;
      let h = base + (AC.fbm2(x * 0.018, z * 0.018, s, 4) - 0.5) * 14;
      // Mountains: large-scale ridge.
      const m = AC.fbm2(x * 0.0045, z * 0.0045, s + 7, 3);
      if (m > 0.58) h += (m - 0.58) * 70;
      // Rolling hills detail.
      h += (AC.fbm2(x * 0.06, z * 0.06, s + 31, 2) - 0.5) * 3;
      return Math.max(2, Math.min(WORLD_H - 8, Math.round(h)));
    }

    _oreAt(x, y, z) {
      // Deterministic ore roll by coordinate hash.
      const h = AC.noise3(x * 0.9, y * 0.9, z * 0.9, this.seed + 9001);
      const r = (AC.noise2(x * 1.7 + y, z * 1.3 - y, this.seed + 5) + 1) * 0.5;
      if (y <= 5 && r < 0.008) return 'diamond_ore';
      if (y <= 12 && r < 0.012) return 'gold_ore';
      if (y <= 22 && r < 0.03) return 'iron_ore';
      if (r < 0.05) return 'coal_ore';
      return null;
    }

    generateChunk(cx, cz) {
      const s = this.seed;
      const sea = this.seaLevel;
      const x0 = cx * CHUNK, z0 = cz * CHUNK;

      for (let lx = 0; lx < CHUNK; lx++) {
        for (let lz = 0; lz < CHUNK; lz++) {
          const x = x0 + lx, z = z0 + lz;
          const h = this._heightAt(x, z);
          const { biome } = this._biome(x, z);
          const underWater = h < sea;

          for (let y = 0; y <= Math.max(h, sea); y++) {
            if (y > h && y <= sea) { this.blocks.set(this.key(x, y, z), 'water'); continue; }
            if (y > h) continue;

            // Bedrock floor.
            if (y === 0) { this.blocks.set(this.key(x, y, z), 'bedrock'); continue; }

            // Cave carving (skip the surface block and the very bottom).
            if (y >= 2 && y < h - 1) {
              const cave = AC.noise3(x * 0.10, y * 0.13, z * 0.10, s + 71);
              if (cave > 0.80) continue; // air
            }

            if (y === h) {
              // Surface block.
              if (underWater) this.blocks.set(this.key(x, y, z), 'sand');
              else if (biome === 'desert') this.blocks.set(this.key(x, y, z), 'sand');
              else if (biome === 'snow' && h > sea + 12) this.blocks.set(this.key(x, y, z), 'snow');
              else this.blocks.set(this.key(x, y, z), 'grass');
            } else if (y >= h - 3) {
              // Sub-surface.
              if (biome === 'desert') this.blocks.set(this.key(x, y, z), 'sandstone');
              else this.blocks.set(this.key(x, y, z), 'dirt');
            } else {
              // Deep stone + ores.
              const ore = this._oreAt(x, y, z);
              this.blocks.set(this.key(x, y, z), ore || 'stone');
            }
          }

          // Trees on grass surface (deterministic).
          if (!underWater && (biome === 'forest' || biome === 'plains')) {
            const treeRoll = AC.noise2(x * 3.7 + 0.5, z * 2.3 + 0.5, s + 41);
            const prob = biome === 'forest' ? 0.085 : 0.022;
            if (treeRoll < prob) {
              const topId = this.getBlock(x, h, z);
              if (topId === 'grass') this._plantTree(x, h + 1, z, biome);
            }
          }
        }
      }
    }

    _plantTree(x, baseY, z, biome) {
      const birch = biome === 'forest' && AC.noise2(x * 5.1, z * 5.1, this.seed + 61) < 0.35;
      const logId = birch ? 'log_birch' : 'log';
      const leafId = birch ? 'leaves_birch' : 'leaves';
      const trunk = 4 + Math.floor(AC.noise2(x * 1.7, z * 1.7, this.seed + 13) * 3);
      for (let i = 0; i < trunk; i++) this.blocks.set(this.key(x, baseY + i, z), logId);
      const topY = baseY + trunk;
      for (let dy = -1; dy <= 1; dy++) {
        const rad = dy === 1 ? 1 : 2;
        for (let dx = -rad; dx <= rad; dx++) {
          for (let dz = -rad; dz <= rad; dz++) {
            if (dx === 0 && dz === 0 && dy < 1) continue;
            if (Math.abs(dx) === rad && Math.abs(dz) === rad && rad === 2) continue;
            const lx = x + dx, ly = topY + dy, lz = z + dz;
            if (!this.getBlock(lx, ly, lz)) this.blocks.set(this.key(lx, ly, lz), leafId);
          }
        }
      }
      // Crown cap.
      this.blocks.set(this.key(x, topY + 1, z), leafId);
    }

    /* ---------------------------------------------------------------------
     * Chunk meshing
     * ------------------------------------------------------------------- */
    buildChunkMesh(chunk) {
      const T = this.THREE;
      const cx = chunk.cx, cz = chunk.cz;
      const x0 = cx * CHUNK, z0 = cz * CHUNK;

      const buckets = {
        opaque: { pos: [], norm: [], uv: [], idx: [] },
        cutout: { pos: [], norm: [], uv: [], idx: [] },
        translucent: { pos: [], norm: [], uv: [], idx: [] }
      };

      for (let lx = 0; lx < CHUNK; lx++) {
        for (let lz = 0; lz < CHUNK; lz++) {
          const x = x0 + lx, z = z0 + lz;
          for (let y = 0; y < WORLD_H; y++) {
            const id = this.blocks.get(this.key(x, y, z));
            if (!id || id === 'torch') continue;
            const def = AC.BLOCKS[id];
            if (!def) continue;
            const bucket = buckets[def.bucket] || buckets.opaque;

            for (let f = 0; f < FACES.length; f++) {
              const face = FACES[f];
              const neiId = this.getBlock(x + face.dir[0], y + face.dir[1], z + face.dir[2]);
              if (!this._emitFace(id, neiId)) continue;

              const tileName = AC.faceTile(def, face.name);
              const uvRect = this.atlasUV[tileName] || this.atlasUV['stone'];
              const u0 = uvRect[0], v0 = uvRect[1], u1 = uvRect[2], v1 = uvRect[3];
              const base = bucket.pos.length / 3;

              for (let c = 0; c < 4; c++) {
                const corner = face.corners[c];
                bucket.pos.push(x + corner[0], y + corner[1], z + corner[2]);
                bucket.norm.push(face.dir[0], face.dir[1], face.dir[2]);
                const uv = face.uv[c];
                bucket.uv.push(u0 + uv[0] * (u1 - u0), v0 + uv[1] * (v1 - v0));
              }
              bucket.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
            }
          }
        }
      }

      // Dispose previous meshes of this chunk.
      this._disposeChunkMeshes(chunk);

      chunk.meshes = [];
      for (const bk of ['opaque', 'cutout', 'translucent']) {
        const b = buckets[bk];
        if (b.idx.length === 0) continue;
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3));
        geo.setAttribute('normal', new T.Float32BufferAttribute(b.norm, 3));
        geo.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2));
        geo.setIndex(new T.Uint32BufferAttribute(b.idx, 1));
        const mat = bk === 'opaque' ? this.matOpaque : bk === 'cutout' ? this.matCutout : this.matTrans;
        const mesh = new T.Mesh(geo, mat);
        mesh.frustumCulled = true;
        this.scene.add(mesh);
        chunk.meshes.push(mesh);
      }
      chunk.dirty = false;
    }

    _disposeChunkMeshes(chunk) {
      if (!chunk.meshes) return;
      for (const m of chunk.meshes) {
        this.scene.remove(m);
        if (m.geometry) m.geometry.dispose();
      }
      chunk.meshes = [];
    }

    /* ---------------------------------------------------------------------
     * Streaming: queue chunks around the player, unload distant ones.
     * ------------------------------------------------------------------- */
    update(px, pz, dt) {
      const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
      const R = this.renderDistance;

      // Queue desired chunks (sorted by distance).
      const desired = new Set();
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          const cx = pcx + dx, cz = pcz + dz;
          const ck = this.chunkKey(cx, cz);
          desired.add(ck);
          if (!this.chunks.has(ck) && !this.genSet.has(ck)) {
            this.genQueue.push({ cx, cz, d: dx * dx + dz * dz });
            this.genSet.add(ck);
          }
        }
      }
      this.genQueue.sort((a, b) => a.d - b.d);

      // Generate a few chunks per frame.
      let n = 0;
      while (this.genQueue.length && n < this.maxGenPerFrame) {
        const job = this.genQueue.shift();
        const ck = this.chunkKey(job.cx, job.cz);
        if (this.chunks.has(ck)) continue;
        const chunk = { cx: job.cx, cz: job.cz, meshes: [], dirty: false, built: false };
        this.chunks.set(ck, chunk);
        this.generateChunk(job.cx, job.cz);
        this.buildChunkMesh(chunk);
        chunk.built = true;
        n++;
      }

      // Unload chunks beyond R + margin.
      const margin = 2;
      const unload = [];
      for (const [ck, chunk] of this.chunks) {
        const dx = chunk.cx - pcx, dz = chunk.cz - pcz;
        if (Math.max(Math.abs(dx), Math.abs(dz)) > R + margin) unload.push(ck);
      }
      for (const ck of unload) {
        const chunk = this.chunks.get(ck);
        this._disposeChunkMeshes(chunk);
        // Remove blocks belonging to this chunk.
        const x0 = chunk.cx * CHUNK, z0 = chunk.cz * CHUNK;
        for (let lx = 0; lx < CHUNK; lx++) {
          for (let lz = 0; lz < CHUNK; lz++) {
            const x = x0 + lx, z = z0 + lz;
            for (let y = 0; y < WORLD_H; y++) {
              const k = this.key(x, y, z);
              if (this.blocks.has(k)) {
                if (this.blocks.get(k) === 'torch') this._removeTorchMesh(x, y, z);
                this.blocks.delete(k);
              }
            }
          }
        }
        this.chunks.delete(ck);
        this.genSet.delete(ck);
      }
    }

    // True once the chunks immediately around the player are built.
    isReady(px, pz) {
      const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = this.chunks.get(this.chunkKey(pcx + dx, pcz + dz));
          if (!c || !c.built) return false;
        }
      }
      return true;
    }

    rebuildDirty() {
      for (const chunk of this.chunks.values()) {
        if (chunk.dirty) this.buildChunkMesh(chunk);
      }
    }

    /* ---------------------------------------------------------------------
     * DDA voxel raycast (Amanatides-Woo). Fast, independent of mesh count.
     * Returns { x,y,z, nx,ny,nz } for the first solid (non-water) block, or null.
     * ------------------------------------------------------------------- */
    raycast(origin, dir, maxDist) {
      let x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);
      const stepX = Math.sign(dir.x), stepY = Math.sign(dir.y), stepZ = Math.sign(dir.z);
      const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
      const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
      const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;
      // Distance to first boundary.
      let tMaxX = stepX > 0 ? (x + 1 - origin.x) * tDeltaX : (origin.x - x) * tDeltaX;
      if (dir.x === 0) tMaxX = Infinity;
      let tMaxY = stepY > 0 ? (y + 1 - origin.y) * tDeltaY : (origin.y - y) * tDeltaY;
      if (dir.y === 0) tMaxY = Infinity;
      let tMaxZ = stepZ > 0 ? (z + 1 - origin.z) * tDeltaZ : (origin.z - z) * tDeltaZ;
      if (dir.z === 0) tMaxZ = Infinity;

      let nx = 0, ny = 0, nz = 0;
      let t = 0;
      for (let i = 0; i < 80; i++) {
        const id = this.getBlock(x, y, z);
        if (id && id !== 'water') {
          return { x, y, z, nx, ny, nz };
        }
        if (tMaxX < tMaxY && tMaxX < tMaxZ) {
          if (tMaxX > maxDist) break;
          x += stepX; t = tMaxX; tMaxX += tDeltaX; nx = -stepX; ny = 0; nz = 0;
        } else if (tMaxY < tMaxZ) {
          if (tMaxY > maxDist) break;
          y += stepY; t = tMaxY; tMaxY += tDeltaY; nx = 0; ny = -stepY; nz = 0;
        } else {
          if (tMaxZ > maxDist) break;
          z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; nx = 0; ny = 0; nz = -stepZ;
        }
        if (t > maxDist) break;
      }
      return null;
    }

    // Height of the topmost solid (non-water) block at column (x,z) within range.
    columnTop(x, z) {
      for (let y = WORLD_H - 1; y >= 0; y--) {
        const id = this.getBlock(x, y, z);
        if (id && id !== 'water') return y;
      }
      return 0;
    }

    clear() {
      for (const chunk of this.chunks.values()) this._disposeChunkMeshes(chunk);
      this.chunks.clear();
      this.genSet.clear();
      this.genQueue = [];
      for (const t of this.torchMeshes.values()) { this.scene.remove(t.mesh); this.scene.remove(t.light); }
      this.torchMeshes.clear();
      this.blocks.clear();
    }
  };

  /* =========================================================================
   * AC.PLAYER
   * ====================================================================== */
  AC.Player = class Player {
    constructor(opts) {
      this.THREE = opts.THREE;
      this.camera = opts.camera;
      this.world = opts.world;
      this.audio = opts.audio;

      this.pos = new opts.THREE.Vector3(0.5, 24, 0.5);
      this.vel = new opts.THREE.Vector3(0, 0, 0);
      this.yaw = 0;
      this.pitch = 0;
      this.radius = 0.3;
      this.standHeight = 1.8;
      this.sneakHeight = 1.5;
      this.height = this.standHeight;
      this.onGround = false;
      this.sneaking = false;
      this.sprinting = false;
      this.inWater = false;
      this.swingTime = 0;          // held-item swing
      this.bobPhase = 0;
      this.eyeCur = 1.62;          // smoothed eye height
      this.fallStartY = null;      // y where current fall began
      this.hurtCooldown = 0;

      // First-person held item group attached to the camera.
      this.heldGroup = new opts.THREE.Group();
      this.heldGroup.position.set(0.34, -0.34, -0.62);
      this.heldMesh = new opts.THREE.Mesh(
        new opts.THREE.BoxGeometry(0.16, 0.16, 0.16),
        new opts.THREE.MeshLambertMaterial({ color: 0xfdba74 })
      );
      this.heldGroup.add(this.heldMesh);
      this.camera.add(this.heldGroup);

      // Crosshair hit highlight box.
      const T = opts.THREE;
      const edges = new T.EdgesGeometry(new T.BoxGeometry(1.005, 1.005, 1.005));
      this.highlightBox = new T.LineSegments(edges, new T.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85 }));
      this.highlightBox.visible = false;
      this.scene = opts.scene;
      this.scene.add(this.highlightBox);
      // Add the camera to the scene graph so its child (the held-item group)
      // is rendered. Without this the first-person tool/hand is invisible.
      this.scene.add(this.camera);

      this.fallCallback = opts.fallCallback || (() => {});
    }

    reset(x, y, z) {
      this.pos.set(x, y, z);
      this.vel.set(0, 0, 0);
      this.yaw = 0; this.pitch = 0;
      this.onGround = false; this.sneaking = false; this.sprinting = false;
      this.swingTime = 0; this.bobPhase = 0; this.eyeCur = 1.62;
      this.fallStartY = null;
    }

    // Movement input expects: { fwd, right, jump, sprint, sneak } from keys + stick.
    update(dt, input) {
      const T = this.THREE;
      const p = this.pos;
      this.sneaking = !!input.sneak;
      const wantSprint = !!input.sprint && input.fwd > 0 && !this.sneaking;
      this.sprinting = wantSprint;

      // Speeds (m/s) — Minecraft-ish, tuned for fun.
      let speed = 4.6;
      if (this.sprinting) speed = 6.8;
      if (this.sneaking) speed = 1.7;
      if (this.inWater) speed *= 0.6;

      // Target collision height (sneak lowers body).
      const targetH = this.sneaking ? this.sneakHeight : this.standHeight;
      this.height = targetH;

      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      let mx = fx * input.fwd + rx * input.right;
      let mz = fz * input.fwd + rz * input.right;
      const len = Math.hypot(mx, mz);
      if (len > 0.001) { mx = mx / len * speed; mz = mz / len * speed; }

      const prevX = p.x, prevZ = p.z;

      // Horizontal velocity (simple, arcadey like the original).
      p.x += mx * dt;
      if (this._collides(p.x, p.y, p.z)) {
        // Sneak edge protection: only block if there is ground under us.
        p.x = prevX;
      }
      p.z += mz * dt;
      if (this._collides(p.x, p.y, p.z)) {
        p.z = prevZ;
      }

      // Edge-sneak: prevent walking off the block we stand on while sneaking.
      if (this.sneaking && this.onGround && (p.x !== prevX || p.z !== prevZ)) {
        if (!this._groundBeneath(p.x, p.z)) {
          p.x = prevX; p.z = prevZ;
        }
      }

      // Gravity / jump / water buoyancy.
      const g = this.inWater ? 6 : 26;
      this.vel.y -= g * dt;
      if (this.inWater) this.vel.y = Math.max(this.vel.y, -3);
      if (input.jump) {
        if (this.inWater) this.vel.y = 4.0;
        else if (this.onGround) { this.vel.y = 8.4; this.onGround = false; this.audio.jump(); }
      }

      // Track fall start.
      if (this.onGround) this.fallStartY = p.y;
      const wasGround = this.onGround;
      const prevY = p.y;
      p.y += this.vel.y * dt;
      this.onGround = false;
      this.inWater = this._isInWater(p.x, p.y, p.z);
      if (this._collides(p.x, p.y, p.z)) {
        p.y = prevY;
        if (this.vel.y < 0) {
          this.onGround = true;
          // Fall damage based on distance fallen.
          if (this.fallStartY != null) {
            const fallDist = this.fallStartY - p.y;
            if (fallDist > 3.2 && !this.inWater) {
              const dmg = Math.floor((fallDist - 3.2) * 1.0);
              if (dmg > 0) { this.audio.fall(); this.fallCallback(dmg, "Balandlikdan yiqildi!"); }
            }
          }
          this.fallStartY = p.y;
        }
        this.vel.y = 0;
      } else if (this.vel.y < 0) {
        // Falling: update fallStartY to the highest point of this fall.
        if (this.fallStartY == null || p.y > this.fallStartY) this.fallStartY = wasGround ? prevY : this.fallStartY;
      }

      // Void guard.
      if (p.y < -8) { p.y = this.world.columnTop(Math.floor(p.x), Math.floor(p.z)) + 1.5; this.vel.y = 0; }

      // Smoothed eye height (crouch dip).
      const eyeTarget = this.sneaking ? 1.42 : 1.62;
      this.eyeCur += (eyeTarget - this.eyeCur) * Math.min(1, 12 * dt);

      // Head bobbing.
      const moving = (Math.abs(mx) + Math.abs(mz)) > 0.1 && this.onGround;
      let bobY = 0, bobX = 0;
      if (moving) {
        const spd = this.sprinting ? 13 : 9;
        this.bobPhase += dt * spd;
        const amp = this.sprinting ? 0.10 : 0.055;
        bobY = Math.sin(this.bobPhase * 2) * amp;
        bobX = Math.cos(this.bobPhase) * amp * 0.6;
      } else {
        this.bobPhase = 0;
      }

      // Sync camera.
      this.camera.position.set(p.x, p.y + this.eyeCur + bobY, p.z);
      this.camera.rotation.y = this.yaw + bobX * 0.02;
      this.camera.rotation.x = this.pitch + (this.sneaking ? -0.04 : 0);
      this.camera.rotation.z = bobX * 0.04;

      // Held-item swing.
      if (this.swingTime > 0) {
        this.swingTime = Math.max(0, this.swingTime - dt);
        const s = Math.sin((this.swingTime / 0.22) * Math.PI);
        this.heldGroup.position.set(0.34 - s * 0.18, -0.34 + s * 0.10, -0.62 - s * 0.22);
        this.heldGroup.rotation.x = -s * 1.5;
        this.heldGroup.rotation.z = s * 0.4;
      } else {
        // Idle: subtle float, lower when sneaking.
        const idle = Math.sin(performance.now() * 0.002) * 0.012;
        this.heldGroup.position.set(0.34, -0.34 + (this.sneaking ? -0.06 : 0) + idle, -0.62);
        this.heldGroup.rotation.x = this.sneaking ? -0.25 : 0;
        this.heldGroup.rotation.z = 0;
      }

      this.hurtCooldown = Math.max(0, this.hurtCooldown - dt);
    }

    // AABB collision against the voxel grid.
    _collides(px, py, pz) {
      const r = this.radius;
      const minX = px - r, maxX = px + r;
      const minY = py, maxY = py + this.height;
      const minZ = pz - r, maxZ = pz + r;
      const x0 = Math.floor(minX + 0.5), x1 = Math.floor(maxX + 0.5);
      const y0 = Math.floor(minY + 0.5), y1 = Math.floor(maxY + 0.5);
      const z0 = Math.floor(minZ + 0.5), z1 = Math.floor(maxZ + 0.5);
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++)
          for (let z = z0; z <= z1; z++)
            if (this.world.isSolidAt(x, y, z)) {
              if (maxX > x - 0.5 && minX < x + 0.5 && maxY > y - 0.5 && minY < y + 0.5 && maxZ > z - 0.5 && minZ < z + 0.5)
                return true;
            }
      return false;
    }

    // Is there a solid block directly under the player's feet column?
    _groundBeneath(px, pz) {
      const r = this.radius * 0.8;
      const feetY = Math.floor(this.pos.y + 0.5);
      const checks = [[px, pz], [px - r, pz], [px + r, pz], [px, pz - r], [px, pz + r]];
      for (const [x, z] of checks) {
        const bx = Math.floor(x + 0.5), bz = Math.floor(z + 0.5);
        if (!this.world.isSolidAt(bx, feetY - 1, bz)) return false;
      }
      return true;
    }

    _isInWater(px, py, pz) {
      const bx = Math.floor(px + 0.5), by = Math.floor(py + 0.4), bz = Math.floor(pz + 0.5);
      return this.world.getBlock(bx, by, bz) === 'water';
    }

    triggerSwing() { this.swingTime = 0.22; }
  };

  /* =========================================================================
   * AC.MOBSYSTEM
   * ====================================================================== */
  AC.MobSystem = class MobSystem {
    constructor(opts) {
      this.THREE = opts.THREE;
      this.scene = opts.scene;
      this.world = opts.world;
      this.audio = opts.audio;
      this.mobs = [];
      this.spawnTimer = 0;
    }

    clear() {
      for (const m of this.mobs) this.scene.remove(m.mesh);
      this.mobs = [];
      this.spawnTimer = 0;
    }

    _mobMesh(type) {
      const T = this.THREE;
      const g = new T.Group();
      const box = (w, h, d, color, x, y, z) => {
        const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshLambertMaterial({ color }));
        m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
      };
      if (type === 'zombie') {
        box(0.6, 0.6, 0.35, 0x2a6d3a, 0, 1.05, 0);      // torso
        box(0.5, 0.5, 0.5, 0x397048, 0, 1.6, 0);        // head
        box(0.22, 0.55, 0.22, 0x2a6d3a, 0.42, 1.1, 0.25); // arm (reaching)
        box(0.22, 0.55, 0.22, 0x2a6d3a, -0.42, 1.1, 0.25);
        box(0.26, 0.5, 0.26, 0x22406b, 0.16, 0.3, 0);   // legs
        box(0.26, 0.5, 0.26, 0x22406b, -0.16, 0.3, 0);
      } else if (type === 'cow') {
        box(0.8, 0.6, 1.2, 0x4a3526, 0, 1.0, 0);
        box(0.55, 0.5, 0.5, 0x4a3526, 0, 1.15, 0.85);
        box(0.2, 0.5, 0.2, 0xffffff, 0.25, 0.35, 0.4);
        box(0.2, 0.5, 0.2, 0xffffff, -0.25, 0.35, 0.4);
        box(0.2, 0.5, 0.2, 0xffffff, 0.25, 0.35, -0.4);
        box(0.2, 0.5, 0.2, 0xffffff, -0.25, 0.35, -0.4);
      } else if (type === 'sheep') {
        box(0.8, 0.65, 1.2, 0xeeeeee, 0, 1.0, 0);
        box(0.45, 0.45, 0.45, 0x444444, 0, 1.15, 0.85);
        box(0.18, 0.45, 0.18, 0x444444, 0.22, 0.3, 0.4);
        box(0.18, 0.45, 0.18, 0x444444, -0.22, 0.3, 0.4);
        box(0.18, 0.45, 0.18, 0x444444, 0.22, 0.3, -0.4);
        box(0.18, 0.45, 0.18, 0x444444, -0.22, 0.3, -0.4);
      } else if (type === 'pig') {
        box(0.75, 0.6, 1.1, 0xe79aa5, 0, 0.95, 0);
        box(0.4, 0.4, 0.4, 0xe79aa5, 0, 1.05, 0.78);
        box(0.16, 0.4, 0.16, 0xd07b86, 0.2, 0.32, 0.4);
        box(0.16, 0.4, 0.16, 0xd07b86, -0.2, 0.32, 0.4);
        box(0.16, 0.4, 0.16, 0xd07b86, 0.2, 0.32, -0.4);
        box(0.16, 0.4, 0.16, 0xd07b86, -0.2, 0.32, -0.4);
      } else { // chicken
        box(0.4, 0.4, 0.5, 0xf5f5f5, 0, 0.7, 0);
        box(0.3, 0.3, 0.3, 0xf5f5f5, 0, 1.0, 0.1);
        box(0.12, 0.3, 0.12, 0xf5a30b, 0, 0.3, 0);
      }
      return g;
    }

    spawnPassive(x, z) {
      const types = ['cow', 'sheep', 'pig', 'chicken'];
      const type = types[Math.floor(Math.random() * types.length)];
      const top = this.world.columnTop(Math.floor(x), Math.floor(z));
      const mesh = this._mobMesh(type);
      mesh.position.set(x, top + 1.1, z);
      this.scene.add(mesh);
      this.mobs.push({ kind: 'passive', type, mesh, pos: mesh.position, vel: new this.THREE.Vector3(), hp: 20, hitCd: 0, wanderDir: new this.THREE.Vector3(), wanderT: Math.random() * 3, flee: 0 });
    }

    spawnHostile(x, z) {
      const top = this.world.columnTop(Math.floor(x), Math.floor(z));
      if (top < 1) return;
      const mesh = this._mobMesh('zombie');
      mesh.position.set(x, top + 1.1, z);
      this.scene.add(mesh);
      this.mobs.push({ kind: 'hostile', type: 'zombie', mesh, pos: mesh.position, vel: new this.THREE.Vector3(), hp: 40, hitCd: 0, wanderDir: new this.THREE.Vector3(), wanderT: Math.random() * 3, burnT: 0 });
    }

    // Spawning policy called by the game each frame.
    tick(dt, playerPos, isNight, hostileCap, passiveCap) {
      // Passive spawns during day, scattered.
      if (!isNight) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = 6;
          const passives = this.mobs.filter(m => m.kind === 'passive').length;
          if (passives < passiveCap) {
            const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 12;
            this.spawnPassive(Math.floor(playerPos.x + Math.cos(a) * d), Math.floor(playerPos.z + Math.sin(a) * d));
          }
        }
      }
      // Hostile spawns at night.
      if (isNight) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = 4;
          const hostiles = this.mobs.filter(m => m.kind === 'hostile').length;
          if (hostiles < hostileCap) {
            const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 10;
            this.spawnHostile(Math.floor(playerPos.x + Math.cos(a) * d), Math.floor(playerPos.z + Math.sin(a) * d));
          }
        }
      }
      this._updateMobs(dt, playerPos, isNight);
    }

    _groundY(x, z) {
      const top = this.world.columnTop(Math.floor(x), Math.floor(z));
      return top + 1.1;
    }

    _blocked(x, y, z) {
      return this.world.isSolidAt(Math.floor(x + 0.5), Math.floor(y + 0.3), Math.floor(z + 0.5));
    }

    _updateMobs(dt, playerPos, isNight) {
      const lookDir = new this.THREE.Vector3();
      this.audio; // (referenced to keep lint calm)
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        const m = this.mobs[i];
        m.hitCd = Math.max(0, m.hitCd - dt);
        m.wanderT -= dt;

        // AI direction selection.
        const toPlayer = new this.THREE.Vector3().subVectors(playerPos, m.pos);
        toPlayer.y = 0;
        const distP = toPlayer.length();

        if (m.kind === 'hostile') {
          if (distP < 18) { toPlayer.normalize(); m.vel.x = toPlayer.x * 2.6; m.vel.z = toPlayer.z * 2.6; }
          else { this._wander(m, dt, 1.1); }
          // Face the player.
          if (distP < 18) m.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
          // Burn in daylight.
          if (!isNight) {
            m.burnT += dt;
            if (m.burnT > 1) { m.burnT = 0; m.hp -= 2; this.audio.mobHurt(); }
          }
        } else {
          // Passive: wander, flee if recently hit.
          if (m.flee > 0) {
            m.flee -= dt;
            const away = new this.THREE.Vector3().subVectors(m.pos, playerPos); away.y = 0; away.normalize();
            m.vel.x = away.x * 4; m.vel.z = away.z * 4;
          } else {
            this._wander(m, dt, 1.4);
          }
          if (m.vel.lengthSq() > 0.01) m.mesh.rotation.y = Math.atan2(m.vel.x, m.vel.z);
        }

        // Gravity.
        m.vel.y -= 22 * dt;
        // Move + simple horizontal block collision (try stepping up 1 block).
        const nx = m.pos.x + m.vel.x * dt;
        if (!this._blocked(nx, m.pos.y, m.pos.z)) m.pos.x = nx;
        else if (!this._blocked(nx, m.pos.y + 1, m.pos.z)) { m.pos.x = nx; m.pos.y += 1; }
        else m.vel.x = 0;
        const nz = m.pos.z + m.vel.z * dt;
        if (!this._blocked(m.pos.x, m.pos.y, nz)) m.pos.z = nz;
        else if (!this._blocked(m.pos.x, m.pos.y + 1, nz)) { m.pos.z = nz; m.pos.y += 1; }
        else m.vel.z = 0;
        m.pos.y += m.vel.y * dt;
        const gy = this._groundY(m.pos.x, m.pos.z);
        if (m.pos.y < gy) { m.pos.y = gy; m.vel.y = 0; }

        // Attack player.
        if (m.kind === 'hostile' && distP < 1.3 && m.hitCd <= 0) {
          m.hitCd = 1.1;
          if (this._onMobAttack) this._onMobAttack(8, "Zombi hujum qildi!");
        }

        // Bobbing animation (legs/head wobble) — light.
        m.mesh.position.copy(m.pos);
        if (m.vel.lengthSq() > 0.5) m.mesh.children[4] && (m.mesh.children[4].rotation.x = Math.sin(performance.now() * 0.012) * 0.5);

        if (m.hp <= 0) {
          this.scene.remove(m.mesh);
          this.audio.mobDie();
          if (this._onMobDeath) this._onMobDeath(m);
          this.mobs.splice(i, 1);
        }
      }
    }

    _wander(m, dt, spd) {
      if (m.wanderT <= 0) {
        m.wanderT = 2 + Math.random() * 3;
        if (Math.random() < 0.4) { m.vel.set(0, m.vel.y, 0); }
        else { const a = Math.random() * Math.PI * 2; m.vel.set(Math.cos(a) * spd, m.vel.y, Math.sin(a) * spd); }
      }
    }

    // Ray-based player attack: damage the mob the player is looking at.
    playerAttack(cameraPos, lookDir, reach, dmg) {
      let best = null, bestDot = 0.86;
      for (const m of this.mobs) {
        const to = new this.THREE.Vector3().subVectors(m.pos, cameraPos);
        const dist = to.length();
        if (dist > reach) continue;
        const dot = to.normalize().dot(lookDir);
        if (dot > bestDot) { bestDot = dot; best = m; }
      }
      if (best) {
        best.hp -= dmg;
        best.hitCd = 0.4;
        if (best.kind === 'passive') best.flee = 4;
        this.audio.mobHurt();
        return true;
      }
      return false;
    }

    forEach(cb) { this.mobs.forEach(cb); }
  };
})();
