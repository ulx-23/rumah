import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

// Fast deterministic hash & value noise for procedural natural grains
function hash2(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed = 1337): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm(x: number, y: number, octaves = 4, seed = 1337): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq, seed + i * 97);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function heightToNormalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function grayBufferToCanvas(buf: Float32Array, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(buf[i] * 255)));
    const idx = i * 4;
    img.data[idx] = v;
    img.data[idx + 1] = v;
    img.data[idx + 2] = v;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

let HARDWARE_ANISOTROPY = 8;

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isSRGB: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = HARDWARE_ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

export class ProceduralTextureLibrary {
  public woodExterior!: PBRTextureSet;
  public woodFloor!: PBRTextureSet;
  public woodBeam!: PBRTextureSet;
  public woodFurniture!: PBRTextureSet;
  public stoneMasonry!: PBRTextureSet;
  public roofShingles!: PBRTextureSet;
  public ceramicTile!: PBRTextureSet;
  public fabricSofa!: PBRTextureSet;
  public fabricBed!: PBRTextureSet;
  public rugPattern!: PBRTextureSet;
  public forestGround!: PBRTextureSet;
  public footpathStone!: PBRTextureSet;
  public treeBark!: PBRTextureSet;
  public foliagePine!: PBRTextureSet;
  public plasterWarm!: PBRTextureSet;

  public tvCanvas!: HTMLCanvasElement;
  public tvTexture!: THREE.CanvasTexture;
  private tvCtx!: CanvasRenderingContext2D;
  private lastTvDrawTime = -1;
  private lastTvOnState = true;

  public setMaxAnisotropy(maxAniso: number): void {
    HARDWARE_ANISOTROPY = Math.min(16, Math.max(4, maxAniso));
  }

  public buildAll(onProgress?: (p: number) => void): void {
    this.woodExterior = this.createWoodPlanks({
      size: 512,
      planks: 6,
      baseRGB: [128, 82, 48],
      darkRGB: [72, 42, 22],
      grainFreq: 34,
      normalStrength: 2.6,
      baseRoughness: 0.62,
      repeat: [3, 2],
      seed: 101
    });
    onProgress?.(0.15);

    this.woodFloor = this.createWoodPlanks({
      size: 512,
      planks: 8,
      baseRGB: [152, 104, 64],
      darkRGB: [98, 62, 35],
      grainFreq: 42,
      normalStrength: 1.7,
      baseRoughness: 0.36,
      repeat: [4, 4],
      seed: 202
    });

    this.woodBeam = this.createWoodPlanks({
      size: 256,
      planks: 2,
      baseRGB: [74, 47, 30],
      darkRGB: [39, 23, 14],
      grainFreq: 28,
      normalStrength: 2.2,
      baseRoughness: 0.68,
      repeat: [2, 1],
      seed: 303
    });

    this.woodFurniture = this.createWoodPlanks({
      size: 256,
      planks: 4,
      baseRGB: [164, 117, 74],
      darkRGB: [112, 74, 43],
      grainFreq: 38,
      normalStrength: 1.2,
      baseRoughness: 0.34,
      repeat: [2, 2],
      seed: 404
    });
    onProgress?.(0.35);

    this.stoneMasonry = this.createStoneMasonry(512, [2.5, 2.5]);
    this.roofShingles = this.createRoofShingles(512, [6, 5]);
    this.ceramicTile = this.createCeramicTile(512, [4, 3]);
    onProgress?.(0.6);

    this.fabricSofa = this.createWovenFabric(256, [186, 174, 158], 0.86, [5, 5], 505);
    this.fabricBed = this.createWovenFabric(256, [216, 209, 196], 0.84, [4, 4], 606);
    this.rugPattern = this.createArtisanRug(512);
    this.plasterWarm = this.createWovenFabric(256, [229, 220, 205], 0.82, [3, 2], 650);
    onProgress?.(0.8);

    this.forestGround = this.createForestGround(512, [28, 28]);
    this.footpathStone = this.createFootpathStone(512, [2, 9]);
    this.treeBark = this.createTreeBark(256, [2, 4]);
    this.foliagePine = this.createFoliageNeedleTexture(512, [6, 6]);
    this.initTVTexture();
    onProgress?.(1.0);
  }

  public cloneRepeat(set: PBRTextureSet, rx: number, ry: number): PBRTextureSet {
    const cloneOne = (t: THREE.CanvasTexture, srgb: boolean) => {
      const c = new THREE.CanvasTexture(t.image as HTMLCanvasElement);
      c.wrapS = THREE.RepeatWrapping;
      c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(rx, ry);
      c.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      c.generateMipmaps = true;
      c.minFilter = THREE.LinearMipmapLinearFilter;
      c.magFilter = THREE.LinearFilter;
      c.anisotropy = HARDWARE_ANISOTROPY;
      c.needsUpdate = true;
      return c;
    };
    return {
      map: cloneOne(set.map, true),
      normalMap: cloneOne(set.normalMap, false),
      roughnessMap: cloneOne(set.roughnessMap, false)
    };
  }

  private createWoodPlanks(opts: {
    size: number;
    planks: number;
    baseRGB: [number, number, number];
    darkRGB: [number, number, number];
    grainFreq: number;
    normalStrength: number;
    baseRoughness: number;
    repeat: [number, number];
    seed: number;
  }): PBRTextureSet {
    const { size, planks, baseRGB, darkRGB, grainFreq, normalStrength, baseRoughness, repeat, seed } = opts;
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);

    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const plankH = size / planks;

    for (let y = 0; y < size; y++) {
      const plankIdx = Math.floor(y / plankH);
      const localY = (y % plankH) / plankH;
      const plankTone = 0.88 + 0.24 * hash2(plankIdx, 7, seed);
      const jointX = Math.floor(hash2(plankIdx, 19, seed) * size);

      // Knot position per plank
      const knotX = hash2(plankIdx, 31, seed) * size;
      const knotY = (plankIdx + 0.25 + 0.5 * hash2(plankIdx, 43, seed)) * plankH;

      for (let x = 0; x < size; x++) {
        const u = (x / size) * 4;
        const v = (y / size) * grainFreq;

        // Knot distortion
        const dxk = ((x - knotX + size * 1.5) % size) - size * 0.5;
        const dyk = (y - knotY) * 2.1;
        const distK = Math.hypot(dxk, dyk);
        const knotWarp = Math.exp(-distK * 0.045) * 5.2;

        const wave = fbm(u * 1.6, v * 0.14, 3, seed + plankIdx * 13) * 3.8;
        const ring = Math.sin((v + wave + knotWarp) * Math.PI);
        const fiber = smoothNoise(x * 0.18, y * 0.7, seed + 55) * 0.18;
        let grain = (ring * 0.5 + 0.5) * 0.72 + fiber;

        // Plank horizontal groove & staggered vertical joint
        const seamY = Math.min(localY, 1 - localY) * plankH;
        const distJointX = Math.min(Math.abs(x - jointX), size - Math.abs(x - jointX));
        let groove = 1.0;
        if (seamY < 2.2) groove = seamY / 2.2;
        if (distJointX < 1.5) groove = Math.min(groove, distJointX / 1.5);

        const knotDark = Math.exp(-distK * 0.07) * 0.42;
        const mixT = Math.max(0, Math.min(1, grain * (1 - knotDark)));

        const r = (darkRGB[0] + (baseRGB[0] - darkRGB[0]) * mixT) * plankTone * (0.38 + 0.62 * groove);
        const g = (darkRGB[1] + (baseRGB[1] - darkRGB[1]) * mixT) * plankTone * (0.38 + 0.62 * groove);
        const b = (darkRGB[2] + (baseRGB[2] - darkRGB[2]) * mixT) * plankTone * (0.38 + 0.62 * groove);

        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.max(0, Math.min(255, Math.round(r)));
        img.data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
        img.data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
        img.data[p + 3] = 255;

        height[idx] = groove * (0.72 + 0.28 * grain);
        rough[idx] = Math.max(0.15, Math.min(0.98, baseRoughness + (1 - grain) * 0.16 + (1 - groove) * 0.25));
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, normalStrength), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createStoneMasonry(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    // Cellular Voronoi river/mountain stones
    const cells = 7;
    const pts: Array<{ x: number; y: number; tone: number; warm: number }> = [];
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        pts.push({
          x: (cx + 0.18 + 0.64 * hash2(cx, cy, 701)) / cells,
          y: (cy + 0.18 + 0.64 * hash2(cx, cy, 733)) / cells,
          tone: 0.72 + 0.45 * hash2(cx, cy, 757),
          warm: hash2(cx, cy, 787)
        });
      }
    }

    for (let y = 0; y < size; y++) {
      const ny = y / size;
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const warpX = nx + (fbm(nx * 10, ny * 10, 3, 811) - 0.5) * 0.045;
        const warpY = ny + (fbm(nx * 10, ny * 10, 3, 829) - 0.5) * 0.045;

        let d1 = 99;
        let d2 = 99;
        let best = pts[0];

        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          let dx = Math.abs(warpX - p.x);
          let dy = Math.abs(warpY - p.y) * 1.45; // horizontal coursed stone bias
          if (dx > 0.5) dx = 1 - dx;
          if (dy > 0.725) dy = 1.45 - dy;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            best = p;
          } else if (d < d2) {
            d2 = d;
          }
        }

        const edge = d2 - d1;
        const mortar = Math.max(0, Math.min(1, (edge - 0.014) / 0.022));
        const micro = fbm(nx * 26, ny * 26, 4, 853);

        const stoneR = (96 + best.warm * 34) * best.tone * (0.78 + 0.38 * micro);
        const stoneG = (94 + best.warm * 24) * best.tone * (0.78 + 0.38 * micro);
        const stoneB = (90 + best.warm * 12) * best.tone * (0.78 + 0.38 * micro);

        const mortarCol = 66 + micro * 24;
        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round(mortarCol * (1 - mortar) + stoneR * mortar));
        img.data[p + 1] = Math.min(255, Math.round((mortarCol - 2) * (1 - mortar) + stoneG * mortar));
        img.data[p + 2] = Math.min(255, Math.round((mortarCol - 5) * (1 - mortar) + stoneB * mortar));
        img.data[p + 3] = 255;

        height[idx] = mortar * (0.68 + 0.32 * micro);
        rough[idx] = 0.92 - mortar * 0.22 + (1 - micro) * 0.1;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 3.6), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createRoofShingles(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    const rows = 8;
    const cols = 6;
    const rowH = size / rows;
    const colW = size / cols;

    for (let y = 0; y < size; y++) {
      const rIdx = Math.floor(y / rowH);
      const ry = (y % rowH) / rowH;
      const offset = (rIdx % 2) * (colW * 0.5);
      for (let x = 0; x < size; x++) {
        const sx = (x + offset) % size;
        const cIdx = Math.floor(sx / colW);
        const cx = (sx % colW) / colW;
        const tone = 0.84 + 0.3 * hash2(cIdx, rIdx, 911);
        const grain = fbm((x / size) * 18, (y / size) * 44, 3, 919);

        const gapX = Math.min(cx, 1 - cx) * colW < 1.8 ? 0.35 : 1.0;
        const overlapShadow = 0.65 + 0.35 * ry;

        const base = (48 + grain * 24) * tone * gapX * overlapShadow;
        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round(base * 1.08));
        img.data[p + 1] = Math.min(255, Math.round(base * 1.01));
        img.data[p + 2] = Math.min(255, Math.round(base * 0.96));
        img.data[p + 3] = 255;

        height[idx] = gapX * (0.35 + 0.65 * ry) + grain * 0.08;
        rough[idx] = 0.64 + (1 - grain) * 0.2;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 2.8), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createCeramicTile(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    const tiles = 6;
    const tileS = size / tiles;

    for (let y = 0; y < size; y++) {
      const ty = (y % tileS) / tileS;
      const rIdx = Math.floor(y / tileS);
      for (let x = 0; x < size; x++) {
        const tx = (x % tileS) / tileS;
        const cIdx = Math.floor(x / tileS);

        const border = Math.min(tx, 1 - tx, ty, 1 - ty) * tileS;
        const isTile = border > 2.2 ? 1 : border / 2.2;
        const vein = Math.sin((x * 0.035 + y * 0.025) + fbm(x * 0.02, y * 0.02, 3, 947) * 5.0);
        const veinFactor = Math.pow(Math.abs(vein), 0.35);
        const subtone = 0.96 + 0.07 * hash2(cIdx, rIdx, 953);

        const tileR = (212 + 22 * veinFactor) * subtone;
        const tileG = (208 + 20 * veinFactor) * subtone;
        const tileB = (199 + 18 * veinFactor) * subtone;
        const grout = 128;

        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.round(grout * (1 - isTile) + tileR * isTile);
        img.data[p + 1] = Math.round(grout * (1 - isTile) + tileG * isTile);
        img.data[p + 2] = Math.round(grout * (1 - isTile) + tileB * isTile);
        img.data[p + 3] = 255;

        height[idx] = 0.25 + 0.75 * isTile;
        rough[idx] = isTile > 0.9 ? 0.14 + (1 - veinFactor) * 0.08 : 0.85;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 2.1), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createWovenFabric(
    size: number,
    rgb: [number, number, number],
    baseRough: number,
    repeat: [number, number],
    seed: number
  ): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const warp = Math.sin(x * 0.85) * 0.5 + 0.5;
        const weft = Math.sin(y * 0.85) * 0.5 + 0.5;
        const weave = ((x + y) & 2) ? warp : weft;
        const macro = fbm(x * 0.03, y * 0.03, 3, seed);
        const shade = 0.88 + weave * 0.12 + (macro - 0.5) * 0.1;

        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round(rgb[0] * shade));
        img.data[p + 1] = Math.min(255, Math.round(rgb[1] * shade));
        img.data[p + 2] = Math.min(255, Math.round(rgb[2] * shade));
        img.data[p + 3] = 255;

        height[idx] = weave * 0.6 + macro * 0.4;
        rough[idx] = Math.min(1, baseRough + (1 - weave) * 0.08);
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 1.4), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createArtisanRug(size: number): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;

    // Warm cream & terracotta rustic cabin woven rug
    ctx.fillStyle = '#cfc2ad';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = '#7c4d34';
    ctx.lineWidth = 18;
    ctx.strokeRect(28, 28, size - 56, size - 56);

    ctx.strokeStyle = '#3f4a3c';
    ctx.lineWidth = 6;
    ctx.strokeRect(52, 52, size - 104, size - 104);

    // Central diamond medallions
    const cx = size / 2;
    const cy = size / 2;
    const drawDiamond = (r: number, color: string, lw: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.78, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 0.78, cy);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    drawDiamond(155, '#8a5336', 12);
    drawDiamond(115, '#4b5845', 8);
    drawDiamond(72, '#a97148', 10);

    const img = ctx.getImageData(0, 0, size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const p = idx * 4;
        const tuft = hash2(x, y, 991) * 0.14 + Math.sin(x * 1.1) * 0.04;
        const factor = 0.92 + tuft;
        img.data[p] = Math.min(255, Math.round(img.data[p] * factor));
        img.data[p + 1] = Math.min(255, Math.round(img.data[p + 1] * factor));
        img.data[p + 2] = Math.min(255, Math.round(img.data[p + 2] * factor));
        height[idx] = 0.5 + tuft * 2.2;
        rough[idx] = 0.92;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, 1, 1, true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 1.8), 1, 1, false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), 1, 1, false)
    };
  }

  private createForestGround(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 8;
        const ny = (y / size) * 8;
        const mossPatch = fbm(nx * 0.8, ny * 0.8, 4, 1103);
        const fine = fbm(nx * 4.5, ny * 4.5, 3, 1129);
        const grit = hash2(x, y, 1151) * 0.12;

        const isMoss = Math.max(0, Math.min(1, (mossPatch - 0.41) * 3.2));
        const soilR = 38 + fine * 22;
        const soilG = 31 + fine * 19;
        const soilB = 22 + fine * 13;

        const mossR = 26 + fine * 24;
        const mossG = 54 + fine * 34;
        const mossB = 21 + fine * 15;

        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round((soilR * (1 - isMoss) + mossR * isMoss) * (0.92 + grit)));
        img.data[p + 1] = Math.min(255, Math.round((soilG * (1 - isMoss) + mossG * isMoss) * (0.92 + grit)));
        img.data[p + 2] = Math.min(255, Math.round((soilB * (1 - isMoss) + mossB * isMoss) * (0.92 + grit)));
        img.data[p + 3] = 255;

        height[idx] = fine * 0.7 + grit * 1.4;
        rough[idx] = 0.88 + (1 - fine) * 0.1;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 2.4), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createFootpathStone(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 7;
        const ny = (y / size) * 7;
        const pebbles = fbm(nx * 3.5, ny * 3.5, 4, 1201);
        const macro = fbm(nx, ny, 3, 1217);
        const spec = hash2(x, y, 1231) * 0.14;

        const base = 78 + pebbles * 48 + macro * 22;
        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round((base + 8) * (0.9 + spec)));
        img.data[p + 1] = Math.min(255, Math.round((base + 2) * (0.9 + spec)));
        img.data[p + 2] = Math.min(255, Math.round((base - 8) * (0.9 + spec)));
        img.data[p + 3] = 255;

        height[idx] = pebbles * 0.75 + spec;
        rough[idx] = 0.76 + (1 - pebbles) * 0.18;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 2.6), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createTreeBark(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 14;
        const ny = (y / size) * 3.5;
        const ridge = Math.abs(Math.sin(nx * Math.PI + fbm(nx, ny * 2, 3, 1301) * 3.2));
        const plate = fbm(nx * 1.4, ny * 4.0, 3, 1319);
        const h = Math.pow(ridge, 0.55) * 0.75 + plate * 0.25;

        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round(42 + h * 48));
        img.data[p + 1] = Math.min(255, Math.round(31 + h * 36));
        img.data[p + 2] = Math.min(255, Math.round(23 + h * 25));
        img.data[p + 3] = 255;

        height[idx] = h;
        rough[idx] = 0.92;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 3.4), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  private createFoliageNeedleTexture(size: number, repeat: [number, number]): PBRTextureSet {
    const albedo = document.createElement('canvas');
    albedo.width = size;
    albedo.height = size;
    const ctx = albedo.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 16;
        const ny = (y / size) * 16;
        const cluster = fbm(nx, ny, 3, 1451);
        const needles = Math.abs(Math.sin((nx * 2.4 + ny * 1.7 + cluster * 2.2) * Math.PI));
        const fine = hash2(x, y, 1483) * 0.22;
        const h = needles * 0.58 + cluster * 0.42;

        const shade = 0.62 + h * 0.62 + fine;
        const idx = y * size + x;
        const p = idx * 4;
        img.data[p] = Math.min(255, Math.round(145 * shade));
        img.data[p + 1] = Math.min(255, Math.round(178 * shade));
        img.data[p + 2] = Math.min(255, Math.round(142 * shade));
        img.data[p + 3] = 255;

        height[idx] = h;
        rough[idx] = 0.58 + (1 - h) * 0.28;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: configureTexture(albedo, repeat[0], repeat[1], true),
      normalMap: configureTexture(heightToNormalCanvas(height, size, 2.8), repeat[0], repeat[1], false),
      roughnessMap: configureTexture(grayBufferToCanvas(rough, size), repeat[0], repeat[1], false)
    };
  }

  public createPaintingTexture(
    theme: 'misty_pines' | 'mountain_lake' | 'golden_autumn' | 'botanical_lily'
  ): THREE.CanvasTexture {
    const w = 384;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    if (theme === 'misty_pines') {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#4f6873');
      grad.addColorStop(0.55, '#b6c4c2');
      grad.addColorStop(1, '#263832');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Mountain silhouettes
      ctx.fillStyle = 'rgba(58, 79, 82, 0.55)';
      ctx.beginPath();
      ctx.moveTo(0, 175);
      ctx.lineTo(95, 92);
      ctx.lineTo(190, 148);
      ctx.lineTo(295, 78);
      ctx.lineTo(w, 155);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fill();

      // Layered misty pine silhouettes
      for (let layer = 0; layer < 3; layer++) {
        ctx.fillStyle = layer === 0 ? 'rgba(42,61,54,0.55)' : layer === 1 ? 'rgba(26,43,37,0.78)' : '#14241e';
        for (let i = 0; i < 16; i++) {
          const tx = (i / 15) * w + (layer * 13 - 8);
          const ty = 135 + layer * 24 + (hash2(i, layer, 51) - 0.5) * 20;
          const th = 72 + layer * 22;
          ctx.beginPath();
          ctx.moveTo(tx, ty - th * 0.5);
          ctx.lineTo(tx - 16 - layer * 5, ty + th * 0.5);
          ctx.lineTo(tx + 16 + layer * 5, ty + th * 0.5);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (theme === 'mountain_lake') {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#364d63');
      grad.addColorStop(0.45, '#e2a977');
      grad.addColorStop(0.55, '#c48d64');
      grad.addColorStop(1, '#223642');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Sun glow
      const sun = ctx.createRadialGradient(w * 0.62, h * 0.42, 4, w * 0.62, h * 0.42, 85);
      sun.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
      sun.addColorStop(1, 'rgba(255, 200, 140, 0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);

      // Mountains & reflection
      ctx.fillStyle = '#2d3a45';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.54);
      ctx.lineTo(80, h * 0.28);
      ctx.lineTo(175, h * 0.48);
      ctx.lineTo(265, h * 0.22);
      ctx.lineTo(w, h * 0.54);
      ctx.closePath();
      ctx.fill();

      // Water shimmer lines
      ctx.strokeStyle = 'rgba(255, 224, 178, 0.35)';
      for (let i = 0; i < 24; i++) {
        const wy = h * 0.56 + i * 4.5;
        ctx.beginPath();
        ctx.moveTo(w * 0.42 - i * 2, wy);
        ctx.lineTo(w * 0.8 - i * 1.5, wy);
        ctx.stroke();
      }
    } else if (theme === 'golden_autumn') {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#2c362c');
      grad.addColorStop(0.5, '#9b6b38');
      grad.addColorStop(1, '#3b281c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 120; i++) {
        const px = hash2(i, 1, 77) * w;
        const py = hash2(i, 2, 77) * h * 0.78;
        const rad = 8 + hash2(i, 3, 77) * 20;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(226,162,78,0.34)' : 'rgba(168,92,44,0.32)';
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let t = 0; t < 9; t++) {
        const tx = 30 + t * 42;
        ctx.strokeStyle = '#dfd8cd';
        ctx.lineWidth = 4 + (t % 3);
        ctx.beginPath();
        ctx.moveTo(tx, h);
        ctx.lineTo(tx + (t % 2 ? 4 : -4), 30);
        ctx.stroke();
      }
    } else {
      // Botanical lily study
      ctx.fillStyle = '#e7dfd0';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3f5a41';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w * 0.48, h * 0.88);
      ctx.quadraticCurveTo(w * 0.53, h * 0.58, w * 0.5, h * 0.36);
      ctx.stroke();

      for (let a = 0; a < 6; a++) {
        const ang = (a / 6) * Math.PI * 2;
        ctx.fillStyle = 'rgba(255, 252, 246, 0.92)';
        ctx.beginPath();
        ctx.ellipse(
          w * 0.5 + Math.cos(ang) * 26,
          h * 0.36 + Math.sin(ang) * 20,
          26,
          10,
          ang,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private initTVTexture(): void {
    this.tvCanvas = document.createElement('canvas');
    this.tvCanvas.width = 512;
    this.tvCanvas.height = 288;
    this.tvCtx = this.tvCanvas.getContext('2d')!;
    this.tvTexture = new THREE.CanvasTexture(this.tvCanvas);
    this.tvTexture.colorSpace = THREE.SRGBColorSpace;
    this.tvTexture.generateMipmaps = false;
    this.tvTexture.minFilter = THREE.LinearFilter;
    this.tvTexture.magFilter = THREE.LinearFilter;
    this.updateTVScreen(0, false);
  }

  public updateTVScreen(time: number, isOn: boolean): void {
    if (!isOn && !this.lastTvOnState) return;
    if (isOn && this.lastTvOnState && time - this.lastTvDrawTime < 0.05) return;
    this.lastTvOnState = isOn;
    this.lastTvDrawTime = time;

    const ctx = this.tvCtx;
    const w = this.tvCanvas.width;
    const h = this.tvCanvas.height;

    if (!isOn) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#0a0d0f');
      g.addColorStop(0.5, '#12171a');
      g.addColorStop(1, '#080a0b');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      this.tvTexture.needsUpdate = true;
      return;
    }

    // Live Ambient Nature Broadcast: "Alpine Dusk & Forest Stream"
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
    sky.addColorStop(0, '#132738');
    sky.addColorStop(0.55, '#3b6472');
    sky.addColorStop(1, '#d79e6a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Drifting aurora / mist ribbon
    const waveOffset = Math.sin(time * 0.6) * 22;
    const glow = ctx.createRadialGradient(w * 0.58 + waveOffset, h * 0.35, 10, w * 0.58, h * 0.35, 180);
    glow.addColorStop(0, 'rgba(255, 222, 168, 0.78)');
    glow.addColorStop(0.5, 'rgba(122, 196, 178, 0.25)');
    glow.addColorStop(1, 'rgba(20, 40, 52, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Mountain ridge
    ctx.fillStyle = '#1b2e35';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.62);
    ctx.lineTo(95, h * 0.34);
    ctx.lineTo(195, h * 0.52);
    ctx.lineTo(320, h * 0.27);
    ctx.lineTo(430, h * 0.49);
    ctx.lineTo(w, h * 0.38);
    ctx.lineTo(w, h * 0.62);
    ctx.closePath();
    ctx.fill();

    // Animated forest lake water
    const water = ctx.createLinearGradient(0, h * 0.62, 0, h);
    water.addColorStop(0, '#294852');
    water.addColorStop(1, '#101d22');
    ctx.fillStyle = water;
    ctx.fillRect(0, h * 0.62, w, h * 0.38);

    // Moving water ripples
    ctx.strokeStyle = 'rgba(246, 206, 152, 0.36)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 16; i++) {
      const ry = h * 0.64 + i * 6.5;
      const rx = w * 0.56 + Math.sin(time * 2.1 + i * 0.7) * (14 + i * 1.4);
      const len = 26 + i * 4;
      ctx.beginPath();
      ctx.moveTo(rx - len * 0.5, ry);
      ctx.lineTo(rx + len * 0.5, ry);
      ctx.stroke();
    }

    // Soaring bird silhouettes across TV screen
    for (let b = 0; b < 4; b++) {
      const bx = ((time * 28 + b * 115) % (w + 60)) - 30;
      const by = 64 + b * 16 + Math.sin(time * 3 + b) * 6;
      const flap = Math.sin(time * 7 + b * 1.7) * 5;
      ctx.strokeStyle = 'rgba(18, 28, 32, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(bx - 8, by - flap);
      ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3, bx + 8, by - flap);
      ctx.stroke();
    }

    // Subtle cinema lower-third caption
    ctx.fillStyle = 'rgba(244, 239, 230, 0.62)';
    ctx.font = '500 12px sans-serif';
    ctx.fillText('NATURE AMBIENCE HD  •  VALLEY STREAM', 22, h - 18);

    this.tvTexture.needsUpdate = true;
  }
}
