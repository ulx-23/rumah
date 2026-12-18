import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { CollisionWorld } from './CollisionWorld';
import { FlowerSystem } from './FlowerSystem';
import { Interactable, SeatTarget } from '../types';

export class CabinInterior {
  public group = new THREE.Group();
  public interactables: Interactable[] = [];

  // Interactive states exposed to Audio & Weather
  public isFireplaceOn = true;
  public isTVOn = false;
  public readonly fireplaceWorldPos = new THREE.Vector3(-6.35, 0.95, -0.5);
  public readonly tvWorldPos = new THREE.Vector3(-3.55, 1.48, -5.06);

  // Fireplace animated elements
  private fireUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 1.0 }
  };
  private fireLight!: THREE.SpotLight;
  private fireSecondaryLight!: THREE.PointLight;
  private fireFlameGroup!: THREE.Group;
  private emberMat!: THREE.MeshStandardMaterial;
  private hearthSparks: Array<{ mesh: THREE.Mesh; phase: number; speed: number; ox: number; oz: number }> = [];
  private chimneySmokePuffs: Array<{ mesh: THREE.Mesh; phase: number; speed: number }> = [];

  // TV elements
  private tvScreenMat!: THREE.MeshStandardMaterial;
  private tvGlowLight!: THREE.PointLight;

  // Materials
  private oakMat!: THREE.MeshStandardMaterial;
  private walnutMat!: THREE.MeshStandardMaterial;
  private stoneMat!: THREE.MeshStandardMaterial;
  private sofaFabricMat!: THREE.MeshStandardMaterial;
  private bedFabricMat!: THREE.MeshStandardMaterial;
  private rugMat!: THREE.MeshStandardMaterial;
  private ironMat!: THREE.MeshStandardMaterial;
  private chromeMat!: THREE.MeshPhysicalMaterial;
  private brassMat!: THREE.MeshStandardMaterial;
  private porcelainMat!: THREE.MeshPhysicalMaterial;
  private glassClearMat!: THREE.MeshPhysicalMaterial;

  constructor(
    private textures: ProceduralTextureLibrary,
    private collision: CollisionWorld,
    private flowers: FlowerSystem,
    private callbacks: {
      onPlaySwitchSound: (pos: THREE.Vector3) => void;
      onFireplaceToggle: (isOn: boolean) => void;
      onTVToggle: (isOn: boolean) => void;
      onSit: (seat: SeatTarget) => void;
    }
  ) {
    this.initMaterials();
    this.buildFireplaceAndChimneySmoke();
    this.buildLivingRoom();
    this.buildKitchenAndDining();
    this.buildBathroom();
    this.buildMasterBedroom();
    this.buildSecondFloorReadingLounge();
  }

  private initMaterials(): void {
    this.oakMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodFurniture.map,
      normalMap: this.textures.woodFurniture.normalMap,
      roughnessMap: this.textures.woodFurniture.roughnessMap,
      roughness: 0.36
    });

    this.walnutMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodBeam.map,
      normalMap: this.textures.woodBeam.normalMap,
      roughnessMap: this.textures.woodBeam.roughnessMap,
      roughness: 0.48
    });

    this.stoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMasonry.map,
      normalMap: this.textures.stoneMasonry.normalMap,
      roughnessMap: this.textures.stoneMasonry.roughnessMap,
      roughness: 0.84
    });

    this.sofaFabricMat = new THREE.MeshStandardMaterial({
      map: this.textures.fabricSofa.map,
      normalMap: this.textures.fabricSofa.normalMap,
      roughnessMap: this.textures.fabricSofa.roughnessMap,
      roughness: 0.88
    });

    this.bedFabricMat = new THREE.MeshStandardMaterial({
      map: this.textures.fabricBed.map,
      normalMap: this.textures.fabricBed.normalMap,
      roughnessMap: this.textures.fabricBed.roughnessMap,
      roughness: 0.85
    });

    this.rugMat = new THREE.MeshStandardMaterial({
      map: this.textures.rugPattern.map,
      normalMap: this.textures.rugPattern.normalMap,
      roughnessMap: this.textures.rugPattern.roughnessMap,
      roughness: 0.92
    });

    this.ironMat = new THREE.MeshStandardMaterial({
      color: '#1e1d1c',
      roughness: 0.42,
      metalness: 0.82
    });

    this.chromeMat = new THREE.MeshPhysicalMaterial({
      color: '#e4e9ec',
      roughness: 0.12,
      metalness: 0.94,
      clearcoat: 0.6,
      envMapIntensity: 1.8
    });

    this.brassMat = new THREE.MeshStandardMaterial({
      color: '#cfa056',
      roughness: 0.25,
      metalness: 0.88
    });

    this.porcelainMat = new THREE.MeshPhysicalMaterial({
      color: '#f6f5f0',
      roughness: 0.1,
      metalness: 0.02,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08
    });

    this.glassClearMat = new THREE.MeshPhysicalMaterial({
      color: '#e4f3f7',
      roughness: 0.05,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1.0,
      envMapIntensity: 1.9,
      side: THREE.DoubleSide
    });
  }

  private box(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    cast = true
  ): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  // ============================================================================
  // 1. REALISTIC STONE FIREPLACE, GLSL FIRE SHADER, LOGS & CHIMNEY SMOKE
  // ============================================================================
  private buildFireplaceAndChimneySmoke(): void {
    const floorY = 0.32;
    const fpGroup = new THREE.Group();
    this.group.add(fpGroup);

    // Raised stone hearth plinth (X: -6.89..-5.78, Z: -1.65..+0.65, Y: 0.32..0.48)
    this.box(fpGroup, 1.12, 0.16, 2.3, -6.33, floorY + 0.08, -0.5, this.stoneMat);

    // Left & right stone fireplace pillars framing firebox (Z: -1.60..-1.05 and +0.05..+0.60)
    this.box(fpGroup, 0.84, 1.24, 0.55, -6.47, floorY + 0.78, -1.325, this.stoneMat);
    this.box(fpGroup, 0.84, 1.24, 0.55, -6.47, floorY + 0.78, 0.325, this.stoneMat);

    // Dark firebrick back wall of firebox
    const firebrickMat = new THREE.MeshStandardMaterial({ color: '#1b1614', roughness: 0.95 });
    this.box(fpGroup, 0.22, 1.24, 1.12, -6.78, floorY + 0.78, -0.5, firebrickMat);

    // Upper stone chimney breast rising from firebox lintel (Y = 1.72) to ceiling (Y = 3.72)
    this.box(fpGroup, 0.84, 2.0, 2.2, -6.47, 2.72, -0.5, this.stoneMat);

    // Thick solid walnut mantelpiece beam at Y = 1.74
    this.box(fpGroup, 0.98, 0.12, 2.38, -6.41, 1.74, -0.5, this.walnutMat);

    // Second-floor exposed stone chimney breast behind bed headboard (Y: 3.92..7.85)
    this.box(fpGroup, 0.22, 3.9, 1.75, -6.78, 5.87, -0.35, this.stoneMat);

    this.collision.addBox('fireplace_hearth', -6.9, -5.85, 0.32, 3.7, -1.65, 0.65);

    // Iron grate & split burning logs inside firebox (centered at X = -6.40, Y = 0.52, Z = -0.50)
    const barkMat = new THREE.MeshStandardMaterial({
      map: this.textures.treeBark.map,
      normalMap: this.textures.treeBark.normalMap,
      roughness: 0.9
    });

    this.emberMat = new THREE.MeshStandardMaterial({
      color: '#2a1208',
      emissive: new THREE.Color('#ff4d0a'),
      emissiveIntensity: 2.4,
      roughness: 0.85
    });

    const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.07, 12), this.emberMat);
    emberBed.scale.set(0.75, 1, 1.25);
    emberBed.position.set(-6.4, 0.51, -0.5);
    fpGroup.add(emberBed);

    const logPos: Array<[number, number, number, number, number]> = [
      [-6.42, 0.56, -0.66, 0.15, Math.PI / 2],
      [-6.36, 0.56, -0.34, -0.18, Math.PI / 2],
      [-6.4, 0.63, -0.5, 0.05, 0.22]
    ];
    logPos.forEach(([lx, ly, lz, rz, rx]) => {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.68, 10), barkMat);
      log.position.set(lx, ly, lz);
      log.rotation.set(rx, 0.2, rz);
      fpGroup.add(log);
    });

    // Animated Procedural GLSL Shader Fire Flames!
    const fireShaderMat = new THREE.ShaderMaterial({
      uniforms: this.fireUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float sway = sin(uTime * 5.2 + pos.y * 7.5 + pos.z * 4.0) * 0.045 * uv.y;
          pos.x += sway;
          pos.z += cos(uTime * 4.3 + pos.y * 6.0) * 0.035 * uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uIntensity;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 uv = vUv;
          float xCenter = abs(uv.x - 0.5) * 2.0;
          float taper = 1.0 - smoothstep(0.0, 1.0 - uv.y * 0.72, xCenter);

          float n = fbm(vec2(uv.x * 4.2, uv.y * 3.6 - uTime * 3.2));
          float n2 = fbm(vec2(uv.x * 8.0 + 2.1, uv.y * 6.5 - uTime * 4.8));
          float flame = taper * (1.18 - uv.y) * (0.55 + 0.85 * n + 0.35 * n2);
          flame = smoothstep(0.24, 0.95, flame) * uIntensity;

          vec3 colOuter = vec3(0.95, 0.24, 0.02);
          vec3 colMid = vec3(1.0, 0.58, 0.08);
          vec3 colCore = vec3(1.0, 0.93, 0.65);

          vec3 col = mix(colOuter, colMid, smoothstep(0.2, 0.65, flame));
          col = mix(col, colCore, smoothstep(0.65, 0.98, flame) * (1.0 - uv.y * 0.65));

          gl_FragColor = vec4(col * flame * 1.35, flame * 0.92);
        }
      `
    });

    this.fireFlameGroup = new THREE.Group();
    this.fireFlameGroup.position.set(-6.38, 0.84, -0.5);
    fpGroup.add(this.fireFlameGroup);

    const flameGeo = new THREE.PlaneGeometry(0.68, 0.66, 6, 10);
    [0, Math.PI / 3, -Math.PI / 3, Math.PI / 2].forEach((ry, i) => {
      const m = new THREE.Mesh(flameGeo, fireShaderMat);
      m.rotation.y = ry;
      m.position.z = (i - 1.5) * 0.07;
      this.fireFlameGroup.add(m);
    });

    // Rising glowing ember sparks & heat wisps inside firebox
    const sparkGeo = new THREE.SphereGeometry(0.012, 5, 5);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ff9d3b',
      transparent: true,
      opacity: 0.85
    });
    for (let i = 0; i < 14; i++) {
      const sm = new THREE.Mesh(sparkGeo, sparkMat.clone());
      fpGroup.add(sm);
      this.hearthSparks.push({
        mesh: sm,
        phase: (i / 14),
        speed: 0.55 + (i % 4) * 0.16,
        ox: -6.38 + ((i % 3) - 1) * 0.1,
        oz: -0.5 + (((i * 7) % 5) - 2) * 0.11
      });
    }

    // Warm Dancing Orange Firelight: 1-pass SpotLight shadow (replaces expensive 6-face PointLight cubemap!)
    this.fireLight = new THREE.SpotLight('#ff7b29', 10.5, 13.5, Math.PI * 0.45, 0.88, 1.45);
    this.fireLight.position.set(-6.22, 1.05, -0.5);
    this.fireLight.target.position.set(-2.2, 0.78, -0.5);
    this.fireLight.castShadow = true;
    this.fireLight.shadow.bias = -0.0012;
    this.fireLight.shadow.camera.near = 0.35;
    this.fireLight.shadow.camera.far = 12.5;
    this.fireLight.shadow.mapSize.set(512, 512);
    this.group.add(this.fireLight, this.fireLight.target);

    this.fireSecondaryLight = new THREE.PointLight('#ff953d', 4.2, 9.5, 1.65);
    this.fireSecondaryLight.position.set(-5.75, 1.25, -0.5);
    this.group.add(this.fireSecondaryLight);

    // Exterior Chimney Smoke Puffs drifting above the roof flue (X = -7.42, Y = 10.95, Z = -0.50)
    const smokeGeo = new THREE.IcosahedronGeometry(0.24, 1);
    for (let i = 0; i < 14; i++) {
      const sMat = new THREE.MeshStandardMaterial({
        color: '#cfd6d9',
        roughness: 1.0,
        transparent: true,
        opacity: 0.28,
        depthWrite: false
      });
      const puff = new THREE.Mesh(smokeGeo, sMat);
      this.group.add(puff);
      this.chimneySmokePuffs.push({
        mesh: puff,
        phase: i / 14,
        speed: 0.22 + (i % 3) * 0.04
      });
    }

    // Stacked Firewood Rack & Wrought-Iron Tools beside Fireplace (X = -6.48, Z = +1.22, floorY = 0.32)
    const rackGroup = new THREE.Group();
    rackGroup.position.set(-6.48, floorY, 1.22);
    this.box(rackGroup, 0.42, 0.04, 0.72, 0, 0.02, 0, this.ironMat);
    this.box(rackGroup, 0.42, 0.62, 0.04, 0, 0.33, -0.34, this.ironMat);
    this.box(rackGroup, 0.42, 0.62, 0.04, 0, 0.33, 0.34, this.ironMat);

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.44, 9), barkMat);
        log.rotation.z = Math.PI / 2;
        log.position.set(0, 0.11 + row * 0.13, -0.2 + col * 0.2 + (row % 2) * 0.04);
        log.castShadow = true;
        rackGroup.add(log);
      }
    }
    // Iron fireplace poker stand
    this.box(rackGroup, 0.16, 0.03, 0.16, 0.05, 0.015, 0.54, this.ironMat);
    this.box(rackGroup, 0.025, 0.72, 0.025, 0.05, 0.37, 0.54, this.ironMat);
    this.group.add(rackGroup);
    this.collision.addCenteredBox('firewood_rack', -6.48, floorY + 0.35, 1.28, 0.5, 0.7, 1.1);

    // Interactive Fireplace Toggle [E]
    const fpHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.35, 1.4),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    fpHitbox.position.set(-6.35, 1.0, -0.5);
    this.group.add(fpHitbox);

    this.interactables.push({
      id: 'fireplace_toggle',
      meshes: [fpHitbox, emberBed],
      position: this.fireplaceWorldPos.clone(),
      maxDistance: 3.0,
      getLabel: () => (this.isFireplaceOn ? 'Matikan Perapian' : 'Nyalakan Perapian'),
      onInteract: () => {
        this.isFireplaceOn = !this.isFireplaceOn;
        this.fireFlameGroup.visible = this.isFireplaceOn;
        if (!this.isFireplaceOn) {
          this.fireLight.intensity = 0;
          this.fireSecondaryLight.intensity = 0;
          this.emberMat.emissiveIntensity = 0.08;
        } else {
          this.emberMat.emissiveIntensity = 2.4;
        }
        this.callbacks.onFireplaceToggle(this.isFireplaceOn);
      }
    });
  }

  // ============================================================================
  // 2. LIVING ROOM (Sofa, Coffee Table, TV & Console, Rug, Lamp, Bookshelf, Art, Plants)
  // ============================================================================
  private buildLivingRoom(): void {
    const floorY = 0.32;

    // 1. Soft Woven Area Rug (Karpet Lembut — grounded at y = 0.324)
    const rug = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.014, 4.3), this.rugMat);
    rug.position.set(-3.55, floorY + 0.007, -0.45);
    rug.receiveShadow = true;
    this.group.add(rug);

    // 2. Large Comfortable 3-Seater Sofa (Sofa Besar — facing North -Z toward TV & Fireplace)
    const sofaX = -3.55;
    const sofaZ = 1.42;
    const sofa = new THREE.Group();
    sofa.position.set(sofaX, floorY, sofaZ);

    // Walnut timber legs & plinth frame (legs strictly touch local y = 0!)
    [
      [-1.24, -0.42],
      [1.24, -0.42],
      [-1.24, 0.42],
      [1.24, 0.42]
    ].forEach(([lx, lz]) => {
      this.box(sofa, 0.07, 0.14, 0.07, lx, 0.07, lz, this.walnutMat);
    });
    this.box(sofa, 2.64, 0.14, 0.98, 0, 0.19, 0, this.walnutMat);
    // Upholstered back & armrests
    this.box(sofa, 2.64, 0.62, 0.2, 0, 0.56, 0.39, this.sofaFabricMat);
    this.box(sofa, 0.22, 0.46, 0.98, -1.21, 0.48, 0, this.sofaFabricMat);
    this.box(sofa, 0.22, 0.46, 0.98, 1.21, 0.48, 0, this.sofaFabricMat);

    // 3 plush seat cushions & 3 plush back pillows
    [-0.74, 0, 0.74].forEach((cx) => {
      this.box(sofa, 0.71, 0.16, 0.76, cx, 0.34, -0.06, this.sofaFabricMat);
      const backPillow = this.box(sofa, 0.7, 0.42, 0.16, cx, 0.61, 0.23, this.sofaFabricMat);
      backPillow.rotation.x = 0.12;
    });

    // Warm terracotta & forest-green accent throw pillows
    const terraMat = new THREE.MeshStandardMaterial({ color: '#b35c3e', roughness: 0.86 });
    const sageMat = new THREE.MeshStandardMaterial({ color: '#4d6652', roughness: 0.86 });
    const p1 = this.box(sofa, 0.34, 0.32, 0.12, -0.94, 0.56, 0.12, terraMat);
    p1.rotation.set(0.15, 0.35, 0.1);
    const p2 = this.box(sofa, 0.34, 0.32, 0.12, 0.94, 0.56, 0.12, sageMat);
    p2.rotation.set(0.15, -0.35, -0.1);

    this.group.add(sofa);
    this.collision.addCenteredBox('living_sofa', sofaX, floorY + 0.45, sofaZ, 2.66, 0.9, 1.02);

    this.interactables.push({
      id: 'sit_living_sofa',
      meshes: [sofa],
      position: new THREE.Vector3(sofaX, floorY + 0.55, sofaZ),
      maxDistance: 2.65,
      getLabel: () => 'Duduk di Sofa Ruang Tamu',
      onInteract: () =>
        this.callbacks.onSit({
          seatPos: new THREE.Vector3(sofaX, floorY + 1.18, sofaZ - 0.05),
          lookYaw: 0.26, // slightly angled toward both TV & glowing Fireplace!
          lookPitch: -0.04,
          exitPos: new THREE.Vector3(sofaX + 1.65, floorY, sofaZ - 0.45),
          label: 'Sofa Ruang Tamu'
        })
    });

    // 3. Cozy Fireside Armchair at X = -5.28, Z = -2.18
    const armChair = new THREE.Group();
    armChair.position.set(-5.28, floorY, -2.18);
    armChair.rotation.y = -0.68;
    this.box(armChair, 0.86, 0.16, 0.84, 0, 0.2, 0, this.walnutMat);
    this.box(armChair, 0.7, 0.15, 0.72, 0, 0.35, 0.04, this.sofaFabricMat);
    this.box(armChair, 0.86, 0.54, 0.18, 0, 0.55, -0.33, this.sofaFabricMat);
    this.box(armChair, 0.14, 0.42, 0.84, -0.36, 0.46, 0, this.sofaFabricMat);
    this.box(armChair, 0.14, 0.42, 0.84, 0.36, 0.46, 0, this.sofaFabricMat);
    [[-0.36, -0.35], [0.36, -0.35], [-0.36, 0.35], [0.36, 0.35]].forEach(([lx, lz]) => {
      this.box(armChair, 0.06, 0.14, 0.06, lx, 0.07, lz, this.walnutMat);
    });
    this.group.add(armChair);
    this.collision.addCenteredBox('fireside_armchair', -5.28, floorY + 0.45, -2.18, 0.9, 0.9, 0.9);

    this.interactables.push({
      id: 'sit_fireside_chair',
      meshes: [armChair],
      position: new THREE.Vector3(-5.28, floorY + 0.5, -2.18),
      maxDistance: 2.5,
      getLabel: () => 'Duduk di Kursi Dekat Perapian',
      onInteract: () =>
        this.callbacks.onSit({
          seatPos: new THREE.Vector3(-5.28, floorY + 1.16, -2.18),
          lookYaw: Math.PI + 0.68,
          lookPitch: -0.05,
          exitPos: new THREE.Vector3(-4.55, floorY, -1.55),
          label: 'Kursi Perapian'
        })
    });

    // 4. Solid Wood Coffee Table (Meja Kayu — X = -3.55, Z = -0.28, top strictly at y = 0.77)
    const ctX = -3.55;
    const ctZ = -0.28;
    const ctTopY = floorY + 0.45; // 0.77
    const cTable = new THREE.Group();
    cTable.position.set(ctX, floorY, ctZ);
    this.box(cTable, 1.46, 0.055, 0.78, 0, 0.4225, 0, this.oakMat);
    this.box(cTable, 1.28, 0.03, 0.62, 0, 0.15, 0, this.walnutMat);
    [[-0.64, -0.32], [0.64, -0.32], [-0.64, 0.32], [0.64, 0.32]].forEach(([lx, lz]) => {
      this.box(cTable, 0.065, 0.41, 0.065, lx, 0.205, lz, this.walnutMat);
    });
    // Hardcover art book & warm ceramic mugs resting flush on table top (local y = 0.45)
    this.box(cTable, 0.28, 0.035, 0.21, -0.42, 0.4675, 0.08, terraMat);
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.09, 14), this.porcelainMat);
    mug.position.set(0.42, 0.495, 0.14);
    cTable.add(mug);
    this.group.add(cTable);
    this.collision.addCenteredBox('coffee_table', ctX, floorY + 0.25, ctZ, 1.48, 0.5, 0.8);

    // Living Room Flower Vase (White Lilies & Red Roses) resting flush at y = 0.77!
    const livingVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_living_room',
      title: 'Vas Bunga Lili Putih & Mawar',
      description: 'Rangkaian lili putih dan mawar merah segar dalam vas keramik di meja ruang tamu.',
      vaseColor: '#e6dfd3',
      flowers: [
        { species: 'white_lily', color: '#fcfaf2' },
        { species: 'white_lily', color: '#f7f4e9' },
        { species: 'rose', color: '#c92a3e' },
        { species: 'rose', color: '#e56b81' },
        { species: 'tulip', color: '#f4c430' }
      ],
      worldPosition: new THREE.Vector3(ctX + 0.05, ctTopY, ctZ - 0.04),
      scale: 1.05
    });
    this.group.add(livingVase);

    // 5. Wooden TV Console (Rak Televisi) & Widescreen Television (Televisi Layar Lebar)
    // Placed flush against North Living Room Wall (wall inner face is Z = -5.39)
    const tvX = -3.55;
    const tvZ = -5.06;
    const tvUnit = new THREE.Group();
    tvUnit.position.set(tvX, floorY, tvZ);

    this.box(tvUnit, 2.16, 0.46, 0.48, 0, 0.34, 0, this.oakMat);
    [[-0.96, -0.18], [0.96, -0.18], [-0.96, 0.18], [0.96, 0.18]].forEach(([lx, lz]) => {
      this.box(tvUnit, 0.055, 0.12, 0.055, lx, 0.06, lz, this.walnutMat);
    });
    // Slatted console cabinet fronts
    [-0.68, 0, 0.68].forEach((dx) => {
      this.box(tvUnit, 0.64, 0.36, 0.02, dx, 0.34, 0.245, this.walnutMat);
    });

    // Widescreen 65" TV Frame + Stand (top of console is local y = 0.57 -> world 0.89)
    this.box(tvUnit, 0.44, 0.025, 0.24, 0, 0.5825, 0, this.ironMat);
    this.box(tvUnit, 0.1, 0.22, 0.06, 0, 0.69, -0.04, this.ironMat);
    const bezel = this.box(tvUnit, 1.56, 0.9, 0.045, 0, 1.18, 0, this.ironMat);

    this.tvScreenMat = new THREE.MeshStandardMaterial({
      map: this.textures.tvTexture,
      emissiveMap: this.textures.tvTexture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughness: 0.12,
      metalness: 0.15
    });
    const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.49, 0.83), this.tvScreenMat);
    tvScreen.position.set(0, 1.18, 0.026);
    tvUnit.add(tvScreen);

    this.group.add(tvUnit);
    this.collision.addCenteredBox('tv_console', tvX, floorY + 0.6, tvZ, 2.2, 1.2, 0.54);

    this.tvGlowLight = new THREE.PointLight('#8ac6d1', 0, 5.5, 1.8);
    this.tvGlowLight.position.set(tvX, floorY + 1.2, tvZ + 0.55);
    this.group.add(this.tvGlowLight);

    this.interactables.push({
      id: 'tv_toggle',
      meshes: [bezel, tvScreen],
      position: this.tvWorldPos.clone(),
      maxDistance: 3.2,
      getLabel: () => (this.isTVOn ? 'Matikan Televisi' : 'Nyalakan Televisi'),
      onInteract: () => {
        this.isTVOn = !this.isTVOn;
        this.tvScreenMat.emissiveIntensity = this.isTVOn ? 1.15 : 0.0;
        this.tvGlowLight.intensity = this.isTVOn ? 1.8 : 0.0;
        this.textures.updateTVScreen(performance.now() * 0.001, this.isTVOn);
        this.callbacks.onTVToggle(this.isTVOn);
      }
    });

    // 6. Living Room Bookshelf (Rak Buku — X = -1.65, Z = -5.14, flush against Z = -5.39)
    this.buildPopulatedBookshelf(-1.65, floorY, -5.14, 0, 'living_bookshelf');

    // 7. Standing Floor Lamp (Lampu Berdiri — X = -1.85, Z = +1.48, floorY = 0.32)
    this.buildInteractiveLamp({
      id: 'lamp_living_floor',
      label: 'Lampu Berdiri Ruang Tamu',
      x: -1.85,
      y: floorY,
      z: 1.48,
      height: 1.65,
      shadeRadius: 0.24,
      initialOn: true,
      lightIntensity: 3.6,
      lightRange: 8.5
    });

    // 8. Framed Wall Paintings (Lukisan Dinding — mounted strictly flush on wall surfaces!)
    this.buildFramedPainting(
      'mountain_lake',
      1.15,
      0.76,
      new THREE.Vector3(-6.02, 2.52, -0.5),
      Math.PI / 2
    );
    this.buildFramedPainting(
      'misty_pines',
      1.25,
      0.84,
      new THREE.Vector3(0.71, 1.92, -1.85),
      -Math.PI / 2
    );

    // 9. Indoor Potted Plants (Tanaman Hias dalam Pot — strictly grounded at y = 0.32!)
    this.buildPottedPlant(-5.95, floorY, -4.82, 1.1);
    this.buildPottedPlant(-1.18, floorY, 4.82, 0.95);
    this.buildPottedPlant(6.32, floorY, 4.82, 1.05);
  }

  // ============================================================================
  // 3. KITCHEN & DINING ROOM (Cabinets, Stove, Fridge, Sink, Utensils, Table & Chairs)
  // ============================================================================
  private buildKitchenAndDining(): void {
    const floorY = 0.32;
    const counterMat = new THREE.MeshPhysicalMaterial({
      color: '#dedad2',
      roughness: 0.18,
      clearcoat: 0.7,
      clearcoatRoughness: 0.12
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: '#2c3033',
      roughness: 0.28,
      metalness: 0.78
    });

    // 1. Tall Refrigerator (Kulkas — X = 4.46, Z = -1.84, away from bathroom door X: 2.85..3.90)
    const fridge = new THREE.Group();
    fridge.position.set(4.46, floorY, -1.84);
    this.box(fridge, 0.82, 1.94, 0.72, 0, 0.97, 0, darkMetal);
    // Upper & lower fridge doors + chrome handles
    this.box(fridge, 0.79, 1.12, 0.03, 0, 1.38, 0.37, this.chromeMat);
    this.box(fridge, 0.79, 0.76, 0.03, 0, 0.41, 0.37, this.chromeMat);
    this.box(fridge, 0.025, 0.42, 0.04, -0.31, 1.32, 0.4, darkMetal);
    this.box(fridge, 0.025, 0.34, 0.04, -0.31, 0.52, 0.4, darkMetal);
    this.group.add(fridge);
    this.collision.addCenteredBox('kitchen_fridge', 4.46, floorY + 0.97, -1.84, 0.84, 1.94, 0.76);

    // 2. North Base Counter & Storage Cabinets (X: 4.90..6.88 -> width 1.98, center X = 5.89, Z = -1.88)
    const counterH = 0.88;
    const counterTopY = floorY + 0.92; // 1.24 exact countertop height!
    this.box(this.group, 1.98, counterH, 0.66, 5.89, floorY + counterH * 0.5, -1.88, this.oakMat);
    this.box(this.group, 2.0, 0.04, 0.7, 5.89, floorY + 0.9, -1.88, counterMat);
    this.collision.addBox('kitchen_counter_n', 4.9, 6.89, floorY, counterTopY + 0.1, -2.22, -1.52);

    // Cabinet door panels & brass pulls
    [5.18, 6.18].forEach((cx) => {
      this.box(this.group, 0.46, 0.72, 0.02, cx, floorY + 0.44, -1.54, this.walnutMat);
      this.box(this.group, 0.1, 0.02, 0.03, cx, floorY + 0.72, -1.52, this.brassMat);
    });

    // 3. Stove / Cooktop & Oven (Kompor — centered at X = 5.68, Z = -1.88)
    this.box(this.group, 0.68, 0.62, 0.03, 5.68, floorY + 0.42, -1.53, darkMetal); // Oven door
    this.box(this.group, 0.52, 0.36, 0.035, 5.68, floorY + 0.42, -1.525, this.glassClearMat);
    this.box(this.group, 0.66, 0.022, 0.56, 5.68, counterTopY + 0.011, -1.88, darkMetal); // Cooktop
    // 4 burners + copper pot & kettle
    [[-0.16, -0.13], [0.16, -0.13], [-0.16, 0.13], [0.16, 0.13]].forEach(([bx, bz]) => {
      const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.015, 14), this.ironMat);
      burner.position.set(5.68 + bx, counterTopY + 0.026, -1.88 + bz);
      this.group.add(burner);
    });
    const potMat = new THREE.MeshStandardMaterial({ color: '#b86b43', roughness: 0.25, metalness: 0.85 });
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.13, 16), potMat);
    pot.position.set(5.52, counterTopY + 0.095, -1.75);
    pot.castShadow = true;
    this.group.add(pot);

    // Range Hood & Overhead Kitchen Cabinets (Lemari Penyimpanan Atas — Z = -2.00)
    this.box(this.group, 0.7, 0.12, 0.5, 5.68, 2.24, -1.96, this.chromeMat);
    this.box(this.group, 0.26, 0.78, 0.24, 5.68, 2.69, -2.08, this.chromeMat);
    this.box(this.group, 0.52, 0.76, 0.36, 5.12, 2.58, -2.04, this.oakMat);
    this.box(this.group, 0.68, 0.76, 0.36, 6.4, 2.58, -2.04, this.oakMat);

    // 4. East Kitchen Wing & Sink (Wastafel — X = 6.55, Z: -1.54..+1.75)
    this.box(this.group, 0.66, counterH, 3.28, 6.55, floorY + counterH * 0.5, 0.1, this.oakMat);
    // Split countertop around recessed sink basin at Z = 0.25
    this.box(this.group, 0.7, 0.04, 1.48, 6.55, floorY + 0.9, -0.82, counterMat);
    this.box(this.group, 0.7, 0.04, 1.18, 6.55, floorY + 0.9, 1.15, counterMat);
    this.collision.addBox('kitchen_counter_e', 6.18, 6.89, floorY, counterTopY + 0.1, -1.55, 1.76);

    // Stainless Sink Rim & High-Arc Gooseneck Chrome Faucet at X = 6.55, Z = 0.24
    this.box(this.group, 0.52, 0.03, 0.66, 6.55, floorY + 0.905, 0.24, this.chromeMat);
    this.box(this.group, 0.42, 0.02, 0.54, 6.55, floorY + 0.78, 0.24, darkMetal);
    const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.26, 10), this.chromeMat);
    faucetStem.position.set(6.76, counterTopY + 0.13, 0.24);
    const faucetSpout = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.014, 8, 16, Math.PI), this.chromeMat);
    faucetSpout.rotation.y = Math.PI / 2;
    faucetSpout.position.set(6.68, counterTopY + 0.25, 0.24);
    this.group.add(faucetStem, faucetSpout);

    // 5. Kitchenware, Cutting Board, Knife Block, Stacked Plates & Glasses (grounded strictly at y = counterTopY!)
    // Cutting board & knife block
    this.box(this.group, 0.32, 0.022, 0.42, 6.52, counterTopY + 0.011, -0.78, this.walnutMat);
    const knifeBlock = this.box(this.group, 0.12, 0.2, 0.16, 6.68, counterTopY + 0.1, -1.25, this.oakMat);
    knifeBlock.rotation.z = 0.18;
    // Stacked ceramic plates & translucent glasses on East counter (Z = 1.1..1.5)
    for (let p = 0; p < 4; p++) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.018, 18), this.porcelainMat);
      plate.position.set(6.52, counterTopY + 0.01 + p * 0.02, 1.05);
      this.group.add(plate);
    }
    for (let g = 0; g < 3; g++) {
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.11, 14), this.glassClearMat);
      glass.position.set(6.48 + (g % 2) * 0.1, counterTopY + 0.055, 1.38 + g * 0.09);
      this.group.add(glass);
    }
    // Espresso / Coffee maker
    this.box(this.group, 0.22, 0.3, 0.24, 6.32, counterTopY + 0.15, -1.85, darkMetal);

    // 6. Dining Table & 6 Chairs (Meja Makan & Kursi Makan — X = 4.35, Z = 3.25, floorY = 0.32)
    const dtX = 4.35;
    const dtZ = 3.25;
    const dtTopY = floorY + 0.76; // 1.08 exact table surface!
    const dTable = new THREE.Group();
    dTable.position.set(dtX, floorY, dtZ);
    this.box(dTable, 1.92, 0.055, 0.96, 0, 0.7325, 0, this.oakMat);
    [[-0.84, -0.38], [0.84, -0.38], [-0.84, 0.38], [0.84, 0.38]].forEach(([lx, lz]) => {
      this.box(dTable, 0.075, 0.71, 0.075, lx, 0.355, lz, this.walnutMat);
    });
    this.group.add(dTable);
    this.collision.addCenteredBox('dining_table', dtX, floorY + 0.4, dtZ, 1.96, 0.8, 1.0);

    // Plates & Glasses set neatly on Dining Table (strictly at y = dtTopY!)
    const seatSettings: Array<[number, number]> = [
      [-0.48, -0.28],
      [0.48, -0.28],
      [-0.48, 0.28],
      [0.48, 0.28]
    ];
    seatSettings.forEach(([sx, sz]) => {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.095, 0.016, 18), this.porcelainMat);
      plate.position.set(dtX + sx, dtTopY + 0.008, dtZ + sz);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.105, 14), this.glassClearMat);
      cup.position.set(dtX + sx + 0.17, dtTopY + 0.0525, dtZ + sz * 0.75);
      this.group.add(plate, cup);
    });

    // Dining Table Centerpiece Flower Vase (Sunflowers & Tulips — resting flush at y = dtTopY!)
    const diningVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_dining_table',
      title: 'Vas Bunga Matahari & Tulip Meja Makan',
      description: 'Bunga matahari keemasan dan tulip segar di tengah meja makan kayu.',
      vaseColor: '#c87f55',
      flowers: [
        { species: 'sunflower', color: '#f5b718' },
        { species: 'sunflower', color: '#eba414' },
        { species: 'tulip', color: '#e85a4f' },
        { species: 'tulip', color: '#f4c430' },
        { species: 'white_lily', color: '#fbf9f2' }
      ],
      worldPosition: new THREE.Vector3(dtX, dtTopY, dtZ),
      scale: 1.0
    });
    this.group.add(diningVase);

    // 6 Solid Wood Dining Chairs tucked neatly around table (batched per material -> 3 draw calls per chair instead of 9!)
    const chairWalnutParts: THREE.BufferGeometry[] = [];
    [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([lx, lz]) => {
      const leg = new THREE.BoxGeometry(0.045, 0.44, 0.045);
      leg.translate(lx, 0.22, lz);
      chairWalnutParts.push(leg);
    });
    [-0.2, 0.2].forEach((lx) => {
      const post = new THREE.BoxGeometry(0.045, 0.48, 0.045);
      post.translate(lx, 0.7, -0.2);
      chairWalnutParts.push(post);
    });
    const chairWalnutGeo = BufferGeometryUtils.mergeGeometries(chairWalnutParts, false);
    chairWalnutParts.forEach((g) => g.dispose());

    const chairOakParts: THREE.BufferGeometry[] = [];
    const cSeat = new THREE.BoxGeometry(0.46, 0.04, 0.46);
    cSeat.translate(0, 0.45, 0);
    const cBack1 = new THREE.BoxGeometry(0.42, 0.18, 0.03);
    cBack1.translate(0, 0.82, -0.2);
    const cBack2 = new THREE.BoxGeometry(0.38, 0.08, 0.025);
    cBack2.translate(0, 0.62, -0.2);
    chairOakParts.push(cSeat, cBack1, cBack2);
    const chairOakGeo = BufferGeometryUtils.mergeGeometries(chairOakParts, false);
    chairOakParts.forEach((g) => g.dispose());

    const chairPadGeo = new THREE.BoxGeometry(0.42, 0.035, 0.42);
    chairPadGeo.translate(0, 0.485, 0);

    const buildDiningChair = (cx: number, cz: number, rotY: number, idx: number) => {
      const ch = new THREE.Group();
      ch.position.set(cx, floorY, cz);
      ch.rotation.y = rotY;
      const mWalnut = new THREE.Mesh(chairWalnutGeo, this.walnutMat);
      mWalnut.castShadow = true;
      mWalnut.receiveShadow = true;
      const mOak = new THREE.Mesh(chairOakGeo, this.oakMat);
      mOak.castShadow = true;
      mOak.receiveShadow = true;
      const mPad = new THREE.Mesh(chairPadGeo, this.sofaFabricMat);
      mPad.receiveShadow = true;
      ch.add(mWalnut, mOak, mPad);
      this.group.add(ch);
      this.collision.addCenteredBox(`dining_chair_${idx}`, cx, floorY + 0.45, cz, 0.48, 0.9, 0.48);
    };

    buildDiningChair(dtX - 0.5, dtZ - 0.66, 0, 0);
    buildDiningChair(dtX + 0.5, dtZ - 0.66, 0, 1);
    buildDiningChair(dtX - 0.5, dtZ + 0.66, Math.PI, 2);
    buildDiningChair(dtX + 0.5, dtZ + 0.66, Math.PI, 3);
    buildDiningChair(dtX - 1.15, dtZ, Math.PI / 2, 4);
    buildDiningChair(dtX + 1.15, dtZ, -Math.PI / 2, 5);

    // 7. Hanging Warm Dining Chandelier & Interactive Kitchen/Dining Light Switch
    const cord = this.box(this.group, 0.02, 0.95, 0.02, dtX, 3.72 - 0.475, dtZ, this.ironMat, false);
    const shadeMat = new THREE.MeshStandardMaterial({
      color: '#f5dec0',
      emissive: new THREE.Color('#ffaa4d'),
      emissiveIntensity: 1.4,
      roughness: 0.6,
      side: THREE.DoubleSide
    });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.24, 20, 1, true), shadeMat);
    shade.position.set(dtX, 2.68, dtZ);
    this.group.add(shade);

    const diningLight = new THREE.PointLight('#ffb566', 4.2, 10.5, 1.55);
    diningLight.position.set(dtX, 2.52, dtZ);
    this.group.add(diningLight);

    let kitchenLightsOn = true;
    const kSwitchPos = new THREE.Vector3(4.02, 1.46, -2.21);
    const kSwitch = this.box(this.group, 0.09, 0.14, 0.025, kSwitchPos.x, kSwitchPos.y, kSwitchPos.z, this.porcelainMat);

    this.interactables.push({
      id: 'switch_kitchen_lights',
      meshes: [kSwitch, shade, cord],
      position: kSwitchPos,
      maxDistance: 2.5,
      getLabel: () => (kitchenLightsOn ? 'Matikan Lampu Dapur & Makan' : 'Nyalakan Lampu Dapur & Makan'),
      onInteract: () => {
        kitchenLightsOn = !kitchenLightsOn;
        diningLight.intensity = kitchenLightsOn ? 4.2 : 0;
        shadeMat.emissiveIntensity = kitchenLightsOn ? 1.4 : 0.03;
        this.callbacks.onPlaySwitchSound(kSwitchPos);
      }
    });
  }

  // ============================================================================
  // 4. BATHROOM (Glass Shower, Vanity Sink, Mirror, Toilet, Towel Rack, Ceramic Floor)
  // ============================================================================
  private buildBathroom(): void {
    const floorY = 0.326;

    // 1. Walk-In Glass Shower in NE Corner (X: 5.50..6.86, Z: -5.36..-3.90)
    this.box(this.group, 1.38, 0.06, 0.08, 6.18, floorY + 0.03, -3.9, this.porcelainMat);
    this.box(this.group, 0.08, 0.06, 1.46, 5.5, floorY + 0.03, -4.63, this.porcelainMat);

    // Tempered Glass Shower Partition (X = 5.50, Z: -5.36..-4.15, leaving walk-in entry!)
    const showerGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.15, 1.15), this.glassClearMat);
    showerGlass.position.set(5.5, floorY + 1.1, -4.8);
    this.group.add(showerGlass);
    this.collision.addBox('shower_glass_wall', 5.45, 5.55, floorY, floorY + 2.2, -5.38, -4.22);

    // Chrome Rain Showerhead & Mixer Pipe on East wall inside shower (X = 6.84, Z = -4.75)
    this.box(this.group, 0.03, 1.25, 0.03, 6.84, floorY + 1.45, -4.75, this.chromeMat);
    this.box(this.group, 0.36, 0.025, 0.03, 6.66, floorY + 2.08, -4.75, this.chromeMat);
    const showerHead = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.02, 18), this.chromeMat);
    showerHead.position.set(6.5, floorY + 2.05, -4.75);
    this.group.add(showerHead);
    this.box(this.group, 0.06, 0.12, 0.12, 6.84, floorY + 1.05, -4.75, this.chromeMat);

    // 2. Bathroom Vanity Sink (Wastafel) & Reflective Wall Mirror (Cermin) at X = 4.35, Z = -5.08
    this.box(this.group, 1.06, 0.78, 0.52, 4.35, floorY + 0.42, -5.1, this.oakMat);
    this.box(this.group, 1.1, 0.04, 0.55, 4.35, floorY + 0.83, -5.1, this.porcelainMat);
    // Vessel porcelain sink basin + chrome faucet
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.13, 20), this.porcelainMat);
    basin.position.set(4.35, floorY + 0.91, -5.08);
    this.group.add(basin);
    this.box(this.group, 0.03, 0.2, 0.03, 4.35, floorY + 0.95, -5.28, this.chromeMat);
    this.box(this.group, 0.03, 0.025, 0.14, 4.35, floorY + 1.04, -5.22, this.chromeMat);
    this.collision.addCenteredBox('bath_vanity', 4.35, floorY + 0.5, -5.1, 1.12, 1.0, 0.58);

    // Reflective Mirror flush on North wall (Z = -5.36, Y = 1.84)
    this.box(this.group, 0.94, 1.05, 0.03, 4.35, floorY + 1.54, -5.37, this.walnutMat);
    const mirrorMat = new THREE.MeshPhysicalMaterial({
      color: '#eef5f7',
      roughness: 0.01,
      metalness: 0.98,
      clearcoat: 1.0,
      envMapIntensity: 2.5
    });
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.96), mirrorMat);
    mirror.position.set(4.35, floorY + 1.54, -5.35);
    this.group.add(mirror);

    // 3. Porcelain Toilet on East wall (X = 6.50, Z = -3.05, facing West -X)
    const toilet = new THREE.Group();
    toilet.position.set(6.52, floorY, -3.05);
    const bowlBase = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.4, 16), this.porcelainMat);
    bowlBase.scale.set(1.3, 1, 0.95);
    bowlBase.position.set(-0.08, 0.2, 0);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.2, 0.04, 18), this.porcelainMat);
    seat.scale.set(1.35, 1, 0.98);
    seat.position.set(-0.08, 0.41, 0);
    toilet.add(bowlBase, seat);
    this.box(toilet, 0.22, 0.44, 0.4, 0.18, 0.62, 0, this.porcelainMat);
    this.box(toilet, 0.24, 0.03, 0.42, 0.18, 0.85, 0, this.porcelainMat);
    this.group.add(toilet);
    this.collision.addCenteredBox('bath_toilet', 6.5, floorY + 0.45, -3.05, 0.72, 0.9, 0.5);

    // 4. Towel Rack with Hanging Towels (Rak Handuk — South interior bathroom wall Z = -2.40, X = 4.95)
    this.box(this.group, 0.72, 0.025, 0.09, 4.95, floorY + 1.32, -2.43, this.chromeMat);
    const towelMat = new THREE.MeshStandardMaterial({ color: '#d8e0d5', roughness: 0.9 });
    this.box(this.group, 0.52, 0.58, 0.05, 4.95, floorY + 1.03, -2.45, towelMat);

    // 5. Bathroom Ceiling Light & Wall Switch
    const bathBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff3e0',
      emissive: new THREE.Color('#ffd39b'),
      emissiveIntensity: 1.8
    });
    const bathFixture = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), bathBulbMat);
    bathFixture.position.set(4.65, 3.66, -3.85);
    this.group.add(bathFixture);

    const bathLight = new THREE.PointLight('#ffe4bd', 3.2, 7.5, 1.6);
    bathLight.position.set(4.65, 3.35, -3.85);
    this.group.add(bathLight);

    let bathLightOn = true;
    const bSwPos = new THREE.Vector3(4.12, 1.46, -2.4);
    const bSwitch = this.box(this.group, 0.09, 0.14, 0.025, bSwPos.x, bSwPos.y, bSwPos.z, this.porcelainMat);
    this.interactables.push({
      id: 'switch_bath_light',
      meshes: [bSwitch, bathFixture],
      position: bSwPos,
      maxDistance: 2.4,
      getLabel: () => (bathLightOn ? 'Matikan Lampu Kamar Mandi' : 'Nyalakan Lampu Kamar Mandi'),
      onInteract: () => {
        bathLightOn = !bathLightOn;
        bathLight.intensity = bathLightOn ? 3.2 : 0;
        bathBulbMat.emissiveIntensity = bathLightOn ? 1.8 : 0.05;
        this.callbacks.onPlaySwitchSound(bSwPos);
      }
    });
  }

  // ============================================================================
  // 5. SECOND FLOOR MASTER BEDROOM (King Bed, Pillows, Duvet, Nightstands, Lamps, Wardrobe, Flowers)
  // ============================================================================
  private buildMasterBedroom(): void {
    const floorY = 3.92;

    // 1. Soft Bedroom Carpet (Karpet — grounded at y = 3.924)
    const bedRug = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.014, 3.7), this.rugMat);
    bedRug.position.set(-4.75, floorY + 0.007, -0.35);
    bedRug.receiveShadow = true;
    this.group.add(bedRug);

    // 2. King-Size Bed (Tempat Tidur Besar — headboard at X = -6.64, Z = -0.35)
    const bedZ = -0.35;
    const bed = new THREE.Group();
    bed.position.set(-5.45, floorY, bedZ);

    // Legs & solid walnut platform frame
    [[-1.12, -0.96], [1.12, -0.96], [-1.12, 0.96], [1.12, 0.96]].forEach(([lx, lz]) => {
      this.box(bed, 0.08, 0.16, 0.08, lx, 0.08, lz, this.walnutMat);
    });
    this.box(bed, 2.38, 0.18, 2.08, 0, 0.24, 0, this.oakMat);
    // Tall walnut & upholstered headboard at West end (-1.16)
    this.box(bed, 0.09, 1.24, 2.14, -1.16, 0.72, 0, this.walnutMat);
    this.box(bed, 0.06, 0.72, 1.92, -1.1, 0.78, 0, this.sofaFabricMat);

    // Plush white mattress + quilted linen duvet (Selimut) + accent throw blanket
    const mattressMat = new THREE.MeshStandardMaterial({ color: '#f5f2eb', roughness: 0.85 });
    const duvetMat = new THREE.MeshStandardMaterial({
      map: this.textures.fabricBed.map,
      normalMap: this.textures.fabricBed.normalMap,
      color: '#dce2d8',
      roughness: 0.86
    });
    const throwMat = new THREE.MeshStandardMaterial({ color: '#9c6344', roughness: 0.88 });

    this.box(bed, 2.22, 0.24, 1.94, 0.02, 0.44, 0, mattressMat);
    this.box(bed, 1.66, 0.27, 1.98, 0.3, 0.45, 0, duvetMat);
    this.box(bed, 0.48, 0.29, 2.01, 0.84, 0.455, 0, throwMat);

    // 4 Fluffy Pillows (Bantal)
    [-0.48, 0.48].forEach((pz) => {
      const pilBack = this.box(bed, 0.32, 0.16, 0.74, -0.84, 0.63, pz, mattressMat);
      pilBack.rotation.z = -0.22;
      const pilFront = this.box(bed, 0.28, 0.14, 0.64, -0.6, 0.61, pz, throwMat);
      pilFront.rotation.z = -0.16;
    });

    this.group.add(bed);
    this.collision.addCenteredBox('master_bed', -5.45, floorY + 0.45, bedZ, 2.42, 0.9, 2.12);

    // 3. Two Nightstands (Meja Samping Tempat Tidur — Z = -1.82 and Z = +1.12, top strictly at y = 4.48)
    [-1.82, 1.12].forEach((nz, idx) => {
      const ns = new THREE.Group();
      ns.position.set(-6.38, floorY, nz);
      [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]].forEach(([lx, lz]) => {
        this.box(ns, 0.045, 0.16, 0.045, lx, 0.08, lz, this.walnutMat);
      });
      this.box(ns, 0.54, 0.38, 0.54, 0, 0.35, 0, this.oakMat);
      this.box(ns, 0.58, 0.04, 0.58, 0, 0.54, 0, this.walnutMat);
      this.box(ns, 0.02, 0.14, 0.42, 0.275, 0.36, 0, this.walnutMat);
      this.box(ns, 0.03, 0.02, 0.1, 0.29, 0.36, 0, this.brassMat);
      this.group.add(ns);
      this.collision.addCenteredBox(`nightstand_${idx}`, -6.38, floorY + 0.3, nz, 0.6, 0.6, 0.6);
    });

    // 4. Two Interactive Bedside Lamps (Lampu Tidur — resting flush at y = 3.92 + 0.56 = 4.48)
    this.buildInteractiveLamp({
      id: 'lamp_bedside_north',
      label: 'Lampu Tidur Utara',
      x: -6.38,
      y: floorY + 0.56,
      z: -1.82,
      height: 0.46,
      shadeRadius: 0.15,
      initialOn: true,
      lightIntensity: 2.6,
      lightRange: 6.8
    });

    this.buildInteractiveLamp({
      id: 'lamp_bedside_south',
      label: 'Lampu Tidur Selatan',
      x: -6.38,
      y: floorY + 0.56,
      z: 1.04,
      height: 0.46,
      shadeRadius: 0.15,
      initialOn: true,
      lightIntensity: 2.6,
      lightRange: 6.8
    });

    // 5. Master Bedroom Flower Vase Decoration (Mawar & Lili Putih — resting flush on South Nightstand!)
    const bedVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_bedroom',
      title: 'Vas Mawar & Lili Kamar Tidur',
      description: 'Bunga mawar merah muda dan lili putih yang menenangkan di meja samping tempat tidur.',
      vaseColor: '#d9c5bd',
      flowers: [
        { species: 'rose', color: '#e56b81' },
        { species: 'rose', color: '#c92a3e' },
        { species: 'white_lily', color: '#fcfaf2' }
      ],
      worldPosition: new THREE.Vector3(-6.24, floorY + 0.56, 1.28),
      scale: 0.78
    });
    this.group.add(bedVase);

    // 6. Large Wooden Wardrobe (Lemari Pakaian — against North wall at X = -3.15, Z = -5.06, avoiding bedroom door!)
    const wardrobe = new THREE.Group();
    wardrobe.position.set(-3.15, floorY, -5.06);
    this.box(wardrobe, 1.88, 2.16, 0.6, 0, 1.08, 0, this.oakMat);
    this.box(wardrobe, 1.94, 0.06, 0.64, 0, 2.18, 0, this.walnutMat);
    [-0.6, 0, 0.6].forEach((dx) => {
      this.box(wardrobe, 0.56, 1.96, 0.025, dx, 1.08, 0.305, this.walnutMat);
      this.box(wardrobe, 0.02, 0.18, 0.035, dx + 0.21, 1.08, 0.325, this.brassMat);
    });
    this.group.add(wardrobe);
    this.collision.addCenteredBox('bedroom_wardrobe', -3.15, floorY + 1.1, -5.06, 1.94, 2.2, 0.66);

    // Bedroom Wall Art & Potted Plant
    this.buildFramedPainting(
      'botanical_lily',
      0.84,
      0.98,
      new THREE.Vector3(-1.29, floorY + 1.55, 0.8),
      -Math.PI / 2
    );
    this.buildPottedPlant(-6.25, floorY, 4.72, 1.0);
  }

  // ============================================================================
  // 6. SECOND FLOOR READING LOUNGE (Ruang Baca, Rak Buku, Meja Baca & Kursi)
  // ============================================================================
  private buildSecondFloorReadingLounge(): void {
    const floorY = 3.92;

    // 2 Tall Library Bookshelves against North wall (X = 4.45 and X = 5.65, Z = -5.14)
    this.buildPopulatedBookshelf(4.45, floorY, -5.14, 0, 'reading_shelf_1');
    this.buildPopulatedBookshelf(5.65, floorY, -5.14, 0, 'reading_shelf_2');

    // Reading Desk facing East Forest Window (X = 6.32, Z = +2.35, deskTopY = 3.92 + 0.75 = 4.67)
    const desk = new THREE.Group();
    desk.position.set(6.32, floorY, 2.35);
    this.box(desk, 0.74, 0.045, 1.44, 0, 0.7275, 0, this.oakMat);
    [[-0.31, -0.64], [0.31, -0.64], [-0.31, 0.64], [0.31, 0.64]].forEach(([lx, lz]) => {
      this.box(desk, 0.06, 0.71, 0.06, lx, 0.355, lz, this.walnutMat);
    });
    // Open hardcover book on desk
    const pageMat = new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.8 });
    this.box(desk, 0.24, 0.02, 0.34, -0.06, 0.76, 0, pageMat);
    this.group.add(desk);
    this.collision.addCenteredBox('reading_desk', 6.32, floorY + 0.4, 2.35, 0.78, 0.8, 1.48);

    // Interactive Brass Reading Desk Lamp (resting flush at y = 4.67)
    this.buildInteractiveLamp({
      id: 'lamp_reading_desk',
      label: 'Lampu Meja Ruang Baca',
      x: 6.42,
      y: floorY + 0.75,
      z: 1.82,
      height: 0.44,
      shadeRadius: 0.14,
      initialOn: true,
      lightIntensity: 2.8,
      lightRange: 7.0
    });

    // Reading Room Flower Vase (Tulips & Wildflowers — resting flush at y = 4.67)
    const readVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_reading_room',
      title: 'Vas Tulip & Bunga Liar Ruang Baca',
      description: 'Bunga tulip dan bunga liar hutan di meja baca yang menghadap kanopi pohon pinus.',
      vaseColor: '#8d9b87',
      flowers: [
        { species: 'tulip', color: '#d9598c' },
        { species: 'tulip', color: '#f4c430' },
        { species: 'wildflower', color: '#63a4ff' },
        { species: 'white_lily', color: '#fcfaf2' }
      ],
      worldPosition: new THREE.Vector3(6.4, floorY + 0.75, 2.82),
      scale: 0.85
    });
    this.group.add(readVase);

    // Plush Reading Armchair at X = 4.65, Z = +1.85
    const rChair = new THREE.Group();
    rChair.position.set(4.65, floorY, 1.85);
    rChair.rotation.y = 0.85;
    this.box(rChair, 0.86, 0.16, 0.84, 0, 0.2, 0, this.walnutMat);
    this.box(rChair, 0.7, 0.15, 0.72, 0, 0.35, 0.04, this.sofaFabricMat);
    this.box(rChair, 0.86, 0.56, 0.18, 0, 0.56, -0.33, this.sofaFabricMat);
    this.box(rChair, 0.14, 0.42, 0.84, -0.36, 0.46, 0, this.sofaFabricMat);
    this.box(rChair, 0.14, 0.42, 0.84, 0.36, 0.46, 0, this.sofaFabricMat);
    [[-0.36, -0.35], [0.36, -0.35], [-0.36, 0.35], [0.36, 0.35]].forEach(([lx, lz]) => {
      this.box(rChair, 0.06, 0.14, 0.06, lx, 0.07, lz, this.walnutMat);
    });
    this.group.add(rChair);
    this.collision.addCenteredBox('reading_armchair', 4.65, floorY + 0.45, 1.85, 0.9, 0.9, 0.9);

    this.interactables.push({
      id: 'sit_reading_chair',
      meshes: [rChair],
      position: new THREE.Vector3(4.65, floorY + 0.5, 1.85),
      maxDistance: 2.5,
      getLabel: () => 'Duduk di Kursi Ruang Baca',
      onInteract: () =>
        this.callbacks.onSit({
          seatPos: new THREE.Vector3(4.65, floorY + 1.16, 1.85),
          lookYaw: Math.PI - 0.85,
          lookPitch: -0.04,
          exitPos: new THREE.Vector3(3.85, floorY, 1.85),
          label: 'Kursi Ruang Baca'
        })
    });

    this.buildFramedPainting(
      'golden_autumn',
      1.1,
      0.75,
      new THREE.Vector3(-1.11, floorY + 1.55, -1.2),
      Math.PI / 2
    );
    this.buildPottedPlant(6.25, floorY, -4.65, 1.0);
  }

  // ============================================================================
  // SHARED PROP BUILDERS (Bookshelves, Lamps, Paintings, Potted Plants)
  // ============================================================================
  private buildPopulatedBookshelf(x: number, floorY: number, z: number, rotY: number, colId: string): void {
    const shelf = new THREE.Group();
    shelf.position.set(x, floorY, z);
    shelf.rotation.y = rotY;

    const w = 1.08;
    const h = 2.12;
    const d = 0.38;

    // Batch walnut outer frame into 1 draw call
    const walnutGeos: THREE.BufferGeometry[] = [];
    const sLeft = new THREE.BoxGeometry(0.04, h, d);
    sLeft.translate(-w * 0.5 + 0.02, h * 0.5, 0);
    const sRight = new THREE.BoxGeometry(0.04, h, d);
    sRight.translate(w * 0.5 - 0.02, h * 0.5, 0);
    const sTop = new THREE.BoxGeometry(w + 0.04, 0.045, d + 0.03);
    sTop.translate(0, h, 0);
    walnutGeos.push(sLeft, sRight, sTop);
    const walnutMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(walnutGeos, false), this.walnutMat);
    walnutMesh.castShadow = true;
    walnutMesh.receiveShadow = true;
    walnutGeos.forEach((g) => g.dispose());
    shelf.add(walnutMesh);

    // Batch oak back + 5 shelf boards into 1 draw call
    const oakGeos: THREE.BufferGeometry[] = [];
    const backG = new THREE.BoxGeometry(w, h, 0.025);
    backG.translate(0, h * 0.5, -d * 0.5 + 0.012);
    oakGeos.push(backG);

    // Batch ALL ~60 books into 1 single vertex-colored mesh (1 draw call instead of 60!)
    const bookColors = ['#7c3a2d', '#2f4b3c', '#36495e', '#b5894c', '#5c3f31', '#8a5d3b', '#3f5147'].map(
      (hex) => new THREE.Color(hex)
    );
    const bookGeos: THREE.BufferGeometry[] = [];

    for (let s = 0; s < 5; s++) {
      const sy = 0.08 + s * 0.48;
      const board = new THREE.BoxGeometry(w - 0.04, 0.032, d - 0.02);
      board.translate(0, sy, 0);
      oakGeos.push(board);

      if (s < 4) {
        let bx = -w * 0.5 + 0.08;
        let bIdx = s * 7;
        while (bx < w * 0.5 - 0.16) {
          const bw = 0.032 + (bIdx % 3) * 0.012;
          const bh = 0.24 + ((bIdx * 5) % 4) * 0.03;
          const bd = 0.21 + (bIdx % 2) * 0.02;
          const bg = new THREE.BoxGeometry(bw, bh, bd);
          bg.translate(bx + bw * 0.5, sy + 0.016 + bh * 0.5, 0.02);

          const c = bookColors[bIdx % bookColors.length];
          const count = bg.attributes.position.count;
          const cols = new Float32Array(count * 3);
          for (let v = 0; v < count; v++) {
            cols[v * 3] = c.r;
            cols[v * 3 + 1] = c.g;
            cols[v * 3 + 2] = c.b;
          }
          bg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
          bookGeos.push(bg);

          bx += bw + 0.006;
          bIdx++;
          if (bIdx % 9 === 0) bx += 0.12;
        }
      }
    }

    const oakMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(oakGeos, false), this.oakMat);
    oakMesh.castShadow = true;
    oakMesh.receiveShadow = true;
    oakGeos.forEach((g) => g.dispose());
    shelf.add(oakMesh);

    const booksMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    const booksMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(bookGeos, false), booksMat);
    booksMesh.receiveShadow = true;
    bookGeos.forEach((g) => g.dispose());
    shelf.add(booksMesh);

    this.group.add(shelf);
    this.collision.addCenteredBox(colId, x, floorY + h * 0.5, z, w + 0.04, h, d + 0.06);
  }

  private buildInteractiveLamp(opts: {
    id: string;
    label: string;
    x: number;
    y: number;
    z: number;
    height: number;
    shadeRadius: number;
    initialOn: boolean;
    lightIntensity: number;
    lightRange: number;
  }): void {
    const lamp = new THREE.Group();
    lamp.position.set(opts.x, opts.y, opts.z);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(opts.shadeRadius * 0.58, opts.shadeRadius * 0.65, 0.03, 16),
      this.brassMat
    );
    base.position.y = 0.015;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, opts.height - 0.12, 10), this.brassMat);
    stem.position.y = (opts.height - 0.12) * 0.5 + 0.02;

    const shadeMat = new THREE.MeshStandardMaterial({
      color: '#f7e5c8',
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: opts.initialOn ? 1.5 : 0.03,
      roughness: 0.72,
      side: THREE.DoubleSide
    });
    const shadeH = opts.shadeRadius * 1.1;
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(opts.shadeRadius * 0.72, opts.shadeRadius, shadeH, 18, 1, true),
      shadeMat
    );
    shade.position.y = opts.height - shadeH * 0.35;
    shade.castShadow = true;

    lamp.add(base, stem, shade);
    this.group.add(lamp);

    const pt = new THREE.PointLight('#ffaa4f', opts.initialOn ? opts.lightIntensity : 0, opts.lightRange, 1.65);
    pt.position.set(opts.x, opts.y + opts.height - shadeH * 0.35, opts.z);
    this.group.add(pt);

    let isOn = opts.initialOn;
    const worldCenter = new THREE.Vector3(opts.x, opts.y + opts.height * 0.7, opts.z);

    this.interactables.push({
      id: opts.id,
      meshes: [lamp],
      position: worldCenter,
      maxDistance: 2.6,
      getLabel: () => (isOn ? `Matikan ${opts.label}` : `Nyalakan ${opts.label}`),
      onInteract: () => {
        isOn = !isOn;
        pt.intensity = isOn ? opts.lightIntensity : 0;
        shadeMat.emissiveIntensity = isOn ? 1.5 : 0.03;
        this.callbacks.onPlaySwitchSound(worldCenter);
      }
    });
  }

  private buildFramedPainting(
    theme: 'misty_pines' | 'mountain_lake' | 'golden_autumn' | 'botanical_lily',
    w: number,
    h: number,
    pos: THREE.Vector3,
    rotY: number
  ): void {
    const frameGroup = new THREE.Group();
    frameGroup.position.copy(pos);
    frameGroup.rotation.y = rotY;

    this.box(frameGroup, w + 0.08, h + 0.08, 0.035, 0, 0, 0, this.walnutMat);
    const artMat = new THREE.MeshStandardMaterial({
      map: this.textures.createPaintingTexture(theme),
      roughness: 0.55
    });
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), artMat);
    canvasMesh.position.z = 0.02;
    frameGroup.add(canvasMesh);
    this.group.add(frameGroup);
  }

  private buildPottedPlant(x: number, floorY: number, z: number, scale = 1.0): void {
    const plant = new THREE.Group();
    plant.position.set(x, floorY, z);

    const potMat = new THREE.MeshStandardMaterial({ color: '#b46f4b', roughness: 0.75 });
    const soilMat = new THREE.MeshStandardMaterial({ color: '#2b2017', roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#2b592c',
      roughness: 0.42,
      side: THREE.DoubleSide
    });

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.19 * scale, 0.14 * scale, 0.34 * scale, 16), potMat);
    pot.position.y = 0.17 * scale;
    pot.castShadow = true;
    pot.receiveShadow = true;

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.175 * scale, 0.175 * scale, 0.02, 14), soilMat);
    soil.position.y = 0.33 * scale;
    plant.add(pot, soil);

    const foliageGeos: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2;
      const stemH = (0.38 + (i % 3) * 0.14) * scale;
      const stemGeo = new THREE.CylinderGeometry(0.008, 0.012, stemH, 5);
      dummy.position.set(Math.cos(ang) * 0.04, 0.32 * scale + stemH * 0.5, Math.sin(ang) * 0.04);
      dummy.rotation.set(Math.sin(ang) * 0.32, 0, -Math.cos(ang) * 0.32);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stemGeo.applyMatrix4(dummy.matrix);
      foliageGeos.push(stemGeo);

      const leafGeo = new THREE.CircleGeometry(0.13 * scale, 9);
      dummy.position.set(
        Math.cos(ang) * (0.16 + (i % 2) * 0.06) * scale,
        0.32 * scale + stemH,
        Math.sin(ang) * (0.16 + (i % 2) * 0.06) * scale
      );
      dummy.rotation.set(-Math.PI / 2 + 0.42 * Math.sin(ang), ang, 0);
      dummy.scale.set(0.78, 1.28, 1);
      dummy.updateMatrix();
      m4.copy(dummy.matrix);
      leafGeo.applyMatrix4(m4);
      foliageGeos.push(leafGeo);
    }

    const foliageMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(foliageGeos, false), leafMat);
    foliageMesh.castShadow = true;
    foliageMesh.receiveShadow = true;
    foliageGeos.forEach((g) => g.dispose());
    plant.add(foliageMesh);

    this.group.add(plant);
    this.collision.addCenteredBox(`plant_${x}_${z}`, x, floorY + 0.4 * scale, z, 0.42 * scale, 0.8 * scale, 0.42 * scale);
  }

  public setFireplaceShadowActive(allowShadow: boolean): void {
    const shouldCast = this.isFireplaceOn && allowShadow;
    if (this.fireLight.castShadow !== shouldCast) {
      this.fireLight.castShadow = shouldCast;
    }
  }

  public update(time: number, dt: number, windStrength: number, cameraPos?: THREE.Vector3): void {
    this.fireUniforms.uTime.value = time;

    if (cameraPos) {
      const distSq = cameraPos.distanceToSquared(this.fireplaceWorldPos);
      this.setFireplaceShadowActive(distSq < 256.0); // 16m proximity auto-cull
    }

    if (this.isFireplaceOn) {
      // Natural organic orange firelight flicker
      const flicker =
        0.88 +
        Math.sin(time * 9.3) * 0.07 +
        Math.sin(time * 17.1 + 1.3) * 0.05 +
        Math.cos(time * 27.7) * 0.03;
      this.fireLight.intensity = 10.5 * flicker;
      this.fireSecondaryLight.intensity = 4.0 * flicker;
      this.emberMat.emissiveIntensity = 2.0 + Math.sin(time * 4.5) * 0.45;
      this.fireUniforms.uIntensity.value = THREE.MathUtils.lerp(this.fireUniforms.uIntensity.value, 1.0, dt * 4);
    }

    // Rising ember sparks inside hearth
    for (let i = 0; i < this.hearthSparks.length; i++) {
      const s = this.hearthSparks[i];
      s.mesh.visible = this.isFireplaceOn;
      if (!this.isFireplaceOn) continue;
      s.phase = (s.phase + dt * s.speed) % 1.0;
      s.mesh.position.set(
        s.ox + Math.sin(time * 4.0 + i) * 0.05,
        0.58 + s.phase * 0.78,
        s.oz + Math.cos(time * 3.5 + i) * 0.05
      );
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - s.phase) * 0.85;
    }

    // Exterior chimney smoke rising from roof flue (-7.42, 10.95, -0.50)
    for (let i = 0; i < this.chimneySmokePuffs.length; i++) {
      const p = this.chimneySmokePuffs[i];
      p.mesh.visible = this.isFireplaceOn;
      if (!this.isFireplaceOn) continue;
      p.phase = (p.phase + dt * p.speed) % 1.0;
      const age = p.phase;
      p.mesh.position.set(
        -7.42 + age * (1.4 + windStrength * 2.4) + Math.sin(time * 1.4 + i) * 0.16,
        10.9 + age * 4.6,
        -0.5 + age * (0.9 + windStrength * 1.4) + Math.cos(time * 1.2 + i) * 0.14
      );
      p.mesh.scale.setScalar(0.65 + age * 2.8);
      (p.mesh.material as THREE.MeshStandardMaterial).opacity = Math.sin(age * Math.PI) * 0.26;
    }

    // Live TV broadcast screen refresh when turned ON
    if (this.isTVOn) {
      this.textures.updateTVScreen(time, true);
    }
  }
}
