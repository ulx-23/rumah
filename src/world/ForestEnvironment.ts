import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { CollisionWorld, getTerrainHeight, isOnFootpath } from './CollisionWorld';
import { GraphicsQuality, WeatherState } from '../types';

export interface WindShaderUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWetness: { value: number };
}

export function applyWindAndWetShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  uniforms: WindShaderUniforms,
  swayScale: number,
  heightRef: number,
  flutterScale = 0.08
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uWindDir = uniforms.uWindDir;
    shader.uniforms.uWetness = uniforms.uWetness;

    shader.vertexShader =
      `
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 worldBase = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          worldBase = instanceMatrix * worldBase;
        #endif
        worldBase = modelMatrix * worldBase;

        float hFactor = clamp(transformed.y / ${heightRef.toFixed(2)}, 0.0, 1.4);
        float bend = hFactor * hFactor;
        float phase = worldBase.x * 0.37 + worldBase.z * 0.31;
        float gust = sin(uTime * 1.45 + phase) * 0.65 + sin(uTime * 2.9 + phase * 1.7) * 0.35;
        float flutter = sin(uTime * 6.5 + transformed.x * 5.0 + transformed.z * 5.0 + phase * 2.0) * ${flutterScale.toFixed(3)};

        transformed.x += (uWindDir.x * (gust + 0.35) * ${swayScale.toFixed(3)} * bend + flutter * hFactor) * uWindStrength;
        transformed.z += (uWindDir.y * (gust + 0.35) * ${swayScale.toFixed(3)} * bend + flutter * hFactor) * uWindStrength;
        `
      );

    shader.fragmentShader =
      `
      uniform float uWetness;
      ` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, max(0.14, roughnessFactor * 0.34), uWetness);
          `
        )
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          diffuseColor.rgb *= mix(1.0, 0.80, uWetness * 0.7);
          `
        );
  };
}

function pseudoRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export class ForestEnvironment {
  public group = new THREE.Group();
  public windUniforms: WindShaderUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 0.45 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
    uWetness: { value: 0.8 }
  };

  private terrainMat!: THREE.MeshStandardMaterial;
  private pathMat!: THREE.MeshPhysicalMaterial;
  private puddleMeshes: THREE.Mesh[] = [];
  private puddleMat!: THREE.MeshPhysicalMaterial;
  private rippleRings: Array<{ mesh: THREE.Mesh; phase: number; basePos: THREE.Vector3 }> = [];
  private mistPlanes: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number; phase: number }> = [];
  private mistMat!: THREE.MeshBasicMaterial;

  private birds: Array<{
    root: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    center: THREE.Vector3;
    radius: number;
    speed: number;
    phase: number;
    alt: number;
  }> = [];

  private butterflies: Array<{
    root: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    anchor: THREE.Vector3;
    phase: number;
    speed: number;
  }> = [];

  private grassMesh!: THREE.InstancedMesh;
  private totalGrassInstances = 7600;

  constructor(
    private textures: ProceduralTextureLibrary,
    private collision: CollisionWorld
  ) {
    this.buildTerrain();
    this.buildFootpathAndPuddles();
    this.buildDistantMountains();
    this.buildPineAndBroadleafForest();
    this.buildRocksBushesAndGrass();
    this.buildForestMist();
    this.buildWildlife();
  }

  private buildTerrain(): void {
    const size = 250;
    const segs = 96;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const onPath = isOnFootpath(x, z);
      const nearCabin = Math.hypot(x, z - 1.5) < 12.5;
      const patch = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.5 + 0.5;

      if (onPath) {
        colors[i * 3] = 0.56;
        colors[i * 3 + 1] = 0.52;
        colors[i * 3 + 2] = 0.44;
      } else if (nearCabin) {
        colors[i * 3] = 0.34 + patch * 0.1;
        colors[i * 3 + 1] = 0.46 + patch * 0.14;
        colors[i * 3 + 2] = 0.27 + patch * 0.08;
      } else {
        colors[i * 3] = 0.32 + patch * 0.14;
        colors[i * 3 + 1] = 0.48 + patch * 0.2;
        colors[i * 3 + 2] = 0.26 + patch * 0.1;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    this.terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures.forestGround.map,
      normalMap: this.textures.forestGround.normalMap,
      roughnessMap: this.textures.forestGround.roughnessMap,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02
    });

    const terrain = new THREE.Mesh(geo, this.terrainMat);
    terrain.receiveShadow = true;
    this.group.add(terrain);
  }

  private buildFootpathAndPuddles(): void {
    // Winding stone & gravel ribbon from z = 8.5 to z = 30.5
    const lengthSegs = 64;
    const pathGeo = new THREE.PlaneGeometry(2.6, 22.5, 10, lengthSegs);
    pathGeo.rotateX(-Math.PI / 2);
    const pos = pathGeo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const worldZ = 19.6 + lz;
      const centerOffset = Math.sin((worldZ - 8.5) * 0.19) * 1.65;
      const edgeDrop = Math.pow(Math.abs(lx) / 1.3, 2.2) * 0.024;
      const ty = getTerrainHeight(centerOffset + lx, worldZ);
      pos.setX(i, centerOffset + lx);
      pos.setY(i, ty + 0.026 - edgeDrop);
      pos.setZ(i, worldZ);
    }
    pathGeo.computeVertexNormals();

    this.pathMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.footpathStone.map,
      normalMap: this.textures.footpathStone.normalMap,
      roughnessMap: this.textures.footpathStone.roughnessMap,
      roughness: 0.45,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18
    });

    const pathMesh = new THREE.Mesh(pathGeo, this.pathMat);
    pathMesh.receiveShadow = true;
    this.group.add(pathMesh);

    // Sculpted stepping flagstones along the path (merged into 1 draw call!)
    const stoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMasonry.map,
      normalMap: this.textures.stoneMasonry.normalMap,
      roughness: 0.52,
      color: new THREE.Color('#9e9a92')
    });

    const slabGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) {
      const z = 9.9 + i * 1.12;
      const cx = Math.sin((z - 8.5) * 0.19) * 1.65 + (i % 2 === 0 ? -0.22 : 0.22);
      const slabGeo = new THREE.CylinderGeometry(0.46 + (i % 3) * 0.06, 0.52, 0.045, 9);
      slabGeo.scale(1.25, 1, 0.82);
      slabGeo.rotateY(pseudoRand(i * 17) * Math.PI);
      slabGeo.translate(cx, getTerrainHeight(cx, z) + 0.018, z);
      slabGeos.push(slabGeo);
    }
    const mergedSlabs = BufferGeometryUtils.mergeGeometries(slabGeos, false);
    slabGeos.forEach((g) => g.dispose());
    const slabsMesh = new THREE.Mesh(mergedSlabs, stoneMat);
    slabsMesh.receiveShadow = true;
    this.group.add(slabsMesh);

    // Warm low garden path bollards guiding toward porch (merged into 2 draw calls instead of 18!)
    const postMat = new THREE.MeshStandardMaterial({ color: '#24201d', roughness: 0.5, metalness: 0.6 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#ffdcb0',
      emissive: new THREE.Color('#ff9d42'),
      emissiveIntensity: 2.2,
      roughness: 0.2
    });
    const postGeos: THREE.BufferGeometry[] = [];
    const bulbGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const z = 10.6 + i * 3.3;
      const side = i % 2 === 0 ? -1.55 : 1.55;
      const x = Math.sin((z - 8.5) * 0.19) * 1.65 + side;
      const ty = getTerrainHeight(x, z);

      const stem = new THREE.CylinderGeometry(0.045, 0.055, 0.48, 8);
      stem.translate(x, ty + 0.24, z);
      const cap = new THREE.ConeGeometry(0.09, 0.06, 8);
      cap.translate(x, ty + 0.6, z);
      postGeos.push(stem, cap);

      const lanternGlass = new THREE.CylinderGeometry(0.05, 0.05, 0.11, 8);
      lanternGlass.translate(x, ty + 0.52, z);
      bulbGeos.push(lanternGlass);
    }
    const mergedPosts = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(postGeos, false), postMat);
    mergedPosts.castShadow = true;
    const mergedBulbs = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(bulbGeos, false), bulbMat);
    postGeos.forEach((g) => g.dispose());
    bulbGeos.forEach((g) => g.dispose());
    this.group.add(mergedPosts, mergedBulbs);

    // Reflective dynamic puddles on path & clearing depressions
    this.puddleMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#1a262b'),
      roughness: 0.03,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.4,
      transparent: true,
      opacity: 0.82
    });

    const puddleSpots: Array<[number, number, number, number]> = [
      [0.35, 11.4, 0.95, 0.68],
      [-0.75, 14.2, 1.15, 0.78],
      [1.25, 17.6, 1.25, 0.85],
      [0.6, 21.3, 1.05, 0.75],
      [-3.8, 10.2, 1.35, 0.92],
      [4.2, 10.6, 1.2, 0.82],
      [-6.8, 7.6, 1.1, 0.75],
      [6.9, 8.2, 1.15, 0.8]
    ];

    const ringGeo = new THREE.RingGeometry(0.06, 0.085, 24);
    ringGeo.rotateX(-Math.PI / 2);

    puddleSpots.forEach(([px, pz, rx, rz], idx) => {
      const disc = new THREE.CircleGeometry(1.0, 24);
      disc.rotateX(-Math.PI / 2);
      const posAttr = disc.attributes.position;
      for (let v = 1; v < posAttr.count; v++) {
        const vx = posAttr.getX(v);
        const vz = posAttr.getZ(v);
        const ang = Math.atan2(vz, vx);
        const wobble = 0.82 + 0.24 * Math.sin(ang * 3 + idx) + 0.12 * Math.cos(ang * 5 - idx * 2);
        posAttr.setX(v, vx * rx * wobble);
        posAttr.setZ(v, vz * rz * wobble);
      }
      disc.computeVertexNormals();

      const puddle = new THREE.Mesh(disc, this.puddleMat);
      puddle.position.set(px, getTerrainHeight(px, pz) + 0.029, pz);
      this.group.add(puddle);
      this.puddleMeshes.push(puddle);

      // 2 raindrop ripple rings per puddle
      for (let r = 0; r < 2; r++) {
        const rMat = new THREE.MeshBasicMaterial({
          color: '#dcebf2',
          transparent: true,
          opacity: 0.35,
          depthWrite: false
        });
        const ring = new THREE.Mesh(ringGeo, rMat);
        const bx = px + (pseudoRand(idx * 31 + r) - 0.5) * rx * 0.8;
        const bz = pz + (pseudoRand(idx * 47 + r) - 0.5) * rz * 0.8;
        const basePos = new THREE.Vector3(bx, puddle.position.y + 0.004, bz);
        ring.position.copy(basePos);
        this.group.add(ring);
        this.rippleRings.push({
          mesh: ring,
          phase: pseudoRand(idx * 19 + r * 7),
          basePos
        });
      }
    });
  }

  private buildDistantMountains(): void {
    // 360-degree layered mountain horizon ridges
    const buildRidgeRing = (
      innerR: number,
      outerR: number,
      maxHeight: number,
      colorBottom: THREE.Color,
      colorPeak: THREE.Color,
      seedOffset: number
    ) => {
      const radialSegs = 96;
      const depthSegs = 6;
      const geo = new THREE.RingGeometry(innerR, outerR, radialSegs, depthSegs);
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const r = Math.hypot(x, z);
        const ang = Math.atan2(z, x);

        const t = Math.max(0, Math.min(1, (r - innerR) / (outerR - innerR)));
        // Arch profile peaking in middle of ring
        const profile = Math.sin(Math.pow(t, 0.75) * Math.PI);
        const ridge =
          Math.abs(Math.sin(ang * 5.0 + seedOffset)) * 0.45 +
          Math.abs(Math.cos(ang * 11.0 - seedOffset * 1.7)) * 0.32 +
          Math.sin(ang * 19.0 + seedOffset * 3.1) * 0.14 +
          0.22;

        const h = Math.max(-2.0, profile * ridge * maxHeight - 1.5);
        pos.setY(i, h);

        const hNorm = Math.max(0, Math.min(1, h / maxHeight));
        const c = colorBottom.clone().lerp(colorPeak, Math.pow(hNorm, 0.85));
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
        flatShading: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      this.group.add(mesh);
    };

    buildRidgeRing(105, 175, 34, new THREE.Color('#1c3026'), new THREE.Color('#304b42'), 0.6);
    buildRidgeRing(160, 290, 74, new THREE.Color('#243838'), new THREE.Color('#5a6f78'), 2.3);
  }

  private createDetailedPineGeometry(highDetail = true): { trunk: THREE.BufferGeometry; foliage: THREE.BufferGeometry } {
    // Trunk: 9.5m tall tapered organic bark cylinder
    const trunk = new THREE.CylinderGeometry(0.11, 0.34, 8.8, highDetail ? 8 : 5, highDetail ? 3 : 1);
    trunk.translate(0, 4.3, 0);

    // Multi-tiered drooping pine boughs with lobed organic branch silhouettes
    const tiers: THREE.BufferGeometry[] = [];
    const tierCount = highDetail ? 7 : 5;
    const radSegs = highDetail ? 16 : 9;
    const hSegs = highDetail ? 3 : 1;

    for (let t = 0; t < tierCount; t++) {
      const frac = t / (tierCount - 1);
      const baseY = 2.0 + frac * 6.4;
      const radius = (2.65 - frac * 1.95) * (0.94 + (t % 2) * 0.09);
      const height = (highDetail ? 1.85 : 2.25) - frac * 0.65;

      const cone = new THREE.ConeGeometry(radius, height, radSegs, hSegs, false);
      const pos = cone.attributes.position;
      const colors = new Float32Array(pos.count * 3);

      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);
        const r = Math.hypot(vx, vz);
        const ang = Math.atan2(vz, vx);

        if (r > 0.04) {
          // 7-branch star lobe silhouette so tree looks like real pine boughs, not a smooth cone
          const lobe = 0.76 + 0.28 * Math.cos(ang * 7.0 + t * 1.3) + 0.1 * Math.sin(ang * 13.0);
          vx *= lobe;
          vz *= lobe;
          // Natural gravity droop with slight upturned needle tips
          const rNorm = r / radius;
          vy -= Math.sin(rNorm * Math.PI * 0.85) * 0.32;
        }

        pos.setXYZ(i, vx, vy + baseY, vz);

        const tipFactor = Math.min(1, r / (radius + 0.01));
        const topFactor = frac * 0.25;
        colors[i * 3] = 0.09 + tipFactor * 0.09 + topFactor * 0.05;
        colors[i * 3 + 1] = 0.19 + tipFactor * 0.16 + topFactor * 0.08;
        colors[i * 3 + 2] = 0.11 + tipFactor * 0.08 + topFactor * 0.04;
      }

      cone.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      cone.computeVertexNormals();
      tiers.push(cone);
    }

    const foliage = BufferGeometryUtils.mergeGeometries(tiers, false);
    tiers.forEach((g) => g.dispose());
    return { trunk, foliage };
  }

  private createBroadleafTreeGeometry(): { trunk: THREE.BufferGeometry; foliage: THREE.BufferGeometry } {
    const trunkParts: THREE.BufferGeometry[] = [];
    const main = new THREE.CylinderGeometry(0.24, 0.44, 4.6, 9, 3);
    main.translate(0, 2.2, 0);
    trunkParts.push(main);

    const branchSpecs: Array<[number, number, number, number, number]> = [
      [0.42, 0, 3.8, 0.48, 0.4],
      [-0.38, 2.1, 3.6, 0.52, 0.35],
      [0.36, 4.2, 4.0, 0.44, 0.35]
    ];
    branchSpecs.forEach(([tilt, rotY, y0, lenScale, radScale]) => {
      const b = new THREE.CylinderGeometry(0.11 * radScale * 2, 0.21 * radScale * 2, 3.2 * lenScale * 2, 7);
      b.translate(0, 1.5 * lenScale * 2, 0);
      b.rotateZ(tilt);
      b.rotateY(rotY);
      b.translate(0, y0, 0);
      trunkParts.push(b);
    });
    const trunk = BufferGeometryUtils.mergeGeometries(trunkParts, false);

    // Organic displaced foliage puffs
    const crownParts: THREE.BufferGeometry[] = [];
    const puffOffsets: Array<[number, number, number, number]> = [
      [0, 7.1, 0, 2.3],
      [1.5, 6.1, 0.9, 1.85],
      [-1.6, 5.9, 0.7, 1.8],
      [0.4, 6.2, -1.5, 1.9],
      [-1.1, 6.5, -1.2, 1.65],
      [1.3, 5.5, -0.9, 1.55],
      [0.0, 8.2, 0.3, 1.6]
    ];

    puffOffsets.forEach(([ox, oy, oz, rad], idx) => {
      const puff = new THREE.IcosahedronGeometry(rad, 1);
      puff.scale(1.12, 0.82, 1.08);
      const pos = puff.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const disp =
          0.84 +
          0.18 * Math.sin(vx * 2.1 + idx) +
          0.14 * Math.cos(vy * 2.5 - vz * 1.9);
        pos.setXYZ(i, vx * disp + ox, vy * disp + oy, vz * disp + oz);

        const sunShade = Math.max(0, Math.min(1, (vy / rad) * 0.5 + 0.55));
        cols[i * 3] = 0.13 + sunShade * 0.13;
        cols[i * 3 + 1] = 0.25 + sunShade * 0.22;
        cols[i * 3 + 2] = 0.11 + sunShade * 0.09;
      }
      puff.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      puff.computeVertexNormals();
      crownParts.push(puff);
    });

    const foliage = BufferGeometryUtils.mergeGeometries(crownParts, false);
    trunkParts.forEach((g) => g.dispose());
    crownParts.forEach((g) => g.dispose());
    return { trunk, foliage };
  }

  private buildPineAndBroadleafForest(): void {
    const barkMat = new THREE.MeshStandardMaterial({
      map: this.textures.treeBark.map,
      normalMap: this.textures.treeBark.normalMap,
      roughnessMap: this.textures.treeBark.roughnessMap,
      roughness: 0.92
    });
    applyWindAndWetShader(barkMat, this.windUniforms, 0.18, 9.5, 0.0);

    const pineFoliageMat = new THREE.MeshStandardMaterial({
      map: this.textures.foliagePine.map,
      normalMap: this.textures.foliagePine.normalMap,
      roughnessMap: this.textures.foliagePine.roughnessMap,
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.02
    });
    applyWindAndWetShader(pineFoliageMat, this.windUniforms, 0.52, 9.5, 0.045);

    const leafFoliageMat = new THREE.MeshStandardMaterial({
      map: this.textures.foliagePine.map,
      normalMap: this.textures.foliagePine.normalMap,
      roughnessMap: this.textures.foliagePine.roughnessMap,
      vertexColors: true,
      roughness: 0.7,
      metalness: 0.02
    });
    applyWindAndWetShader(leafFoliageMat, this.windUniforms, 0.58, 9.0, 0.07);

    const pineNearGeo = this.createDetailedPineGeometry(true);
    const pineFarGeo = this.createDetailedPineGeometry(false);
    const oakGeo = this.createBroadleafTreeGeometry();

    const pineNearMatrices: THREE.Matrix4[] = [];
    const pineFarMatrices: THREE.Matrix4[] = [];
    const oakNearMatrices: THREE.Matrix4[] = [];
    const oakFarMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 580; i++) {
      const r1 = pseudoRand(i * 13 + 1);
      const r2 = pseudoRand(i * 29 + 3);
      const r3 = pseudoRand(i * 43 + 7);

      const angle = r1 * Math.PI * 2;
      const dist = 11.5 + Math.pow(r2, 0.78) * 96.0;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist + 1.5;

      // Exclude cabin clearing & keep front garden sightline open so full 2-story cabin facade shines!
      if (x > -10.8 && x < 10.8 && z > -8.8 && z < 13.5) continue;
      if (x > -8.2 && x < 8.2 && z >= 13.5 && z < 23.5) continue;
      if (isOnFootpath(x, z)) continue;
      if (z > 8.0 && z < 32.5) {
        const pathX = Math.sin((z - 8.5) * 0.19) * 1.65;
        if (Math.abs(x - pathX) < 4.4) continue;
      }

      const y = getTerrainHeight(x, z);
      const scale = 0.78 + r3 * 1.25;
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(
        (pseudoRand(i * 61) - 0.5) * 0.05,
        pseudoRand(i * 71) * Math.PI * 2,
        (pseudoRand(i * 83) - 0.5) * 0.05
      );
      dummy.scale.set(scale * (0.9 + r1 * 0.2), scale, scale * (0.9 + r2 * 0.2));
      dummy.updateMatrix();

      const isNearShadowZone = dist < 34.0;
      const isOak = i % 5 === 0 && dist < 76;
      if (isOak) {
        if (isNearShadowZone) oakNearMatrices.push(dummy.matrix.clone());
        else oakFarMatrices.push(dummy.matrix.clone());
        if (dist < 58) this.collision.addTreeCollider(x, z, 0.42 * scale);
      } else {
        if (isNearShadowZone) pineNearMatrices.push(dummy.matrix.clone());
        else pineFarMatrices.push(dummy.matrix.clone());
        if (dist < 58) this.collision.addTreeCollider(x, z, 0.34 * scale);
      }
    }

    const addInstancedPair = (
      tGeo: THREE.BufferGeometry,
      fGeo: THREE.BufferGeometry,
      fMat: THREE.Material,
      mats: THREE.Matrix4[],
      castShadow: boolean
    ) => {
      if (mats.length === 0) return;
      const trunks = new THREE.InstancedMesh(tGeo, barkMat, mats.length);
      const crowns = new THREE.InstancedMesh(fGeo, fMat, mats.length);
      trunks.castShadow = castShadow;
      trunks.receiveShadow = castShadow;
      crowns.castShadow = castShadow;
      crowns.receiveShadow = true;
      for (let i = 0; i < mats.length; i++) {
        trunks.setMatrixAt(i, mats[i]);
        crowns.setMatrixAt(i, mats[i]);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      this.group.add(trunks, crowns);
    };

    addInstancedPair(pineNearGeo.trunk, pineNearGeo.foliage, pineFoliageMat, pineNearMatrices, true);
    addInstancedPair(pineFarGeo.trunk, pineFarGeo.foliage, pineFoliageMat, pineFarMatrices, false);
    addInstancedPair(oakGeo.trunk, oakGeo.foliage, leafFoliageMat, oakNearMatrices, true);
    addInstancedPair(oakGeo.trunk, oakGeo.foliage, leafFoliageMat, oakFarMatrices, false);
  }

  private buildRocksBushesAndGrass(): void {
    // 1. Mossy Forest Boulders
    const rockGeo = new THREE.IcosahedronGeometry(1.0, 1);
    const rPos = rockGeo.attributes.position;
    rockGeo.computeVertexNormals();
    const rCols = new Float32Array(rPos.count * 3);

    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 0.78 + 0.24 * Math.sin(vx * 3.2 + vz * 2.1) + 0.12 * Math.cos(vy * 4.1);
      rPos.setXYZ(i, vx * n * 1.15, vy * n * 0.72, vz * n);
    }
    rockGeo.computeVertexNormals();
    const rNorm = rockGeo.attributes.normal;
    for (let i = 0; i < rPos.count; i++) {
      const ny = rNorm.getY(i);
      const moss = Math.max(0, Math.min(1, (ny - 0.28) * 2.2));
      rCols[i * 3] = 0.36 * (1 - moss) + 0.18 * moss;
      rCols[i * 3 + 1] = 0.36 * (1 - moss) + 0.36 * moss;
      rCols[i * 3 + 2] = 0.35 * (1 - moss) + 0.14 * moss;
    }
    rockGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));

    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: this.textures.stoneMasonry.normalMap,
      roughness: 0.78
    });
    applyWindAndWetShader(rockMat, this.windUniforms, 0.0, 2.0, 0.0);

    const rockCount = 90;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let rPlaced = 0;
    for (let i = 0; i < 180 && rPlaced < rockCount; i++) {
      const ang = pseudoRand(i * 19 + 5) * Math.PI * 2;
      const dist = 8.2 + Math.pow(pseudoRand(i * 37 + 9), 0.85) * 48.0;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist + 3.0;

      if (x > -8.6 && x < 8.6 && z > -6.8 && z < 9.8) continue;
      if (isOnFootpath(x, z)) continue;

      const s = 0.35 + pseudoRand(i * 53) * 0.85;
      dummy.position.set(x, getTerrainHeight(x, z) + s * 0.22, z);
      dummy.rotation.set(pseudoRand(i) * 0.3, pseudoRand(i * 3) * Math.PI * 2, pseudoRand(i * 7) * 0.3);
      dummy.scale.set(s * 1.2, s * 0.85, s);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced++, dummy.matrix);
      if (s > 0.65 && dist < 38) {
        this.collision.addTreeCollider(x, z, s * 0.85);
      }
    }
    rocks.count = rPlaced;
    rocks.instanceMatrix.needsUpdate = true;
    this.group.add(rocks);

    // 2. Forest Ferns & Wild Bushes
    const fronds: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 9; f++) {
      const ang = (f / 9) * Math.PI * 2 + (f % 2) * 0.2;
      const frond = new THREE.PlaneGeometry(0.24, 0.95, 1, 5);
      const fp = frond.attributes.position;
      for (let v = 0; v < fp.count; v++) {
        const lx = fp.getX(v);
        const ly = fp.getY(v) + 0.475; // 0..0.95
        const t = ly / 0.95;
        const taper = Math.sin(t * Math.PI) * 1.15;
        const archR = t * 0.72;
        const archY = Math.sin(t * Math.PI * 0.72) * 0.52;
        fp.setXYZ(v, lx * taper, archY, archR);
      }
      frond.rotateY(ang);
      frond.computeVertexNormals();
      fronds.push(frond);
    }
    const fernGeo = BufferGeometryUtils.mergeGeometries(fronds, false);
    fronds.forEach((g) => g.dispose());

    const fernMat = new THREE.MeshStandardMaterial({
      map: this.textures.foliagePine.map,
      normalMap: this.textures.foliagePine.normalMap,
      color: new THREE.Color('#274d23'),
      roughness: 0.68,
      side: THREE.DoubleSide
    });
    applyWindAndWetShader(fernMat, this.windUniforms, 0.22, 0.7, 0.05);

    const fernCount = 190;
    const ferns = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    ferns.castShadow = false;
    ferns.receiveShadow = true;

    let fPlaced = 0;
    for (let i = 0; i < 420 && fPlaced < fernCount; i++) {
      const ang = pseudoRand(i * 23 + 11) * Math.PI * 2;
      const dist = 9.2 + Math.pow(pseudoRand(i * 41 + 2), 0.75) * 46.0;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist + 2.5;
      if (x > -8.6 && x < 8.6 && z > -6.5 && z < 16.5) continue;
      if (isOnFootpath(x, z)) continue;
      if (z > 8.5 && z < 31.0) {
        const pathX = Math.sin((z - 8.5) * 0.19) * 1.65;
        if (Math.abs(x - pathX) < 2.8) continue;
      }

      const s = 0.75 + pseudoRand(i * 67) * 0.85;
      dummy.position.set(x, getTerrainHeight(x, z), z);
      dummy.rotation.set(0, pseudoRand(i * 89) * Math.PI * 2, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      ferns.setMatrixAt(fPlaced++, dummy.matrix);
    }
    ferns.count = fPlaced;
    ferns.instanceMatrix.needsUpdate = true;
    this.group.add(ferns);

    // 3. Swaying Forest Grass Blades (concentrated around clearing & garden for HD density with low vertex count!)
    const bladeGeo = new THREE.PlaneGeometry(0.076, 0.45, 1, 2);
    const bp = bladeGeo.attributes.position;
    const bCols = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) {
      const lx = bp.getX(i);
      const ly = bp.getY(i) + 0.225; // 0..0.45
      const t = ly / 0.45;
      bp.setXYZ(i, lx * (1 - t * 0.88), ly, t * t * 0.11);
      bCols[i * 3] = 0.14 + t * 0.16;
      bCols[i * 3 + 1] = 0.26 + t * 0.28;
      bCols[i * 3 + 2] = 0.11 + t * 0.1;
    }
    bladeGeo.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
    bladeGeo.computeVertexNormals();

    const grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      side: THREE.DoubleSide
    });
    applyWindAndWetShader(grassMat, this.windUniforms, 0.19, 0.45, 0.035);

    this.grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, this.totalGrassInstances);
    this.grassMesh.receiveShadow = true;

    let gPlaced = 0;
    for (let i = 0; i < this.totalGrassInstances * 1.5 && gPlaced < this.totalGrassInstances; i++) {
      const r1 = pseudoRand(i * 7 + 3);
      const r2 = pseudoRand(i * 11 + 5);
      const ang = r1 * Math.PI * 2;
      const dist = 5.6 + Math.pow(r2, 0.62) * 29.5;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist + 3.5;

      // Keep cabin interior, porch, steps & footpath clean of grass!
      if (x > -7.35 && x < 7.35 && z > -5.85 && z < 8.85) continue;
      if (x > -1.8 && x < 1.8 && z >= 8.5 && z < 10.1) continue;
      if (isOnFootpath(x, z)) continue;

      const s = 0.68 + pseudoRand(i * 17) * 0.85;
      dummy.position.set(x, getTerrainHeight(x, z) - 0.02, z);
      dummy.rotation.set(0, pseudoRand(i * 31) * Math.PI * 2, 0);
      dummy.scale.set(1, s, 1);
      dummy.updateMatrix();
      this.grassMesh.setMatrixAt(gPlaced++, dummy.matrix);
    }
    this.totalGrassInstances = gPlaced;
    this.grassMesh.count = gPlaced;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.grassMesh);
  }

  private buildForestMist(): void {
    // Soft radial mist texture
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(208, 224, 228, 0.36)');
    grad.addColorStop(0.5, 'rgba(195, 212, 218, 0.14)');
    grad.addColorStop(1, 'rgba(185, 205, 212, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const mistTex = new THREE.CanvasTexture(canvas);
    this.mistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const planeGeo = new THREE.PlaneGeometry(26, 7.5);
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + pseudoRand(i) * 0.25;
      const dist = 20 + pseudoRand(i * 9) * 38;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist + 2;
      const mesh = new THREE.Mesh(planeGeo, this.mistMat);
      mesh.position.set(x, getTerrainHeight(x, z) + 2.8 + pseudoRand(i * 15) * 2.2, z);
      mesh.rotation.y = ang + Math.PI / 2;
      this.group.add(mesh);
      this.mistPlanes.push({
        mesh,
        baseX: x,
        baseZ: z,
        speed: 0.18 + pseudoRand(i * 21) * 0.2,
        phase: pseudoRand(i * 33) * Math.PI * 2
      });
    }
  }

  private buildWildlife(): void {
    // 1. Forest Birds (appear as rain stops)
    const birdMat = new THREE.MeshStandardMaterial({ color: '#2b241f', roughness: 0.7, side: THREE.DoubleSide });
    const bodyGeo = new THREE.ConeGeometry(0.055, 0.24, 6);
    bodyGeo.rotateX(Math.PI / 2);

    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0.06, 0.24, 0.02, -0.02, 0, 0, -0.07], 3)
    );
    wingGeo.computeVertexNormals();

    for (let i = 0; i < 16; i++) {
      const root = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, birdMat);
      const leftWing = new THREE.Mesh(wingGeo, birdMat);
      const rightWing = new THREE.Mesh(wingGeo, birdMat);
      rightWing.scale.x = -1;
      root.add(body, leftWing, rightWing);
      root.visible = false;
      this.group.add(root);

      const ang = pseudoRand(i * 13) * Math.PI * 2;
      const dist = 10 + pseudoRand(i * 27) * 24;
      this.birds.push({
        root,
        leftWing,
        rightWing,
        center: new THREE.Vector3(Math.cos(ang) * dist * 0.6, 0, Math.sin(ang) * dist * 0.6 + 6),
        radius: 9 + pseudoRand(i * 41) * 14,
        speed: 0.35 + pseudoRand(i * 53) * 0.3,
        phase: pseudoRand(i * 67) * Math.PI * 2,
        alt: 9.5 + pseudoRand(i * 79) * 8.5
      });
    }

    // 2. Colorful Butterflies around front yard flower beds
    const butterflyPalette = ['#f5c242', '#64b5f6', '#ff8a50', '#f7e7ce', '#e07a9a'];
    const bfWingGeo = new THREE.PlaneGeometry(0.075, 0.095);
    bfWingGeo.translate(0.038, 0, 0);

    for (let i = 0; i < 26; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: butterflyPalette[i % butterflyPalette.length],
        emissive: new THREE.Color(butterflyPalette[i % butterflyPalette.length]),
        emissiveIntensity: 0.18,
        roughness: 0.45,
        side: THREE.DoubleSide
      });
      const root = new THREE.Group();
      const leftWing = new THREE.Mesh(bfWingGeo, mat);
      leftWing.rotation.x = Math.PI / 2;
      const rightWing = new THREE.Mesh(bfWingGeo, mat);
      rightWing.rotation.x = Math.PI / 2;
      rightWing.scale.x = -1;
      root.add(leftWing, rightWing);
      root.visible = false;
      this.group.add(root);

      // Anchor near front garden flower beds
      const side = i % 2 === 0 ? -1 : 1;
      const ax = side * (2.3 + pseudoRand(i * 17) * 4.8);
      const az = 8.8 + pseudoRand(i * 29) * 7.5;
      this.butterflies.push({
        root,
        leftWing,
        rightWing,
        anchor: new THREE.Vector3(ax, 0.55 + pseudoRand(i * 37) * 0.65, az),
        phase: pseudoRand(i * 43) * Math.PI * 2,
        speed: 0.9 + pseudoRand(i * 59) * 0.7
      });
    }
  }

  public setQuality(quality: GraphicsQuality): void {
    const ratio = quality === 'low' ? 0.35 : quality === 'medium' ? 0.6 : quality === 'high' ? 0.85 : 1.0;
    this.grassMesh.count = Math.floor(this.totalGrassInstances * ratio);
  }

  public update(time: number, dt: number, weather: WeatherState, cameraPos: THREE.Vector3): void {
    this.windUniforms.uTime.value = time;
    this.windUniforms.uWindStrength.value = weather.windStrength;
    this.windUniforms.uWetness.value = weather.wetness;

    // Terrain & Footpath wet glossiness + rich rain-soaked soil darkening (no silver ground glare!)
    this.terrainMat.roughness = THREE.MathUtils.lerp(0.94, 0.58, weather.wetness);
    this.terrainMat.envMapIntensity = THREE.MathUtils.lerp(0.32, 0.55, weather.wetness);
    this.terrainMat.color.setRGB(
      THREE.MathUtils.lerp(1.0, 0.68, weather.wetness),
      THREE.MathUtils.lerp(1.0, 0.72, weather.wetness),
      THREE.MathUtils.lerp(1.0, 0.66, weather.wetness)
    );

    this.pathMat.roughness = THREE.MathUtils.lerp(0.82, 0.12, weather.wetness);
    this.pathMat.clearcoat = THREE.MathUtils.lerp(0.05, 0.92, weather.wetness);
    this.pathMat.envMapIntensity = THREE.MathUtils.lerp(0.5, 1.85, weather.wetness);
    this.pathMat.color.setScalar(THREE.MathUtils.lerp(1.0, 0.74, weather.wetness));

    // Puddles swell & reflect sky/sunlight
    const puddleVis = weather.puddleLevel > 0.02;
    this.puddleMat.opacity = Math.min(0.88, weather.puddleLevel * 0.92);
    this.puddleMat.roughness = THREE.MathUtils.lerp(0.02, 0.11, weather.rainIntensity * 0.7);
    for (let i = 0; i < this.puddleMeshes.length; i++) {
      const p = this.puddleMeshes[i];
      p.visible = puddleVis;
      const s = 0.35 + 0.65 * weather.puddleLevel;
      p.scale.set(s, 1, s);
    }

    // Raindrop splash ripples on puddles when raining
    const showRipples = weather.rainIntensity > 0.04 && weather.puddleLevel > 0.12;
    for (let i = 0; i < this.rippleRings.length; i++) {
      const r = this.rippleRings[i];
      r.mesh.visible = showRipples;
      if (!showRipples) continue;
      r.phase = (r.phase + dt * (0.9 + weather.rainIntensity * 1.4)) % 1.0;
      const scale = 0.4 + r.phase * 4.2;
      r.mesh.scale.setScalar(scale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity =
        (1.0 - r.phase) * 0.42 * Math.min(1, weather.rainIntensity * 1.6);
    }

    // Drifting forest mist
    this.mistMat.opacity = weather.mistOpacity * 0.52;
    for (let i = 0; i < this.mistPlanes.length; i++) {
      const m = this.mistPlanes[i];
      m.mesh.visible = weather.mistOpacity > 0.02;
      if (!m.mesh.visible) continue;
      m.mesh.position.x = m.baseX + Math.sin(time * m.speed + m.phase) * 3.5;
      m.mesh.position.z = m.baseZ + Math.cos(time * m.speed * 0.8 + m.phase) * 2.5;
      m.mesh.lookAt(cameraPos.x, m.mesh.position.y, cameraPos.z);
    }

    // Soaring Birds (After Rain & Clear Weather)
    const activeBirds = Math.round(this.birds.length * weather.birdActivity);
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.root.visible = i < activeBirds;
      if (!b.root.visible) continue;

      const ang = time * b.speed + b.phase;
      const nx = b.center.x + Math.cos(ang) * b.radius;
      const nz = b.center.z + Math.sin(ang) * b.radius;
      const ny = b.alt + Math.sin(time * 1.4 + b.phase) * 1.1;

      const aheadAng = ang + 0.05;
      const tx = b.center.x + Math.cos(aheadAng) * b.radius;
      const tz = b.center.z + Math.sin(aheadAng) * b.radius;

      b.root.position.set(nx, ny, nz);
      b.root.lookAt(tx, ny, tz);

      const flap = Math.sin(time * 11.0 + b.phase * 3.0) * 0.55;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }

    // Fluttering Butterflies around garden flowers (After Rain & Clear Weather)
    const activeBF = Math.round(this.butterflies.length * weather.butterflyActivity);
    for (let i = 0; i < this.butterflies.length; i++) {
      const bf = this.butterflies[i];
      bf.root.visible = i < activeBF;
      if (!bf.root.visible) continue;

      const t = time * bf.speed + bf.phase;
      const bx = bf.anchor.x + Math.sin(t * 1.3) * 0.95 + Math.cos(t * 2.7) * 0.35;
      const bz = bf.anchor.z + Math.cos(t * 1.1) * 0.95 + Math.sin(t * 2.3) * 0.35;
      const by = bf.anchor.y + Math.sin(t * 3.4) * 0.24;

      bf.root.position.set(bx, by, bz);
      bf.root.rotation.y = Math.atan2(Math.cos(t * 1.3), -Math.sin(t * 1.1));

      const wingAngle = Math.sin(time * 24.0 + bf.phase * 5.0) * 0.95;
      bf.leftWing.rotation.y = wingAngle;
      bf.rightWing.rotation.y = -wingAngle;
    }
  }
}
