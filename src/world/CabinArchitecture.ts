import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { CollisionWorld } from './CollisionWorld';
import { Interactable, SeatTarget, WeatherState } from '../types';
import { FlowerSystem } from './FlowerSystem';

interface WallOpening {
  id: string;
  uMin: number;
  uMax: number;
  yMin: number;
  yMax: number;
  kind: 'door' | 'window';
  label?: string;
  operableWindow?: boolean;
  frosted?: boolean;
  glassDoor?: boolean;
  swingDir?: number; // +1 or -1
  hingeAtMax?: boolean;
}

interface AnimatedHinge {
  id: string;
  pivot: THREE.Group;
  isOpen: boolean;
  currentAngle: number;
  openAngle: number;
  colliderId?: string;
  isExteriorAperture: boolean;
}

export class CabinArchitecture {
  public group = new THREE.Group();
  public interactables: Interactable[] = [];
  private hinges: AnimatedHinge[] = [];

  private windowUniforms = {
    uTime: { value: 0 },
    uDropIntensity: { value: 0.85 },
    uSlideSpeed: { value: 1.0 }
  };

  private porchLightsOn = true;
  private porchPointLights: THREE.PointLight[] = [];
  private porchBulbMats: THREE.MeshStandardMaterial[] = [];

  // Shared Architectural Materials
  private extWoodMat!: THREE.MeshStandardMaterial;
  private intWoodWallMat!: THREE.MeshStandardMaterial;
  private floorWoodMat!: THREE.MeshStandardMaterial;
  private darkTimberMat!: THREE.MeshStandardMaterial;
  private trimWoodMat!: THREE.MeshStandardMaterial;
  private stoneMat!: THREE.MeshStandardMaterial;
  private roofMat!: THREE.MeshStandardMaterial;
  private tileMat!: THREE.MeshStandardMaterial;
  private windowGlassMat!: THREE.MeshPhysicalMaterial;
  private frostedGlassMat!: THREE.MeshPhysicalMaterial;
  private ironMat!: THREE.MeshStandardMaterial;
  private brassMat!: THREE.MeshStandardMaterial;

  constructor(
    private textures: ProceduralTextureLibrary,
    private collision: CollisionWorld,
    private flowers: FlowerSystem,
    private callbacks: {
      onPlayDoorSound: (pos: THREE.Vector3, isOpen: boolean, isWindow?: boolean) => void;
      onPlaySwitchSound: (pos: THREE.Vector3) => void;
      onSit: (seat: SeatTarget) => void;
    }
  ) {
    this.initMaterials();
    this.buildFoundationAndDecks();
    this.buildGroundFloorWalls();
    this.buildSecondFloorSlabAndStairs();
    this.buildSecondFloorWallsAndBalcony();
    this.buildGableRoofAndChimney();
    this.buildPorchAndBalconyDetails();

    // Register exterior door/window aperture getter for realistic indoor rain muffling
    this.collision.registerApertureSource(() => {
      let sum = 0;
      for (const h of this.hinges) {
        if (h.isExteriorAperture && h.isOpen) {
          sum += h.colliderId ? 0.45 : 0.22;
        }
      }
      return Math.min(1.0, sum);
    });
  }

  private initMaterials(): void {
    this.extWoodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodExterior.map,
      normalMap: this.textures.woodExterior.normalMap,
      roughnessMap: this.textures.woodExterior.roughnessMap,
      roughness: 0.65,
      metalness: 0.02
    });

    const intWallSet = this.textures.cloneRepeat(this.textures.woodExterior, 2.5, 1.8);
    this.intWoodWallMat = new THREE.MeshStandardMaterial({
      map: intWallSet.map,
      normalMap: intWallSet.normalMap,
      roughnessMap: intWallSet.roughnessMap,
      color: new THREE.Color('#e3c9ad'),
      roughness: 0.58
    });

    this.floorWoodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodFloor.map,
      normalMap: this.textures.woodFloor.normalMap,
      roughnessMap: this.textures.woodFloor.roughnessMap,
      roughness: 0.38,
      metalness: 0.03
    });

    this.darkTimberMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodBeam.map,
      normalMap: this.textures.woodBeam.normalMap,
      roughnessMap: this.textures.woodBeam.roughnessMap,
      roughness: 0.64
    });

    this.trimWoodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodFurniture.map,
      normalMap: this.textures.woodFurniture.normalMap,
      roughnessMap: this.textures.woodFurniture.roughnessMap,
      color: new THREE.Color('#6e482c'),
      roughness: 0.44
    });

    this.stoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMasonry.map,
      normalMap: this.textures.stoneMasonry.normalMap,
      roughnessMap: this.textures.stoneMasonry.roughnessMap,
      roughness: 0.85
    });

    this.roofMat = new THREE.MeshStandardMaterial({
      map: this.textures.roofShingles.map,
      normalMap: this.textures.roofShingles.normalMap,
      roughnessMap: this.textures.roofShingles.roughnessMap,
      roughness: 0.72
    });

    this.tileMat = new THREE.MeshStandardMaterial({
      map: this.textures.ceramicTile.map,
      normalMap: this.textures.ceramicTile.normalMap,
      roughnessMap: this.textures.ceramicTile.roughnessMap,
      roughness: 0.2,
      metalness: 0.04,
      envMapIntensity: 1.35
    });

    this.ironMat = new THREE.MeshStandardMaterial({
      color: '#22201e',
      roughness: 0.42,
      metalness: 0.82
    });

    this.brassMat = new THREE.MeshStandardMaterial({
      color: '#cfa15a',
      roughness: 0.26,
      metalness: 0.88
    });

    // Realistic Window Glass Material with Custom Animated Raindrops Shader!
    this.windowGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d8eef5'),
      roughness: 0.05,
      metalness: 0.08,
      transparent: true,
      opacity: 0.28,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    this.windowGlassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.windowUniforms.uTime;
      shader.uniforms.uDropIntensity = this.windowUniforms.uDropIntensity;
      shader.uniforms.uSlideSpeed = this.windowUniforms.uSlideSpeed;

      shader.vertexShader =
        `varying vec2 vGlassUv;\nvarying float vGlassDist;\n` +
        shader.vertexShader
          .replace('#include <uv_vertex>', `#include <uv_vertex>\n vGlassUv = uv;`)
          .replace('#include <project_vertex>', `#include <project_vertex>\n vGlassDist = -mvPosition.z;`);

      shader.fragmentShader =
        `
        uniform float uTime;
        uniform float uDropIntensity;
        uniform float uSlideSpeed;
        varying vec2 vGlassUv;
        varying float vGlassDist;

        float glassHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float rainDropsLayer(vec2 uv, float t, float gridScale) {
          vec2 st = uv * vec2(gridScale, gridScale * 0.55);
          vec2 id = floor(st);
          st.y += t * (0.45 + glassHash(vec2(id.x, 3.1)) * 0.65);
          id = floor(st);
          vec2 f = fract(st) - 0.5;

          float rnd = glassHash(id);
          if (rnd < 0.35) return 0.0;

          float wiggle = sin(uv.y * 18.0 + rnd * 6.28) * 0.14;
          vec2 dropPos = vec2(wiggle, (rnd - 0.5) * 0.28);
          vec2 d = (f - dropPos) * vec2(1.0, 1.55);
          float mainDrop = smoothstep(0.18, 0.03, length(d));

          // Trailing micro-beads above sliding drop
          float trailX = abs(f.x - dropPos.x);
          float trailY = smoothstep(-0.05, 0.46, f.y - dropPos.y);
          float trailBeads = smoothstep(0.06, 0.01, trailX) * trailY * smoothstep(0.48, 0.1, f.y - dropPos.y);
          trailBeads *= step(0.45, fract(uv.y * 38.0 + rnd * 11.0));

          return clamp(mainDrop + trailBeads * 0.7, 0.0, 1.0);
        }
        ` +
        shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
          #include <dithering_fragment>
          if (uDropIntensity > 0.02 && vGlassDist < 19.0) {
            float distFade = 1.0 - smoothstep(13.0, 19.0, vGlassDist);
            float t = uTime * uSlideSpeed;
            float d1 = rainDropsLayer(vGlassUv, t * 0.9, 14.0);
            float d2 = vGlassDist < 11.0 ? rainDropsLayer(vGlassUv + vec2(0.37, 0.19), t * 0.55, 24.0) : 0.0;
            // Static condensation micro-droplets close-up
            vec2 microSt = fract(vGlassUv * 58.0) - 0.5;
            float micro = vGlassDist < 9.5
              ? smoothstep(0.22, 0.05, length(microSt)) * step(0.62, glassHash(floor(vGlassUv * 58.0)))
              : 0.0;

            float drops = clamp(d1 + d2 * 0.75 + micro * 0.35, 0.0, 1.0) * uDropIntensity * distFade;
            gl_FragColor.rgb += vec3(0.28, 0.34, 0.38) * drops;
            gl_FragColor.a = clamp(gl_FragColor.a + drops * 0.38, 0.0, 0.85);
          }
          `
        );
    };

    this.frostedGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e5eff2'),
      roughness: 0.42,
      transparent: true,
      opacity: 0.62,
      clearcoat: 0.8,
      side: THREE.DoubleSide
    });
  }

  private addBoxMesh(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = true
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    this.group.add(mesh);
    return mesh;
  }

  private buildFoundationAndDecks(): void {
    // Stone masonry foundation plinth (y: 0 -> 0.30)
    this.addBoxMesh(14.24, 0.3, 11.24, 0, 0.15, 0, this.stoneMat);
    // Porch stone plinth (y: 0 -> 0.28)
    this.addBoxMesh(14.24, 0.28, 3.05, 0, 0.14, 7.05, this.stoneMat);

    // Ground floor interior hardwood deck (top strictly at y = 0.32)
    this.addBoxMesh(14.0, 0.04, 11.0, 0, 0.3, 0, this.floorWoodMat, false, true);
    this.collision.addFloorSlab({
      minX: -7.0,
      maxX: 7.0,
      minZ: -5.5,
      maxZ: 5.5,
      topY: 0.32,
      surface: 'wood'
    });

    // Bathroom ceramic tile floor overlay (X: 2.46..6.89, Z: -5.39..-2.36, top at y = 0.326)
    this.addBoxMesh(4.43, 0.012, 3.03, 4.675, 0.32, -3.875, this.tileMat, false, true);
    this.collision.addFloorSlab({
      minX: 2.46,
      maxX: 6.89,
      minZ: -5.39,
      maxZ: -2.36,
      topY: 0.326,
      surface: 'tile'
    });

    // Front Porch Wooden Deck (Z: 5.50..8.55, top at y = 0.32)
    const porchFloorMat = new THREE.MeshStandardMaterial({
      map: this.textures.cloneRepeat(this.textures.woodFloor, 5, 1.4).map,
      normalMap: this.textures.woodFloor.normalMap,
      roughness: 0.48
    });
    this.addBoxMesh(14.16, 0.05, 3.05, 0, 0.295, 7.025, porchFloorMat, true, true);
    this.collision.addFloorSlab({
      minX: -7.08,
      maxX: 7.08,
      minZ: 5.5,
      maxZ: 8.58,
      topY: 0.32,
      surface: 'wood'
    });

    // Wide welcoming front wooden steps (X: -1.85..+1.85, Z: 8.55..9.75) + smooth continuous ramp!
    this.addBoxMesh(3.7, 0.21, 0.56, 0, 0.105, 8.83, porchFloorMat);
    this.addBoxMesh(3.86, 0.105, 0.58, 0, 0.0525, 9.4, porchFloorMat);
    this.collision.addStairRamp({
      minX: -1.92,
      maxX: 1.92,
      startZ: 9.75,
      endZ: 8.52,
      startY: 0.0,
      endY: 0.32,
      surface: 'wood'
    });

    // Corner vertical log pilasters for authentic modern-rustic timber craftsmanship
    const corners: Array<[number, number]> = [
      [-7.0, -5.5],
      [7.0, -5.5],
      [-7.0, 5.5],
      [7.0, 5.5]
    ];
    corners.forEach(([cx, cz]) => {
      this.addBoxMesh(0.32, 6.04, 0.32, cx, 3.32, cz, this.darkTimberMat);
    });
  }

  /**
   * Builds a solid timber wall along X or Z with exact cutouts for doors & windows,
   * registering wall colliders and constructing detailed window/door assemblies.
   */
  private buildWallWithOpenings(opts: {
    idPrefix: string;
    axis: 'x' | 'z';
    fixedCoord: number;
    uStart: number;
    uEnd: number;
    yBottom: number;
    yTop: number;
    thickness: number;
    material: THREE.Material;
    isExterior: boolean;
    openings: WallOpening[];
  }): void {
    const { idPrefix, axis, fixedCoord, uStart, uEnd, yBottom, yTop, thickness, material, isExterior } = opts;
    const sorted = [...opts.openings].sort((a, b) => a.uMin - b.uMin);

    const placeSolidPiece = (tag: string, u0: number, u1: number, y0: number, y1: number) => {
      const span = u1 - u0;
      const h = y1 - y0;
      if (span <= 0.015 || h <= 0.015) return;
      const uMid = (u0 + u1) * 0.5;
      const yMid = (y0 + y1) * 0.5;

      if (axis === 'x') {
        this.addBoxMesh(span, h, thickness, uMid, yMid, fixedCoord, material);
        this.collision.addBox(
          `${idPrefix}_${tag}`,
          u0,
          u1,
          y0,
          y1,
          fixedCoord - thickness * 0.5,
          fixedCoord + thickness * 0.5
        );
      } else {
        this.addBoxMesh(thickness, h, span, fixedCoord, yMid, uMid, material);
        this.collision.addBox(
          `${idPrefix}_${tag}`,
          fixedCoord - thickness * 0.5,
          fixedCoord + thickness * 0.5,
          y0,
          y1,
          u0,
          u1
        );
      }
    };

    let cursor = uStart;
    sorted.forEach((op, idx) => {
      // Solid pier before opening
      if (op.uMin > cursor + 0.01) {
        placeSolidPiece(`pier_${idx}`, cursor, op.uMin, yBottom, yTop);
      }
      // Sill below opening (for windows)
      if (op.yMin > yBottom + 0.01) {
        placeSolidPiece(`sill_${idx}`, op.uMin, op.uMax, yBottom, op.yMin);
      }
      // Header lintel above opening
      if (op.yMax < yTop - 0.01) {
        placeSolidPiece(`lintel_${idx}`, op.uMin, op.uMax, op.yMax, yTop);
      }

      if (op.kind === 'window') {
        this.buildWindowAssembly(axis, fixedCoord, thickness, op, isExterior);
      } else {
        this.buildDoorAssembly(axis, fixedCoord, thickness, op, isExterior);
      }

      cursor = op.uMax;
    });

    // Final pier after last opening
    if (uEnd > cursor + 0.01) {
      placeSolidPiece('pier_end', cursor, uEnd, yBottom, yTop);
    }
  }

  private buildWindowAssembly(
    axis: 'x' | 'z',
    fixedCoord: number,
    wallThickness: number,
    op: WallOpening,
    isExterior: boolean
  ): void {
    const w = op.uMax - op.uMin;
    const h = op.yMax - op.yMin;
    const uMid = (op.uMin + op.uMax) * 0.5;
    const yMid = (op.yMin + op.yMax) * 0.5;

    const winRoot = new THREE.Group();
    if (axis === 'x') {
      winRoot.position.set(uMid, yMid, fixedCoord);
      if (fixedCoord < 0) winRoot.rotation.y = Math.PI;
    } else {
      winRoot.position.set(fixedCoord, yMid, uMid);
      winRoot.rotation.y = fixedCoord > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    this.group.add(winRoot);

    const frameDepth = wallThickness + 0.05;
    const frameThick = 0.065;

    // Outer wooden frame (top, bottom sill board, left, right)
    const addLocalBox = (
      parent: THREE.Object3D,
      bx: number,
      by: number,
      bz: number,
      px: number,
      py: number,
      pz: number,
      mat: THREE.Material
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bx, by, bz), mat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    addLocalBox(winRoot, w + 0.06, frameThick, frameDepth, 0, h * 0.5 - frameThick * 0.5, 0, this.darkTimberMat);
    addLocalBox(winRoot, w + 0.12, frameThick * 1.15, frameDepth + 0.06, 0, -h * 0.5 + frameThick * 0.5, 0, this.darkTimberMat);
    addLocalBox(winRoot, frameThick, h, frameDepth, -w * 0.5 + frameThick * 0.5, 0, 0, this.darkTimberMat);
    addLocalBox(winRoot, frameThick, h, frameDepth, w * 0.5 - frameThick * 0.5, 0, 0, this.darkTimberMat);

    const glassMat = op.frosted ? this.frostedGlassMat : this.windowGlassMat;
    const innerW = w - frameThick * 2;
    const innerH = h - frameThick * 2;

    if (op.operableWindow && innerW > 1.1) {
      // Split into 2 or 3 panes where right/center casement sash swings outward on [E]!
      const panes = innerW > 2.3 ? 3 : 2;
      const paneW = innerW / panes;

      for (let i = 0; i < panes; i++) {
        const px = -innerW * 0.5 + paneW * (i + 0.5);
        if (i > 0) {
          addLocalBox(winRoot, 0.045, innerH, frameDepth * 0.75, -innerW * 0.5 + paneW * i, 0, 0, this.darkTimberMat);
        }

        const isOperablePane = i === (panes === 3 ? 1 : 1);
        if (isOperablePane) {
          const pivot = new THREE.Group();
          pivot.position.set(px - paneW * 0.5 + 0.02, 0, 0.02);
          winRoot.add(pivot);

          const sashGroup = new THREE.Group();
          sashGroup.position.set(paneW * 0.5 - 0.02, 0, 0);
          pivot.add(sashGroup);

          // Casement sash timber trim + glass + brass latch handle
          addLocalBox(sashGroup, paneW - 0.03, 0.04, 0.045, 0, innerH * 0.5 - 0.02, 0, this.trimWoodMat);
          addLocalBox(sashGroup, paneW - 0.03, 0.04, 0.045, 0, -innerH * 0.5 + 0.02, 0, this.trimWoodMat);
          addLocalBox(sashGroup, 0.04, innerH - 0.04, 0.045, -paneW * 0.5 + 0.02, 0, 0, this.trimWoodMat);
          addLocalBox(sashGroup, 0.04, innerH - 0.04, 0.045, paneW * 0.5 - 0.02, 0, 0, this.trimWoodMat);
          addLocalBox(sashGroup, 0.025, 0.11, 0.045, paneW * 0.5 - 0.04, -0.05, -0.035, this.brassMat);

          const glass = new THREE.Mesh(new THREE.PlaneGeometry(paneW - 0.08, innerH - 0.08), glassMat);
          glass.castShadow = false;
          sashGroup.add(glass);

          const hingeState: AnimatedHinge = {
            id: op.id,
            pivot,
            isOpen: false,
            currentAngle: 0,
            openAngle: -0.92, // swings outward toward forest!
            isExteriorAperture: isExterior
          };
          this.hinges.push(hingeState);

          const worldPos = new THREE.Vector3();
          winRoot.updateMatrixWorld(true);
          pivot.getWorldPosition(worldPos);

          const labelName = op.label ?? 'Jendela';
          this.interactables.push({
            id: op.id,
            meshes: [sashGroup],
            position: worldPos,
            maxDistance: 2.8,
            getLabel: () => (hingeState.isOpen ? `Tutup ${labelName}` : `Buka ${labelName}`),
            onInteract: () => {
              hingeState.isOpen = !hingeState.isOpen;
              this.callbacks.onPlayDoorSound(worldPos, hingeState.isOpen, true);
            }
          });
        } else {
          const glass = new THREE.Mesh(new THREE.PlaneGeometry(paneW - 0.03, innerH), glassMat);
          glass.position.set(px, 0, 0);
          winRoot.add(glass);
        }
      }
    } else {
      // Fixed scenic picture window with subtle mullions
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), glassMat);
      winRoot.add(glass);
      if (innerW > 1.6) {
        addLocalBox(winRoot, 0.04, innerH, 0.05, 0, 0, 0, this.darkTimberMat);
      }
    }
  }

  private buildDoorAssembly(
    axis: 'x' | 'z',
    fixedCoord: number,
    wallThickness: number,
    op: WallOpening,
    isExterior: boolean
  ): void {
    const w = op.uMax - op.uMin;
    const h = op.yMax - op.yMin;
    const uMid = (op.uMin + op.uMax) * 0.5;

    const frameRoot = new THREE.Group();
    if (axis === 'x') {
      frameRoot.position.set(uMid, op.yMin, fixedCoord);
    } else {
      frameRoot.position.set(fixedCoord, op.yMin, uMid);
      frameRoot.rotation.y = Math.PI / 2;
    }
    this.group.add(frameRoot);

    const jambThick = 0.055;
    const frameDepth = wallThickness + 0.04;

    const addLocal = (
      parent: THREE.Object3D,
      bx: number,
      by: number,
      bz: number,
      px: number,
      py: number,
      pz: number,
      mat: THREE.Material
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bx, by, bz), mat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Door jambs & lintel casing
    addLocal(frameRoot, jambThick, h, frameDepth, -w * 0.5 + jambThick * 0.5, h * 0.5, 0, this.darkTimberMat);
    addLocal(frameRoot, jambThick, h, frameDepth, w * 0.5 - jambThick * 0.5, h * 0.5, 0, this.darkTimberMat);
    addLocal(frameRoot, w + 0.08, jambThick * 1.2, frameDepth + 0.02, 0, h - jambThick * 0.5, 0, this.darkTimberMat);

    // Door leaf dimensions
    const leafW = w - jambThick * 2 - 0.015;
    const leafH = h - jambThick - 0.015;
    const leafThick = 0.055;

    const hingeRight = Boolean(op.hingeAtMax);
    const pivot = new THREE.Group();
    pivot.position.set(hingeRight ? leafW * 0.5 : -leafW * 0.5, 0.01, 0);
    frameRoot.add(pivot);

    const doorGroup = new THREE.Group();
    doorGroup.position.set(hingeRight ? -leafW * 0.5 : leafW * 0.5, leafH * 0.5, 0);
    pivot.add(doorGroup);

    if (op.glassDoor) {
      // French timber-and-glass Balcony/Scenic door
      const stile = 0.12;
      addLocal(doorGroup, stile, leafH, leafThick, -leafW * 0.5 + stile * 0.5, 0, 0, this.trimWoodMat);
      addLocal(doorGroup, stile, leafH, leafThick, leafW * 0.5 - stile * 0.5, 0, 0, this.trimWoodMat);
      addLocal(doorGroup, leafW, 0.16, leafThick, 0, leafH * 0.5 - 0.08, 0, this.trimWoodMat);
      addLocal(doorGroup, leafW, 0.28, leafThick, 0, -leafH * 0.5 + 0.14, 0, this.trimWoodMat);
      addLocal(doorGroup, leafW - stile * 2, 0.035, leafThick * 0.8, 0, 0.12, 0, this.trimWoodMat);

      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(leafW - stile * 2, leafH - 0.42),
        this.windowGlassMat
      );
      pane.position.y = 0.06;
      doorGroup.add(pane);
    } else {
      // Rich solid oak/walnut paneled cabin door with upper viewing glass lite on Front Door
      addLocal(doorGroup, leafW, leafH, leafThick, 0, 0, 0, this.trimWoodMat);
      // Recessed/raised decorative panels
      addLocal(doorGroup, leafW * 0.72, leafH * 0.34, leafThick + 0.016, 0, -leafH * 0.24, 0, this.darkTimberMat);
      addLocal(doorGroup, leafW * 0.72, leafH * 0.34, leafThick + 0.016, 0, leafH * 0.2, 0, this.darkTimberMat);
    }

    // Dual-sided brass lever handles
    const handleX = hingeRight ? -leafW * 0.5 + 0.11 : leafW * 0.5 - 0.11;
    [-1, 1].forEach((side) => {
      addLocal(doorGroup, 0.035, 0.14, 0.015, handleX, -0.05, side * (leafThick * 0.5 + 0.008), this.brassMat);
      addLocal(
        doorGroup,
        0.11,
        0.022,
        0.022,
        handleX + (hingeRight ? 0.04 : -0.04),
        -0.03,
        side * (leafThick * 0.5 + 0.045),
        this.brassMat
      );
    });

    // Closed-door collision box (disabled when open so player walks cleanly through!)
    const colliderId = `door_col_${op.id}`;
    if (axis === 'x') {
      this.collision.addBox(
        colliderId,
        op.uMin,
        op.uMax,
        op.yMin,
        op.yMax,
        fixedCoord - 0.12,
        fixedCoord + 0.12,
        true
      );
    } else {
      this.collision.addBox(
        colliderId,
        fixedCoord - 0.12,
        fixedCoord + 0.12,
        op.yMin,
        op.yMax,
        op.uMin,
        op.uMax,
        true
      );
    }

    const dir = op.swingDir ?? 1;
    const hingeState: AnimatedHinge = {
      id: op.id,
      pivot,
      isOpen: false,
      currentAngle: 0,
      openAngle: dir * 1.58,
      colliderId,
      isExteriorAperture: isExterior
    };
    this.hinges.push(hingeState);

    const worldPos = new THREE.Vector3(
      axis === 'x' ? uMid : fixedCoord,
      op.yMin + 1.15,
      axis === 'x' ? fixedCoord : uMid
    );
    const labelName = op.label ?? 'Pintu';

    this.interactables.push({
      id: op.id,
      meshes: [doorGroup],
      position: worldPos,
      maxDistance: 2.75,
      getLabel: () => (hingeState.isOpen ? `Tutup ${labelName}` : `Buka ${labelName}`),
      onInteract: () => {
        hingeState.isOpen = !hingeState.isOpen;
        this.collision.setColliderEnabled(colliderId, !hingeState.isOpen);
        this.callbacks.onPlayDoorSound(worldPos, hingeState.isOpen, false);
      }
    });
  }

  private buildGroundFloorWalls(): void {
    const y0 = 0.32;
    const y1 = 3.72;
    const extThick = 0.22;

    // 1. SOUTH FRONT EXTERIOR WALL (Z = +5.50)
    this.buildWallWithOpenings({
      idPrefix: 'gf_front',
      axis: 'x',
      fixedCoord: 5.5,
      uStart: -7.0,
      uEnd: 7.0,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_living_front',
          uMin: -5.75,
          uMax: -1.65,
          yMin: 1.02,
          yMax: 3.05,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Ruang Tamu'
        },
        {
          id: 'door_front_main',
          uMin: -0.68,
          uMax: 0.68,
          yMin: y0,
          yMax: 2.64,
          kind: 'door',
          glassDoor: false,
          swingDir: 1, // swings cleanly inward-left
          label: 'Pintu Utama'
        },
        {
          id: 'win_dining_front',
          uMin: 1.65,
          uMax: 5.75,
          yMin: 1.02,
          yMax: 3.05,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Ruang Makan'
        }
      ]
    });

    // 2. NORTH BACK EXTERIOR WALL (Z = -5.50)
    // Note: X: -4.7..-2.3 is solid timber accent wall behind the Widescreen TV!
    this.buildWallWithOpenings({
      idPrefix: 'gf_back',
      axis: 'x',
      fixedCoord: -5.5,
      uStart: -7.0,
      uEnd: 7.0,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_living_nw',
          uMin: -6.15,
          uMax: -4.85,
          yMin: 0.95,
          yMax: 3.05,
          kind: 'window'
        },
        {
          id: 'win_hall_back',
          uMin: -0.85,
          uMax: 2.15,
          yMin: 0.9,
          yMax: 3.1,
          kind: 'window'
        },
        {
          id: 'win_bath_north',
          uMin: 5.2,
          uMax: 6.45,
          yMin: 2.15,
          yMax: 3.05,
          kind: 'window',
          frosted: true
        }
      ]
    });

    // 3. WEST EXTERIOR WALL (X = -7.00) — flanking the Stone Fireplace (Z: -1.85..+0.85)
    this.buildWallWithOpenings({
      idPrefix: 'gf_west',
      axis: 'z',
      fixedCoord: -7.0,
      uStart: -5.5,
      uEnd: 5.5,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_living_west_n',
          uMin: -4.45,
          uMax: -2.05,
          yMin: 0.95,
          yMax: 3.05,
          kind: 'window'
        },
        {
          id: 'win_living_west_s',
          uMin: 1.05,
          uMax: 4.35,
          yMin: 0.95,
          yMax: 3.05,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Barat Hutan'
        }
      ]
    });

    // 4. EAST EXTERIOR WALL (X = +7.00) — Bathroom, Kitchen Sink Window & Dining Window
    this.buildWallWithOpenings({
      idPrefix: 'gf_east',
      axis: 'z',
      fixedCoord: 7.0,
      uStart: -5.5,
      uEnd: 5.5,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_bath_east',
          uMin: -4.5,
          uMax: -3.1,
          yMin: 2.15,
          yMax: 3.05,
          kind: 'window',
          frosted: true
        },
        {
          id: 'win_kitchen_sink',
          uMin: -0.85,
          uMax: 1.45,
          yMin: 1.36,
          yMax: 2.95,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Dapur'
        },
        {
          id: 'win_dining_east',
          uMin: 2.15,
          uMax: 4.45,
          yMin: 1.0,
          yMax: 3.05,
          kind: 'window'
        }
      ]
    });

    // 5. GROUND FLOOR BATHROOM INTERIOR PARTITIONS
    // West Bathroom Partition (X = +2.40, Z: -5.39..-2.30)
    this.buildWallWithOpenings({
      idPrefix: 'gf_bath_west',
      axis: 'z',
      fixedCoord: 2.4,
      uStart: -5.39,
      uEnd: -2.3,
      yBottom: y0,
      yTop: y1,
      thickness: 0.16,
      material: this.intWoodWallMat,
      isExterior: false,
      openings: []
    });

    // South Bathroom Partition (Z = -2.30, X: +2.40..+6.89) with Bathroom Door at X: 2.85..3.90
    this.buildWallWithOpenings({
      idPrefix: 'gf_bath_south',
      axis: 'x',
      fixedCoord: -2.3,
      uStart: 2.4,
      uEnd: 6.89,
      yBottom: y0,
      yTop: y1,
      thickness: 0.16,
      material: this.intWoodWallMat,
      isExterior: false,
      openings: [
        {
          id: 'door_bathroom',
          uMin: 2.85,
          uMax: 3.9,
          yMin: y0,
          yMax: 2.52,
          kind: 'door',
          swingDir: -1, // swings inward into open bathroom space
          label: 'Pintu Kamar Mandi'
        }
      ]
    });
  }

  private buildSecondFloorSlabAndStairs(): void {
    // Second Floor Slab (Y: 3.72 -> 3.92) with exact stairwell opening X: [0.72, 2.38], Z: [-3.40, +1.10]
    const slabThick = 0.2;
    const slabMidY = 3.82;

    // West major slab (X: -7.00..+0.72, Z: -5.50..+5.50)
    this.addBoxMesh(7.72, slabThick, 11.0, -3.14, slabMidY, 0, this.floorWoodMat);
    // East major slab (X: +2.38..+7.00, Z: -5.50..+5.50)
    this.addBoxMesh(4.62, slabThick, 11.0, 4.69, slabMidY, 0, this.floorWoodMat);
    // North top-of-stairs landing slab (X: +0.72..+2.38, Z: -5.50..-3.40)
    this.addBoxMesh(1.66, slabThick, 2.1, 1.55, slabMidY, -4.45, this.floorWoodMat);
    // South gallery bridge slab (X: +0.72..+2.38, Z: +1.10..+5.50)
    this.addBoxMesh(1.66, slabThick, 4.4, 1.55, slabMidY, 3.3, this.floorWoodMat);

    this.collision.addFloorSlab({
      minX: -7.0,
      maxX: 7.0,
      minZ: -5.5,
      maxZ: 5.5,
      topY: 3.92,
      surface: 'wood',
      hole: {
        minX: 0.72,
        maxX: 2.38,
        minZ: -3.4,
        maxZ: 1.1
      }
    });

    // Exposed Ground Floor Ceiling Timber Beams (batched into 1 single draw call!)
    const ceilingBeamGeos: THREE.BufferGeometry[] = [];
    for (let z = -4.2; z <= 4.5; z += 1.75) {
      const b1 = new THREE.BoxGeometry(7.6, 0.16, 0.16);
      b1.translate(-3.15, 3.64, z);
      ceilingBeamGeos.push(b1);
      if (z > 1.2 || z < -3.5) {
        const b2 = new THREE.BoxGeometry(6.2, 0.16, 0.16);
        b2.translate(3.8, 3.64, z);
        ceilingBeamGeos.push(b2);
      } else {
        const b2 = new THREE.BoxGeometry(4.45, 0.16, 0.16);
        b2.translate(4.65, 3.64, z);
        ceilingBeamGeos.push(b2);
      }
    }
    const mergedBeams = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(ceilingBeamGeos, false), this.darkTimberMat);
    mergedBeams.receiveShadow = true;
    ceilingBeamGeos.forEach((g) => g.dispose());
    this.group.add(mergedBeams);

    // SOLID OAK STAIRCASE (batched treads & risers: 2 draw calls instead of 36!)
    const steps = 18;
    const startZ = 1.8;
    const endZ = -3.4;
    const startY = 0.32;
    const endY = 3.92;
    const stepRun = (startZ - endZ) / steps; // 0.2889m
    const stepRise = (endY - startY) / steps; // 0.20m
    const stairW = 1.56;
    const stairCenterX = 1.54;

    const treadGeos: THREE.BufferGeometry[] = [];
    const riserGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < steps; i++) {
      const treadY = startY + (i + 1) * stepRise;
      const treadZ = startZ - (i + 0.5) * stepRun;
      const tg = new THREE.BoxGeometry(stairW, 0.048, stepRun + 0.035);
      tg.translate(stairCenterX, treadY - 0.024, treadZ);
      treadGeos.push(tg);

      const rg = new THREE.BoxGeometry(stairW - 0.04, stepRise, 0.025);
      rg.translate(stairCenterX, treadY - stepRise * 0.5, treadZ + stepRun * 0.5 - 0.01);
      riserGeos.push(rg);
    }
    const mergedTreads = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(treadGeos, false), this.trimWoodMat);
    mergedTreads.castShadow = true;
    mergedTreads.receiveShadow = true;
    const mergedRisers = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(riserGeos, false), this.intWoodWallMat);
    mergedRisers.receiveShadow = true;
    treadGeos.forEach((g) => g.dispose());
    riserGeos.forEach((g) => g.dispose());
    this.group.add(mergedTreads, mergedRisers);

    // Sloped Stair Stringers & Handrail along open West side (X = 0.74) & East side (X = 2.34)
    const runLen = startZ - endZ;
    const riseLen = endY - startY;
    const hyp = Math.hypot(runLen, riseLen);
    const slopeAngle = Math.atan2(riseLen, runLen);

    [0.75, 2.33].forEach((sx) => {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, hyp + 0.2), this.darkTimberMat);
      stringer.position.set(sx, (startY + endY) * 0.5 - 0.08, (startZ + endZ) * 0.5);
      stringer.rotation.x = slopeAngle;
      stringer.castShadow = true;
      this.group.add(stringer);
    });

    // Sloped Handrail on West open side (X = 0.74) & East open portion
    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, hyp + 0.15), this.darkTimberMat);
    handrail.position.set(0.74, (startY + endY) * 0.5 + 0.92, (startZ + endZ) * 0.5);
    handrail.rotation.x = slopeAngle;
    handrail.castShadow = true;
    this.group.add(handrail);

    const stairBalusters: THREE.BufferGeometry[] = [];
    for (let b = 0; b <= 12; b++) {
      const t = b / 12;
      const bz = startZ - t * runLen;
      const by = startY + t * riseLen;
      const bg = new THREE.BoxGeometry(0.045, 0.92, 0.045);
      bg.translate(0.74, by + 0.46, bz);
      stairBalusters.push(bg);
    }
    const mergedStairBal = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(stairBalusters, false), this.darkTimberMat);
    stairBalusters.forEach((g) => g.dispose());
    this.group.add(mergedStairBal);

    // Neat Under-Stair Enclosed Timber Closet strictly under the high north end (Z: -3.40..-2.35, Y: 0.32..2.05)
    // At Z = -2.35, stair tread height is 3.19m — over 1.14m above this 2.05m closet top, so 0% obstruction on stairs!
    this.addBoxMesh(1.62, 1.73, 1.05, 1.55, 1.185, -2.875, this.intWoodWallMat);
    this.collision.addBox('under_stair_closet', 0.71, 2.38, 0.32, 2.05, -3.4, -2.35);

    // Side rail collider preventing stepping sideways off stairs
    this.collision.addBox('stair_west_rail', 0.68, 0.77, 0.32, 4.95, -3.4, 1.82);
    this.collision.addBox('stair_east_rail', 2.31, 2.42, 0.32, 4.95, -2.35, 1.82);

    // Upstairs Stairwell Guardrail around Floor 2 opening (X: 0.70, Z: -3.40..+1.14 and Z: +1.14, X: 0.70..2.40)
    this.addBoxMesh(0.08, 1.04, 4.56, 0.7, 3.92 + 0.52, -1.13, this.darkTimberMat);
    this.addBoxMesh(1.72, 1.04, 0.08, 1.55, 3.92 + 0.52, 1.13, this.darkTimberMat);
    this.addBoxMesh(0.08, 1.04, 3.45, 2.39, 3.92 + 0.52, -0.58, this.darkTimberMat);
    this.collision.addBox('f2_stair_guard_s', 0.68, 2.42, 3.92, 5.2, 1.07, 1.19);
    this.collision.addBox('f2_stair_guard_e', 2.35, 2.44, 3.92, 5.2, -2.35, 1.15);

    // Register smooth continuous StairRamp
    this.collision.addStairRamp({
      minX: 0.75,
      maxX: 2.32,
      startZ,
      endZ,
      startY,
      endY,
      surface: 'wood'
    });
  }

  private buildSecondFloorWallsAndBalcony(): void {
    const y0 = 3.92;
    const y1 = 6.32;
    const extThick = 0.22;

    // 1. FLOOR 2 SOUTH FRONT WALL (Z = +5.50) — Balcony Glass Door & Panoramic Forest Windows
    this.buildWallWithOpenings({
      idPrefix: 'f2_front',
      axis: 'x',
      fixedCoord: 5.5,
      uStart: -7.0,
      uEnd: 7.0,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_bed_front',
          uMin: -5.65,
          uMax: -3.55,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window'
        },
        {
          id: 'win_balcony_left',
          uMin: -2.95,
          uMax: -1.35,
          yMin: 4.55,
          yMax: 6.08,
          kind: 'window'
        },
        {
          id: 'door_balcony',
          uMin: -0.62,
          uMax: 0.62,
          yMin: y0,
          yMax: 6.14,
          kind: 'door',
          glassDoor: true,
          swingDir: -1, // swings outward/inward cleanly without blocking gallery
          label: 'Pintu Balkon Hutan'
        },
        {
          id: 'win_balcony_right',
          uMin: 1.05,
          uMax: 3.05,
          yMin: 4.55,
          yMax: 6.08,
          kind: 'window'
        },
        {
          id: 'win_reading_front',
          uMin: 3.75,
          uMax: 5.75,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Ruang Baca'
        }
      ]
    });

    // 2. FLOOR 2 NORTH BACK WALL (Z = -5.50)
    this.buildWallWithOpenings({
      idPrefix: 'f2_back',
      axis: 'x',
      fixedCoord: -5.5,
      uStart: -7.0,
      uEnd: 7.0,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_bed_back',
          uMin: -6.15,
          uMax: -4.95,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window'
        },
        {
          id: 'win_landing_back',
          uMin: -0.5,
          uMax: 2.4,
          yMin: 4.65,
          yMax: 6.08,
          kind: 'window'
        },
        {
          id: 'win_reading_back',
          uMin: 3.4,
          uMax: 5.6,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window'
        }
      ]
    });

    // 3. FLOOR 2 WEST WALL (X = -7.00) — Master Bedroom Scenic Forest Windows
    this.buildWallWithOpenings({
      idPrefix: 'f2_west',
      axis: 'z',
      fixedCoord: -7.0,
      uStart: -5.5,
      uEnd: 5.5,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_bed_west_n',
          uMin: -4.35,
          uMax: -2.45,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window'
        },
        {
          id: 'win_bed_west_s',
          uMin: 1.75,
          uMax: 4.35,
          yMin: 4.72,
          yMax: 6.05,
          kind: 'window',
          operableWindow: true,
          label: 'Jendela Kamar Tidur'
        }
      ]
    });

    // 4. FLOOR 2 EAST WALL (X = +7.00) — Reading Lounge Forest Treetop Windows
    this.buildWallWithOpenings({
      idPrefix: 'f2_east',
      axis: 'z',
      fixedCoord: 7.0,
      uStart: -5.5,
      uEnd: 5.5,
      yBottom: y0,
      yTop: y1,
      thickness: extThick,
      material: this.extWoodMat,
      isExterior: true,
      openings: [
        {
          id: 'win_reading_east',
          uMin: 0.4,
          uMax: 4.1,
          yMin: 4.68,
          yMax: 6.05,
          kind: 'window'
        }
      ]
    });

    // 5. MASTER BEDROOM PARTITION WALL (X = -1.20, Z: -5.39..+5.39) rising cleanly to cathedral roof!
    const roofAtPartition = 9.82 - Math.abs(-1.2) * 0.5; // y = 9.22
    this.buildWallWithOpenings({
      idPrefix: 'f2_bed_partition',
      axis: 'z',
      fixedCoord: -1.2,
      uStart: -5.39,
      uEnd: 5.39,
      yBottom: y0,
      yTop: 6.32,
      thickness: 0.16,
      material: this.intWoodWallMat,
      isExterior: false,
      openings: [
        {
          id: 'door_bedroom',
          uMin: -4.65,
          uMax: -3.55,
          yMin: y0,
          yMax: 6.12,
          kind: 'door',
          swingDir: -1, // swings cleanly into bedroom entry foyer
          label: 'Pintu Kamar Tidur'
        }
      ]
    });
    // Upper partition filler up to cathedral slope
    this.addBoxMesh(0.16, roofAtPartition - 6.32, 10.78, -1.2, (6.32 + roofAtPartition) * 0.5, 0, this.intWoodWallMat);

    // 6. SECOND FLOOR OUTDOOR FOREST BALCONY (X: -3.45..+3.45, Z: +5.50..+8.15, topY = 3.92)
    this.addBoxMesh(6.9, 0.2, 2.65, 0, 3.82, 6.825, this.floorWoodMat);
    this.collision.addFloorSlab({
      minX: -3.45,
      maxX: 3.45,
      minZ: 5.5,
      maxZ: 8.15,
      topY: 3.92,
      surface: 'wood'
    });

    // Tempered-glass & dark walnut balcony balustrade (height = 1.08m)
    // Front railing (Z = 8.10)
    this.addBoxMesh(6.9, 0.08, 0.09, 0, 3.92 + 1.06, 8.1, this.darkTimberMat);
    this.addBoxMesh(6.9, 0.08, 0.09, 0, 3.92 + 0.1, 8.1, this.darkTimberMat);
    const balGlassFront = new THREE.Mesh(new THREE.PlaneGeometry(6.65, 0.88), this.windowGlassMat);
    balGlassFront.position.set(0, 3.92 + 0.58, 8.1);
    this.group.add(balGlassFront);

    [-3.4, -1.7, 0, 1.7, 3.4].forEach((px) => {
      this.addBoxMesh(0.12, 1.12, 0.12, px, 3.92 + 0.56, 8.1, this.darkTimberMat);
    });

    // Side railings (X = ±3.40, Z: 5.55..8.10)
    [-3.4, 3.4].forEach((sx) => {
      this.addBoxMesh(0.09, 0.08, 2.6, sx, 3.92 + 1.06, 6.82, this.darkTimberMat);
      this.addBoxMesh(0.09, 0.08, 2.6, sx, 3.92 + 0.1, 6.82, this.darkTimberMat);
      const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 0.88), this.windowGlassMat);
      sideGlass.rotation.y = Math.PI / 2;
      sideGlass.position.set(sx, 3.92 + 0.58, 6.82);
      this.group.add(sideGlass);
    });

    // Safe balcony railing colliders (tall enough to prevent accidental jump-offs)
    this.collision.addBox('balcony_rail_front', -3.5, 3.5, 3.92, 5.75, 8.02, 8.22);
    this.collision.addBox('balcony_rail_west', -3.5, -3.32, 3.92, 5.75, 5.5, 8.2);
    this.collision.addBox('balcony_rail_east', 3.32, 3.5, 3.92, 5.75, 5.5, 8.2);
  }

  private buildGableRoofAndChimney(): void {
    // Triangular Gable End Walls at Z = +5.50 (Front) and Z = -5.50 (Back), from (X = ±7.0, Y = 6.32) to (X = 0, Y = 9.82)
    const buildGableTriangle = (zCoord: number) => {
      const shape = new THREE.Shape();
      shape.moveTo(-7.05, 6.32);
      shape.lineTo(7.05, 6.32);
      shape.lineTo(0, 9.82);
      shape.closePath();

      // Trapezoidal upper gable glass window hole for iconic warm cabin glow!
      const hole = new THREE.Path();
      hole.moveTo(-1.85, 6.72);
      hole.lineTo(1.85, 6.72);
      hole.lineTo(0, 8.75);
      hole.closePath();
      shape.holes.push(hole);

      const extrude = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });
      extrude.translate(0, 0, zCoord - 0.11);
      // Scale UVs nicely for wood texture
      const uv = extrude.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * 0.22, uv.getY(i) * 0.22);
      }

      const gableWall = new THREE.Mesh(extrude, this.extWoodMat);
      gableWall.castShadow = true;
      gableWall.receiveShadow = true;
      this.group.add(gableWall);

      // Upper Gable Triangular Glass & Timber Mullions
      const glassShape = new THREE.Shape();
      glassShape.moveTo(-1.85, 6.72);
      glassShape.lineTo(1.85, 6.72);
      glassShape.lineTo(0, 8.75);
      glassShape.closePath();
      const glassGeo = new THREE.ShapeGeometry(glassShape);
      const glassMesh = new THREE.Mesh(glassGeo, this.windowGlassMat);
      glassMesh.position.z = zCoord;
      this.group.add(glassMesh);

      // Vertical center timber mullion & base sill in gable window
      this.addBoxMesh(0.08, 2.05, 0.26, 0, 7.74, zCoord, this.darkTimberMat);
      this.addBoxMesh(3.8, 0.09, 0.28, 0, 6.72, zCoord, this.darkTimberMat);
    };

    buildGableTriangle(5.5);
    buildGableTriangle(-5.5);

    // MAIN PITCHED A-GABLE ROOF SLOPES
    // Peak at (X = 0, Y = 9.86), Eaves at (X = ±7.80, Y = 5.96) -> dx = 7.80, dy = 3.90 (exact 0.5 slope!)
    // Z span: -6.15 to +8.55 (14.70m long — covers entire cabin AND shelters the 2nd floor front balcony!)
    const dx = 7.85;
    const dy = 3.925;
    const slopeLen = Math.hypot(dx, dy);
    const roofAngle = Math.atan2(dy, dx);
    const roofZLen = 14.75;
    const roofCenterZ = 1.2;

    [-1, 1].forEach((side) => {
      const slopeGroup = new THREE.Group();
      slopeGroup.position.set(side * (dx * 0.5), 9.86 - dy * 0.5, roofCenterZ);
      slopeGroup.rotation.z = -side * roofAngle;

      // Outer dark architectural shingles
      const outerRoof = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.14, roofZLen), this.roofMat);
      outerRoof.position.y = 0.09;
      outerRoof.castShadow = true;
      outerRoof.receiveShadow = true;
      slopeGroup.add(outerRoof);

      // Warm honey-cedar cathedral ceiling underside planks
      const innerCeiling = new THREE.Mesh(new THREE.BoxGeometry(slopeLen - 0.08, 0.06, roofZLen - 0.06), this.floorWoodMat);
      innerCeiling.position.y = -0.01;
      innerCeiling.receiveShadow = true;
      slopeGroup.add(innerCeiling);

      // Eave fascia trim board
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, roofZLen + 0.04), this.darkTimberMat);
      fascia.position.set(side * (slopeLen * 0.5), 0.02, 0);
      slopeGroup.add(fascia);

      this.group.add(slopeGroup);
    });

    // Central Cathedral Ridge Beam & Exposed Rafters
    this.addBoxMesh(0.24, 0.28, roofZLen, 0, 9.74, roofCenterZ, this.darkTimberMat);

    const rafterGeos: THREE.BufferGeometry[] = [];
    for (let z = -5.4; z <= 8.2; z += 1.92) {
      [-1, 1].forEach((side) => {
        const rg = new THREE.BoxGeometry(slopeLen - 0.3, 0.16, 0.14);
        rg.rotateZ(-side * roofAngle);
        rg.translate(side * (dx * 0.5), 9.72 - dy * 0.5, z);
        rafterGeos.push(rg);
      });
    }
    const mergedRafters = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(rafterGeos, false), this.darkTimberMat);
    mergedRafters.receiveShadow = true;
    rafterGeos.forEach((g) => g.dispose());
    this.group.add(mergedRafters);

    // Two Dramatic Front Timber Support Columns from Front Porch Corners / Balcony Posts up to Extended Gable Roof!
    [-3.4, 3.4].forEach((bx) => {
      const roofYAtX = 9.82 - Math.abs(bx) * 0.5;
      const postH = roofYAtX - 3.92;
      this.addBoxMesh(0.2, postH, 0.2, bx, 3.92 + postH * 0.5, 8.1, this.darkTimberMat);
    });

    // Lower Side Porch Roof Wings (sheltering left & right porch wings X: -7.50..-3.32 and +3.32..+7.50, Z: 5.45..8.68)
    // Positioned at Y = 3.84 so inner edge meets the 3.82 balcony slab seamlessly with zero sky gap!
    [-5.42, 5.42].forEach((wx) => {
      const wingGroup = new THREE.Group();
      wingGroup.position.set(wx, 3.84, 7.06);
      wingGroup.rotation.x = 0.08;
      const wingTop = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.14, 3.35), this.roofMat);
      wingTop.castShadow = true;
      wingTop.receiveShadow = true;
      const wingSoffit = new THREE.Mesh(new THREE.BoxGeometry(4.26, 0.06, 3.3), this.floorWoodMat);
      wingSoffit.position.y = -0.09;
      wingGroup.add(wingTop, wingSoffit);
      this.group.add(wingGroup);
    });

    // EXTERIOR STONE CHIMNEY STACK (West Wall X: -7.88..-6.95, Z: -1.35..+0.35, rising to Y = 10.65!)
    this.addBoxMesh(0.95, 10.5, 1.7, -7.42, 5.25, -0.5, this.stoneMat);
    // Stone chimney crown cap & flue pot
    this.addBoxMesh(1.15, 0.18, 1.9, -7.42, 10.55, -0.5, this.darkTimberMat);
    const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.45, 12), this.ironMat);
    flue.position.set(-7.42, 10.82, -0.5);
    this.group.add(flue);
    this.collision.addBox('ext_chimney', -7.95, -6.95, 0, 5.0, -1.4, 0.4);
  }

  private buildPorchAndBalconyDetails(): void {
    // Ground Floor Front Porch Columns & Railings (Z = +8.48, X: -7.0..+7.0, wide welcoming gap at steps X: -1.95..+1.95)
    const columnXs = [-6.92, -3.4, -1.95, 1.95, 3.4, 6.92];
    columnXs.forEach((cx) => {
      const colH = Math.abs(cx) <= 3.45 ? 3.55 : 3.42;
      this.addBoxMesh(0.2, colH, 0.2, cx, 0.32 + colH * 0.5, 8.45, this.darkTimberMat);
      this.collision.addBox(`porch_col_${cx}`, cx - 0.13, cx + 0.13, 0.32, 3.6, 8.32, 8.58);
    });

    const porchBalusterGeos: THREE.BufferGeometry[] = [];
    // Porch Front Timber Railings (Left X: -6.92..-1.95, Right X: +1.95..+6.92)
    [
      [-6.92, -1.95],
      [1.95, 6.92]
    ].forEach(([x0, x1], idx) => {
      const span = x1 - x0;
      const midX = (x0 + x1) * 0.5;
      this.addBoxMesh(span, 0.08, 0.09, midX, 0.32 + 0.96, 8.45, this.darkTimberMat);
      this.addBoxMesh(span, 0.07, 0.08, midX, 0.32 + 0.12, 8.45, this.darkTimberMat);
      for (let bx = x0 + 0.28; bx < x1 - 0.2; bx += 0.28) {
        const bg = new THREE.BoxGeometry(0.045, 0.82, 0.045);
        bg.translate(bx, 0.32 + 0.54, 8.45);
        porchBalusterGeos.push(bg);
      }
      this.collision.addBox(`porch_rail_f_${idx}`, x0, x1, 0.32, 1.6, 8.36, 8.55);
    });

    // Porch East & West Side Railings (X = ±6.92, Z: 5.55..8.45)
    [-6.92, 6.92].forEach((sx, idx) => {
      this.addBoxMesh(0.09, 0.08, 2.9, sx, 0.32 + 0.96, 7.0, this.darkTimberMat);
      this.addBoxMesh(0.08, 0.07, 2.9, sx, 0.32 + 0.12, 7.0, this.darkTimberMat);
      for (let bz = 5.8; bz < 8.3; bz += 0.28) {
        const bg = new THREE.BoxGeometry(0.045, 0.82, 0.045);
        bg.translate(sx, 0.32 + 0.54, bz);
        porchBalusterGeos.push(bg);
      }
      this.collision.addBox(`porch_rail_side_${idx}`, sx - 0.08, sx + 0.08, 0.32, 1.6, 5.55, 8.5);
    });

    const mergedPorchBalusters = new THREE.Mesh(
      BufferGeometryUtils.mergeGeometries(porchBalusterGeos, false),
      this.trimWoodMat
    );
    mergedPorchBalusters.castShadow = true;
    mergedPorchBalusters.receiveShadow = true;
    porchBalusterGeos.forEach((g) => g.dispose());
    this.group.add(mergedPorchBalusters);

    // WARM GLOWING PORCH LANTERNS (Lampu Teras Hangat) + Balcony Sconce
    const createWallLantern = (lx: number, ly: number, lz: number, addLight: boolean) => {
      const lGroup = new THREE.Group();
      lGroup.position.set(lx, ly, lz);

      const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.03), this.ironMat);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.16), this.ironMat);
      arm.position.set(0, 0.05, 0.08);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.1, 4), this.ironMat);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 0.12, 0.15);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: '#ffe2b8',
        emissive: new THREE.Color('#ff9d3b'),
        emissiveIntensity: 2.6,
        roughness: 0.2
      });
      this.porchBulbMats.push(bulbMat);

      const glassBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14), bulbMat);
      glassBody.position.set(0, -0.02, 0.15);

      lGroup.add(backplate, arm, cap, glassBody);
      this.group.add(lGroup);

      if (addLight) {
        const pt = new THREE.PointLight('#ffaa4c', 3.4, 10.5, 1.6);
        pt.position.set(lx, ly - 0.05, lz + 0.32);
        this.group.add(pt);
        this.porchPointLights.push(pt);
      }
    };

    createWallLantern(-1.12, 2.25, 5.62, true);
    createWallLantern(1.12, 2.25, 5.62, true);
    createWallLantern(-0.98, 5.75, 5.62, true);
    createWallLantern(0.98, 5.75, 5.62, false);

    // Porch Light Switch next to front door
    const swMesh = this.addBoxMesh(0.09, 0.14, 0.03, 0.92, 1.48, 5.63, this.ironMat);
    this.interactables.push({
      id: 'switch_porch_lights',
      meshes: [swMesh],
      position: new THREE.Vector3(0.92, 1.48, 5.65),
      maxDistance: 2.4,
      getLabel: () => (this.porchLightsOn ? 'Matikan Lampu Teras' : 'Nyalakan Lampu Teras'),
      onInteract: () => {
        this.porchLightsOn = !this.porchLightsOn;
        this.porchPointLights.forEach((l) => (l.intensity = this.porchLightsOn ? 3.4 : 0));
        this.porchBulbMats.forEach((m) => (m.emissiveIntensity = this.porchLightsOn ? 2.6 : 0.05));
        this.callbacks.onPlaySwitchSound(new THREE.Vector3(0.92, 1.48, 5.65));
      }
    });

    // FRONT PORCH RELAXING LOUNGE CHAIRS (Teras depan dengan kursi santai & meja bunga!)
    this.buildOutdoorLoungeChair('porch_chair_w', -4.2, 0.32, 6.85, 0.35, 'Duduk di Kursi Teras');
    this.buildOutdoorLoungeChair('porch_chair_e', -2.5, 0.32, 6.95, -0.35, 'Duduk di Kursi Teras');

    // Small round porch wooden side table between the two chairs (exact base at y = 0.32, top at y = 0.84)
    const pTableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 18), this.trimWoodMat);
    pTableTop.position.set(-3.35, 0.32 + 0.5, 6.75);
    pTableTop.castShadow = true;
    pTableTop.receiveShadow = true;
    const pTableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.48, 10), this.darkTimberMat);
    pTableLeg.position.set(-3.35, 0.32 + 0.24, 6.75);
    const pTableBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 14), this.darkTimberMat);
    pTableBase.position.set(-3.35, 0.32 + 0.015, 6.75);
    this.group.add(pTableTop, pTableLeg, pTableBase);
    this.collision.addCenteredBox('porch_side_table', -3.35, 0.6, 6.75, 0.72, 0.6, 0.72);

    // Vase of wildflowers & white lilies resting flush on porch table (y = 0.84)
    const porchVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_porch',
      title: 'Bunga Lili & Bunga Liar Teras',
      description: 'Rangkaian bunga segar di meja teras kayu menghadap taman hujan.',
      vaseColor: '#d8cfc0',
      flowers: [
        { species: 'white_lily', color: '#fcfaf2' },
        { species: 'wildflower', color: '#8e6be6' },
        { species: 'rose', color: '#e56b81' }
      ],
      worldPosition: new THREE.Vector3(-3.35, 0.84, 6.75),
      scale: 0.92
    });
    this.group.add(porchVase);

    // SECOND FLOOR BALCONY LOUNGE CHAIRS & BISTRO TABLE (y = 3.92)
    this.buildOutdoorLoungeChair('balcony_chair_l', -1.85, 3.92, 6.95, 0.25, 'Duduk di Kursi Balkon');
    this.buildOutdoorLoungeChair('balcony_chair_r', 1.85, 3.92, 6.95, -0.25, 'Duduk di Kursi Balkon');

    const bTableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 18), this.trimWoodMat);
    bTableTop.position.set(1.05, 3.92 + 0.52, 7.15);
    bTableTop.castShadow = true;
    const bTableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.5, 10), this.darkTimberMat);
    bTableLeg.position.set(1.05, 3.92 + 0.25, 7.15);
    const bTableBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 14), this.darkTimberMat);
    bTableBase.position.set(1.05, 3.92 + 0.015, 7.15);
    this.group.add(bTableTop, bTableLeg, bTableBase);
    this.collision.addCenteredBox('balcony_table', 1.05, 4.2, 7.15, 0.75, 0.6, 0.75);

    const balconyVase = this.flowers.createIndoorVaseBouquet({
      id: 'vase_balcony',
      title: 'Vas Tulip Balkon Hutan',
      description: 'Bunga tulip segar di balkon lantai dua dengan pemandangan puncak pohon pinus dan pegunungan.',
      vaseColor: '#7a8f7d',
      flowers: [
        { species: 'tulip', color: '#e85a4f' },
        { species: 'tulip', color: '#f4c430' },
        { species: 'white_lily', color: '#fbf9f2' }
      ],
      worldPosition: new THREE.Vector3(1.05, 3.92 + 0.54, 7.15),
      scale: 0.9
    });
    this.group.add(balconyVase);
  }

  private buildOutdoorLoungeChair(
    id: string,
    x: number,
    floorY: number,
    z: number,
    rotY: number,
    sitLabel: string
  ): void {
    const chair = new THREE.Group();
    chair.position.set(x, floorY, z);
    chair.rotation.y = rotY;

    const cushionMat = new THREE.MeshStandardMaterial({
      map: this.textures.fabricSofa.map,
      normalMap: this.textures.fabricSofa.normalMap,
      color: '#d9cfc1',
      roughness: 0.85
    });

    const part = (w: number, h: number, d: number, px: number, py: number, pz: number, mat: THREE.Material, rx = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py, pz);
      m.rotation.x = rx;
      m.castShadow = true;
      m.receiveShadow = true;
      chair.add(m);
    };

    // 4 solid legs grounded strictly at local y = 0!
    [
      [-0.33, -0.3],
      [0.33, -0.3],
      [-0.33, 0.3],
      [0.33, 0.3]
    ].forEach(([lx, lz]) => {
      part(0.065, 0.42, 0.065, lx, 0.21, lz, this.darkTimberMat);
    });
    // Seat frame + cushion
    part(0.74, 0.06, 0.68, 0, 0.4, 0, this.trimWoodMat);
    part(0.66, 0.1, 0.62, 0, 0.48, 0.02, cushionMat);
    // Angled backrest + back cushion
    part(0.72, 0.54, 0.06, 0, 0.72, -0.29, this.trimWoodMat, -0.18);
    part(0.64, 0.46, 0.09, 0, 0.73, -0.23, cushionMat, -0.18);
    // Wide rustic wooden armrests
    part(0.1, 0.04, 0.68, -0.35, 0.6, 0.02, this.trimWoodMat);
    part(0.1, 0.04, 0.68, 0.35, 0.6, 0.02, this.trimWoodMat);
    part(0.06, 0.18, 0.06, -0.33, 0.5, 0.28, this.darkTimberMat);
    part(0.06, 0.18, 0.06, 0.33, 0.5, 0.28, this.darkTimberMat);

    this.group.add(chair);
    this.collision.addCenteredBox(id, x, floorY + 0.48, z, 0.8, 0.96, 0.76);

    const seatWorld = new THREE.Vector3(x, floorY + 1.16, z + 0.05);
    const exitOffset = new THREE.Vector3(Math.sin(rotY) * 0.95, 0, Math.cos(rotY) * 0.95);
    this.interactables.push({
      id: `sit_${id}`,
      meshes: [chair],
      position: new THREE.Vector3(x, floorY + 0.55, z),
      maxDistance: 2.5,
      getLabel: () => sitLabel,
      onInteract: () =>
        this.callbacks.onSit({
          seatPos: seatWorld,
          lookYaw: Math.PI - rotY, // look out toward forest & rain!
          lookPitch: -0.04,
          exitPos: new THREE.Vector3(x + exitOffset.x, floorY, z + exitOffset.z),
          label: sitLabel
        })
    });
  }

  public update(time: number, dt: number, weather: WeatherState): void {
    this.windowUniforms.uTime.value = time;
    // Raindrops remain visible on window glass during Rain AND sparkle right after rain stops!
    const targetDrops = Math.max(weather.rainIntensity, weather.wetness * 0.72);
    this.windowUniforms.uDropIntensity.value = THREE.MathUtils.lerp(
      this.windowUniforms.uDropIntensity.value,
      targetDrops,
      dt * 2.0
    );
    this.windowUniforms.uSlideSpeed.value = 0.12 + weather.rainIntensity * 1.15;

    // Smooth damped door & window hinge animations
    for (let i = 0; i < this.hinges.length; i++) {
      const h = this.hinges[i];
      const target = h.isOpen ? h.openAngle : 0;
      if (Math.abs(h.currentAngle - target) > 0.001) {
        h.currentAngle = THREE.MathUtils.lerp(h.currentAngle, target, Math.min(1, dt * 8.5));
        h.pivot.rotation.y = h.currentAngle;
      }
    }
  }
}
