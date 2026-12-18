import * as THREE from 'three';
import { ColliderBox, FloorSlab, StairRamp, SurfaceMaterialType, ZoneInfo } from '../types';

export function getTerrainHeight(x: number, z: number): number {
  // Flat sanctuary clearing around cabin & front garden path
  const dx = x;
  const dz = z - 4.0;
  const dist = Math.hypot(dx, dz);
  if (dist <= 23.0) return 0.0;

  const blend = Math.min(1.0, (dist - 23.0) / 30.0);
  const smooth = blend * blend * (3.0 - 2.0 * blend);

  const hill1 = Math.sin(x * 0.038) * Math.cos(z * 0.034) * 2.6;
  const hill2 = Math.sin(x * 0.085 + 1.3) * Math.sin(z * 0.075 + 0.6) * 0.9;
  const outerBowl = Math.max(0, (dist - 68.0) * 0.16);

  return (hill1 + hill2 + outerBowl) * smooth;
}

export function isOnFootpath(x: number, z: number): boolean {
  if (z < 8.4 || z > 32.0) return false;
  const pathCenterX = Math.sin((z - 8.5) * 0.19) * 1.65;
  return Math.abs(x - pathCenterX) < 1.45;
}

export class CollisionWorld {
  private colliders: Map<string, ColliderBox> = new Map();
  private slabs: FloorSlab[] = [];
  private stairs: StairRamp[] = [];
  private treeTrunks: Array<{ x: number; z: number; r: number }> = [];
  private apertureGetters: Array<() => number> = [];

  public addBox(
    id: string,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    enabled = true
  ): ColliderBox {
    const box: ColliderBox = {
      id,
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minY: Math.min(minY, maxY),
      maxY: Math.max(minY, maxY),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      enabled
    };
    this.colliders.set(id, box);
    return box;
  }

  public addCenteredBox(
    id: string,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    enabled = true
  ): ColliderBox {
    return this.addBox(
      id,
      cx - sx * 0.5,
      cx + sx * 0.5,
      cy - sy * 0.5,
      cy + sy * 0.5,
      cz - sz * 0.5,
      cz + sz * 0.5,
      enabled
    );
  }

  public setColliderEnabled(id: string, enabled: boolean): void {
    const c = this.colliders.get(id);
    if (c) c.enabled = enabled;
  }

  public addFloorSlab(slab: FloorSlab): void {
    this.slabs.push(slab);
  }

  public addStairRamp(ramp: StairRamp): void {
    this.stairs.push(ramp);
  }

  public addTreeCollider(x: number, z: number, r: number): void {
    this.treeTrunks.push({ x, z, r });
  }

  public registerApertureSource(getter: () => number): void {
    this.apertureGetters.push(getter);
  }

  public getFloorSupport(
    x: number,
    z: number,
    currentFeetY: number
  ): { y: number; surface: SurfaceMaterialType; onStairs: boolean } {
    let bestY = getTerrainHeight(x, z);
    let surface: SurfaceMaterialType = isOnFootpath(x, z) ? 'stone_path' : 'earth';
    let onStairs = false;

    // Check slabs
    for (let i = 0; i < this.slabs.length; i++) {
      const s = this.slabs[i];
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      if (s.hole && x > s.hole.minX && x < s.hole.maxX && z > s.hole.minZ && z < s.hole.maxZ) {
        continue;
      }
      if (s.topY <= currentFeetY + 0.42 && s.topY >= bestY) {
        bestY = s.topY;
        surface = s.surface;
      }
    }

    // Check stair ramps (smooth continuous incline)
    for (let i = 0; i < this.stairs.length; i++) {
      const st = this.stairs[i];
      const minZ = Math.min(st.startZ, st.endZ);
      const maxZ = Math.max(st.startZ, st.endZ);
      if (x >= st.minX && x <= st.maxX && z >= minZ && z <= maxZ) {
        const t = Math.max(0, Math.min(1, (st.startZ - z) / (st.startZ - st.endZ)));
        const rampY = st.startY + t * (st.endY - st.startY);
        if (currentFeetY >= rampY - 0.55 && currentFeetY <= rampY + 0.85) {
          if (rampY >= bestY - 0.1) {
            bestY = rampY;
            surface = st.surface;
            onStairs = true;
          }
        }
      }
    }

    // Detect soft rugs on wooden floors
    if (surface === 'wood') {
      const onLivingRug = Math.abs(x - -3.5) < 1.9 && Math.abs(z - -0.45) < 2.2 && currentFeetY < 1.0;
      const onBedroomRug = Math.abs(x - -4.7) < 1.8 && Math.abs(z - -0.4) < 1.9 && currentFeetY > 3.5;
      if (onLivingRug || onBedroomRug) {
        surface = 'carpet';
      }
    }

    return { y: bestY, surface, onStairs };
  }

  public getCeilingLimit(x: number, z: number, feetY: number): number {
    // Inside Ground Floor under Floor 2 slab
    if (x > -6.95 && x < 6.95 && z > -5.45 && z < 5.45 && feetY < 3.5) {
      // Stairwell opening has high cathedral ceiling
      if (x > 0.72 && x < 2.38 && z > -3.45 && z < 1.1) {
        return 8.8;
      }
      return 3.70;
    }
    // Second Floor under pitched cathedral roof
    if (x > -6.95 && x < 6.95 && z > -5.45 && z < 5.45 && feetY >= 3.5) {
      const roofY = 9.75 - Math.abs(x) * 0.49;
      return roofY - 0.15;
    }
    return 100.0;
  }

  public resolveHorizontal(pos: THREE.Vector3, radius: number, feetY: number, headY: number): void {
    // World outer boundary (keep inside scenic forest basin)
    const maxRange = 95.0;
    const distOrigin = Math.hypot(pos.x, pos.z);
    if (distOrigin > maxRange) {
      const s = maxRange / distOrigin;
      pos.x *= s;
      pos.z *= s;
    }

    // Multiple iterations for clean corner sliding
    for (let iter = 0; iter < 3; iter++) {
      for (const box of this.colliders.values()) {
        if (!box.enabled) continue;
        if (box.maxY <= feetY + 0.24 || box.minY >= headY) continue;

        const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          if (distSq > 1e-7) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            pos.x += (dx / dist) * push;
            pos.z += (dz / dist) * push;
          } else {
            // Center inside AABB: push out nearest face
            const penLeft = Math.abs(pos.x - box.minX);
            const penRight = Math.abs(box.maxX - pos.x);
            const penBack = Math.abs(pos.z - box.minZ);
            const penFront = Math.abs(box.maxZ - pos.z);
            const minPen = Math.min(penLeft, penRight, penBack, penFront);
            if (minPen === penLeft) pos.x = box.minX - radius;
            else if (minPen === penRight) pos.x = box.maxX + radius;
            else if (minPen === penBack) pos.z = box.minZ - radius;
            else pos.z = box.maxZ + radius;
          }
        }
      }

      // Tree trunk cylinder collisions (only outdoors)
      if (pos.x < -7.2 || pos.x > 7.2 || pos.z < -5.8 || pos.z > 8.6) {
        for (let i = 0; i < this.treeTrunks.length; i++) {
          const t = this.treeTrunks[i];
          const dx = pos.x - t.x;
          const dz = pos.z - t.z;
          const minR = radius + t.r;
          const dSq = dx * dx + dz * dz;
          if (dSq < minR * minR && dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const push = minR - d;
            pos.x += (dx / d) * push;
            pos.z += (dz / d) * push;
          }
        }
      }
    }
  }

  public getZoneInfo(pos: THREE.Vector3): ZoneInfo {
    const x = pos.x;
    const y = pos.y;
    const z = pos.z;

    let openSum = 0;
    for (let i = 0; i < this.apertureGetters.length; i++) {
      openSum += this.apertureGetters[i]();
    }
    const openApertureFactor = Math.min(1.0, openSum);

    const inMainFootprint = x >= -6.98 && x <= 6.98 && z >= -5.48 && z <= 5.48;

    if (inMainFootprint && y < 3.85) {
      let zoneName = 'Ruang Tamu';
      if (x > 2.38 && z < -2.25) zoneName = 'Kamar Mandi';
      else if (x >= 0.72 && x <= 2.38 && z >= -3.45 && z <= 1.85) zoneName = 'Tangga Kayu';
      else if (x > 1.35 && z > 1.85) zoneName = 'Ruang Makan';
      else if (x > 2.38) zoneName = 'Dapur';
      return {
        isIndoors: true,
        isRoofSheltered: true,
        zoneName,
        openApertureFactor
      };
    }

    if (inMainFootprint && y >= 3.85) {
      const zoneName = x < -1.18 ? 'Kamar Tidur Utama' : 'Ruang Baca Lantai 2';
      return {
        isIndoors: true,
        isRoofSheltered: true,
        zoneName,
        openApertureFactor
      };
    }

    // Balcony (Floor 2 outdoor sheltered)
    if (x >= -3.5 && x <= 3.5 && z > 5.48 && z <= 8.2 && y >= 3.6) {
      return {
        isIndoors: false,
        isRoofSheltered: true,
        zoneName: 'Balkon Pemandangan Hutan',
        openApertureFactor: 1.0
      };
    }

    // Front Porch (Floor 1 outdoor sheltered)
    if (x >= -7.1 && x <= 7.1 && z > 5.48 && z <= 8.6 && y < 3.6) {
      return {
        isIndoors: false,
        isRoofSheltered: true,
        zoneName: 'Teras Depan Kabin',
        openApertureFactor: 1.0
      };
    }

    // Garden & Footpath vs Forest
    const nearGarden = Math.hypot(x, z - 8.0) < 16.0;
    return {
      isIndoors: false,
      isRoofSheltered: false,
      zoneName: isOnFootpath(x, z)
        ? 'Jalan Setapak Hutan'
        : nearGarden
          ? 'Halaman Bunga Kabin'
          : 'Hutan Pinus',
      openApertureFactor: 1.0
    };
  }
}
