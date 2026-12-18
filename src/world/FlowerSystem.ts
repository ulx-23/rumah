import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FlowerInspectInfo, Interactable, WeatherState } from '../types';
import { getTerrainHeight } from './CollisionWorld';
import { applyWindAndWetShader, WindShaderUniforms } from './ForestEnvironment';

export type FlowerSpecies = 'white_lily' | 'rose' | 'sunflower' | 'tulip' | 'wildflower';

function rand(seed: number): number {
  const x = Math.sin(seed * 91.3458 + 17.13) * 47453.5453;
  return x - Math.floor(x);
}

function setGeometryColor(geo: THREE.BufferGeometry, color: THREE.Color, tipBoost = 0.08): void {
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  const spanY = geo.boundingBox ? Math.max(0.01, geo.boundingBox.max.y - minY) : 1;

  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / spanY;
    const boost = 1 - tipBoost * 0.5 + t * tipBoost;
    cols[i * 3] = Math.min(1, color.r * boost);
    cols[i * 3 + 1] = Math.min(1, color.g * boost);
    cols[i * 3 + 2] = Math.min(1, color.b * boost);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

export class FlowerSystem {
  public group = new THREE.Group();
  public interactables: Interactable[] = [];
  private outdoorPetalMat!: THREE.MeshPhysicalMaterial;
  private indoorPetalMat!: THREE.MeshPhysicalMaterial;
  private dewDropletMeshes: THREE.InstancedMesh[] = [];
  private dewMat!: THREE.MeshPhysicalMaterial;

  constructor(
    private windUniforms: WindShaderUniforms,
    private onInspectFlower: (info: FlowerInspectInfo) => void
  ) {
    this.outdoorPetalMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.16,
      sheen: 0.35,
      side: THREE.DoubleSide
    });
    applyWindAndWetShader(this.outdoorPetalMat, this.windUniforms, 0.13, 0.55, 0.025);

    this.indoorPetalMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.0,
      clearcoat: 0.25,
      sheen: 0.35,
      side: THREE.DoubleSide
    });

    this.dewMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#eef9ff'),
      roughness: 0.02,
      metalness: 0.05,
      transmission: 0.78,
      ior: 1.33,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88
    });

    this.buildGardenFlowerBeds();
  }

  // Build detailed curved multi-petal single flower geometry (stem + leaves + petals + center)
  public createFlowerGeometry(species: FlowerSpecies, petalHex?: string, stemHeight = 0.48): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const stemColor = new THREE.Color('#2d5c2a');
    const leafColor = new THREE.Color('#356a30');

    // Curved natural stem
    const stem = new THREE.CylinderGeometry(0.008, 0.012, stemHeight, 6, 4);
    const sp = stem.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i) + stemHeight * 0.5;
      const t = y / stemHeight;
      sp.setXYZ(i, sp.getX(i) + Math.sin(t * 2.0) * 0.015, y, sp.getZ(i));
    }
    stem.computeVertexNormals();
    setGeometryColor(stem, stemColor, 0.12);
    parts.push(stem);

    // Leaves along stem
    for (let l = 0; l < 2; l++) {
      const leaf = new THREE.PlaneGeometry(0.055, 0.17, 2, 4);
      const lp = leaf.attributes.position;
      for (let i = 0; i < lp.count; i++) {
        const lx = lp.getX(i);
        const ly = Math.max(0, lp.getY(i) + 0.085);
        const t = Math.max(0, Math.min(1, ly / 0.17));
        const widthProfile = Math.sin(t * Math.PI);
        lp.setXYZ(i, lx * widthProfile, ly * 0.65, Math.sin(t * Math.PI * 0.8) * 0.085);
      }
      leaf.rotateY(l * Math.PI + 0.5);
      leaf.translate(0, stemHeight * (0.28 + l * 0.24), 0);
      leaf.computeVertexNormals();
      setGeometryColor(leaf, leafColor, 0.16);
      parts.push(leaf);
    }

    const headY = stemHeight;

    if (species === 'white_lily') {
      // 6 sculpted recurved white lily tepals + golden stamens
      const lilyWhite = new THREE.Color(petalHex ?? '#fbf9f2');
      for (let p = 0; p < 6; p++) {
        const ang = (p / 6) * Math.PI * 2;
        const petal = new THREE.PlaneGeometry(0.052, 0.145, 3, 6);
        const pp = petal.attributes.position;
        for (let i = 0; i < pp.count; i++) {
          const lx = pp.getX(i);
          const ly = Math.max(0, pp.getY(i) + 0.0725);
          const t = Math.max(0, Math.min(1, ly / 0.145));
          const w = Math.sin(Math.pow(t, 0.7) * Math.PI);
          const flareR = 0.012 + Math.pow(t, 1.35) * 0.095;
          const flareY = t * 0.095 - Math.pow(Math.max(0, t - 0.55), 2) * 0.12;
          const cup = Math.abs(lx) * 0.28;
          pp.setXYZ(i, lx * w, flareY + cup, flareR);
        }
        petal.rotateY(ang);
        petal.translate(0.012, headY - 0.01, 0);
        petal.computeVertexNormals();
        setGeometryColor(petal, lilyWhite, 0.08);
        parts.push(petal);
      }
      const anther = new THREE.SphereGeometry(0.018, 6, 5);
      anther.translate(0.012, headY + 0.045, 0);
      setGeometryColor(anther, new THREE.Color('#e2a93b'), 0.1);
      parts.push(anther);
    } else if (species === 'rose') {
      // Concentric cupped spiral rose petals
      const roseCol = new THREE.Color(petalHex ?? '#c92a3e');
      const layers = [
        { count: 4, rad: 0.02, h: 0.055, tilt: 0.18 },
        { count: 5, rad: 0.036, h: 0.06, tilt: 0.42 },
        { count: 6, rad: 0.054, h: 0.058, tilt: 0.72 }
      ];
      layers.forEach((layer, li) => {
        for (let p = 0; p < layer.count; p++) {
          const ang = (p / layer.count) * Math.PI * 2 + li * 0.65;
          const petal = new THREE.PlaneGeometry(0.055, layer.h, 3, 4);
          const pp = petal.attributes.position;
          for (let i = 0; i < pp.count; i++) {
            const lx = pp.getX(i);
            const ly = Math.max(0, pp.getY(i) + layer.h * 0.5);
            const t = Math.max(0, Math.min(1, ly / layer.h));
            const cupZ = layer.rad + t * layer.tilt * 0.045 - (lx * lx) * 5.0;
            const curlOut = Math.pow(Math.max(0, t - 0.65), 2) * 0.04;
            pp.setXYZ(i, lx * Math.sin(t * Math.PI * 0.85 + 0.2), ly * 0.88, cupZ + curlOut);
          }
          petal.rotateY(ang);
          petal.translate(0.01, headY - 0.005, 0);
          petal.computeVertexNormals();
          const shade = roseCol.clone().multiplyScalar(0.86 + li * 0.09);
          setGeometryColor(petal, shade, 0.14);
          parts.push(petal);
        }
      });
    } else if (species === 'sunflower') {
      // Dark textured seed disc + 16 golden ray petals tilted toward the light
      const disc = new THREE.CylinderGeometry(0.062, 0.055, 0.022, 14);
      disc.rotateX(0.45);
      disc.translate(0.01, headY + 0.015, 0.01);
      setGeometryColor(disc, new THREE.Color('#3a2314'), 0.1);
      parts.push(disc);

      const goldCol = new THREE.Color(petalHex ?? '#f5b718');
      for (let p = 0; p < 16; p++) {
        const ang = (p / 16) * Math.PI * 2;
        const ray = new THREE.PlaneGeometry(0.032, 0.095, 2, 4);
        const rp = ray.attributes.position;
        for (let i = 0; i < rp.count; i++) {
          const lx = rp.getX(i);
          const ly = Math.max(0, rp.getY(i) + 0.0475);
          const t = Math.max(0, Math.min(1, ly / 0.095));
          const w = Math.sin(t * Math.PI);
          rp.setXYZ(i, lx * w, 0.006 - t * t * 0.012, 0.055 + ly);
        }
        ray.rotateY(ang);
        ray.rotateX(0.45);
        ray.translate(0.01, headY + 0.015, 0.01);
        ray.computeVertexNormals();
        setGeometryColor(ray, goldCol, 0.12);
        parts.push(ray);
      }
    } else if (species === 'tulip') {
      // 6 satin cupped tulip petals
      const tulipCol = new THREE.Color(petalHex ?? '#e85a4f');
      for (let p = 0; p < 6; p++) {
        const ang = (p / 6) * Math.PI * 2;
        const inner = p % 2 === 0;
        const petal = new THREE.PlaneGeometry(0.048, 0.092, 3, 5);
        const pp = petal.attributes.position;
        for (let i = 0; i < pp.count; i++) {
          const lx = pp.getX(i);
          const ly = Math.max(0, pp.getY(i) + 0.046);
          const t = Math.max(0, Math.min(1, ly / 0.092));
          const bulge = Math.sin(t * Math.PI * 0.92) * (inner ? 0.032 : 0.038);
          const w = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.96);
          pp.setXYZ(i, lx * w, ly, bulge - lx * lx * 3.5);
        }
        petal.rotateY(ang);
        petal.translate(0.01, headY - 0.005, 0);
        petal.computeVertexNormals();
        setGeometryColor(petal, tulipCol, 0.16);
        parts.push(petal);
      }
    } else {
      // Colorful Wildflowers (clustered blossoms / daisy & lavender florets)
      const wildCol = new THREE.Color(petalHex ?? '#9a73e0');
      for (let b = 0; b < 7; b++) {
        const ang = (b / 7) * Math.PI * 2;
        const petal = new THREE.PlaneGeometry(0.026, 0.055, 2, 3);
        petal.translate(0, 0.035, 0);
        petal.rotateX(1.15);
        petal.rotateY(ang);
        petal.translate(0.01, headY + 0.01, 0);
        petal.computeVertexNormals();
        setGeometryColor(petal, wildCol, 0.14);
        parts.push(petal);
      }
      const center = new THREE.SphereGeometry(0.016, 6, 5);
      center.translate(0.01, headY + 0.014, 0);
      setGeometryColor(center, new THREE.Color('#f4cb42'), 0.1);
      parts.push(center);
    }

    const merged = BufferGeometryUtils.mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    return merged;
  }

  private buildGardenFlowerBeds(): void {
    // Curated garden flower beds around cabin front yard, porch borders, and footpath!
    interface BedSpec {
      species: FlowerSpecies;
      colors: string[];
      stemH: number;
      count: number;
      zoneCenter: [number, number];
      spread: [number, number];
      title: string;
      desc: string;
    }

    const beds: BedSpec[] = [
      {
        species: 'white_lily',
        colors: ['#fcfaf2', '#f5f2e6'],
        stemH: 0.54,
        count: 75,
        zoneCenter: [-3.9, 9.2],
        spread: [2.3, 1.1],
        title: 'Bunga Lili Putih (Lilium candidum)',
        desc: 'Kelopak lili putih berbentuk terompet lembut di tepi teras depan, berkilau dengan butiran air hujan.'
      },
      {
        species: 'rose',
        colors: ['#c9283e', '#e56b81', '#f2d7d9'],
        stemH: 0.5,
        count: 85,
        zoneCenter: [3.9, 9.2],
        spread: [2.3, 1.1],
        title: 'Bunga Mawar Taman (Rosa hybrida)',
        desc: 'Mawar merah marun dan merah muda berlapis kelopak rapat yang harum di halaman kabin kayu.'
      },
      {
        species: 'sunflower',
        colors: ['#f5b819', '#eca414'],
        stemH: 0.84,
        count: 52,
        zoneCenter: [6.4, 7.2],
        spread: [1.1, 2.6],
        title: 'Bunga Matahari (Helianthus annuus)',
        desc: 'Bunga matahari kuning keemasan tinggi di sisi timur rumah yang tampak cerah dan segar tersorot mentari.'
      },
      {
        species: 'tulip',
        colors: ['#e64c3c', '#f4c430', '#d9598c', '#ff7f50'],
        stemH: 0.44,
        count: 95,
        zoneCenter: [-2.5, 12.6],
        spread: [1.5, 2.6],
        title: 'Bunga Tulip (Tulipa gesneriana)',
        desc: 'Hamparan tulip warna-warni di sepanjang tepi jalan setapak batu menuju pintu kabin.'
      },
      {
        species: 'wildflower',
        colors: ['#8e6be6', '#63a4ff', '#ffffff', '#f7c948', '#eb6fa8'],
        stemH: 0.38,
        count: 220,
        zoneCenter: [2.8, 14.5],
        spread: [5.5, 6.2],
        title: 'Bunga Liar Hutan (Wildflowers)',
        desc: 'Bunga liar berwarna-warni yang tumbuh alami di antara rumput hutan, batu berlumut, dan jalan setapak.'
      }
    ];

    const dummy = new THREE.Object3D();
    const dewPositions: THREE.Matrix4[] = [];

    beds.forEach((bed, bIdx) => {
      // Group variants by petal color
      bed.colors.forEach((hex, cIdx) => {
        const subCount = Math.ceil(bed.count / bed.colors.length);
        const geo = this.createFlowerGeometry(bed.species, hex, bed.stemH);
        const inst = new THREE.InstancedMesh(geo, this.outdoorPetalMat, subCount);
        inst.castShadow = false;
        inst.receiveShadow = true;

        let placed = 0;
        for (let i = 0; i < subCount * 2 && placed < subCount; i++) {
          const seed = bIdx * 1000 + cIdx * 300 + i;
          const rx = (rand(seed * 3 + 1) - 0.5) * 2 * bed.spread[0];
          const rz = (rand(seed * 7 + 2) - 0.5) * 2 * bed.spread[1];
          const x = bed.zoneCenter[0] + rx;
          const z = bed.zoneCenter[1] + rz;

          // Keep off porch steps & cabin footprint & center of footpath
          if (x > -7.25 && x < 7.25 && z > -5.7 && z < 8.65) continue;
          if (x > -1.7 && x < 1.7 && z >= 8.5 && z < 10.1) continue;
          const pathX = Math.sin((z - 8.5) * 0.19) * 1.65;
          if (z > 8.5 && z < 30 && Math.abs(x - pathX) < 1.38) continue;

          const y = getTerrainHeight(x, z);
          const s = 0.85 + rand(seed * 11) * 0.35;
          dummy.position.set(x, y - 0.01, z);
          dummy.rotation.set(
            (rand(seed * 13) - 0.5) * 0.12,
            rand(seed * 17) * Math.PI * 2,
            (rand(seed * 19) - 0.5) * 0.12
          );
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          inst.setMatrixAt(placed++, dummy.matrix);

          // Add crystalline water droplets on petals for close-up inspection realism!
          if (dewPositions.length < 420 && i % 2 === 0) {
            dummy.position.set(
              x + (rand(seed * 23) - 0.5) * 0.06,
              y + bed.stemH * s + 0.015,
              z + (rand(seed * 29) - 0.5) * 0.06
            );
            dummy.scale.setScalar(1.0);
            dummy.updateMatrix();
            dewPositions.push(dummy.matrix.clone());
          }
        }
        inst.count = placed;
        inst.instanceMatrix.needsUpdate = true;
        this.group.add(inst);
      });

      // Invisible interactive botanical inspection marker at bed center
      const markerGeo = new THREE.SphereGeometry(0.65, 8, 6);
      const markerMat = new THREE.MeshBasicMaterial({ visible: false });
      const marker = new THREE.Mesh(markerGeo, markerMat);
      const my = getTerrainHeight(bed.zoneCenter[0], bed.zoneCenter[1]) + bed.stemH * 0.85;
      marker.position.set(bed.zoneCenter[0], my, bed.zoneCenter[1]);
      this.group.add(marker);

      this.interactables.push({
        id: `flower_bed_${bed.species}`,
        meshes: [marker],
        position: marker.position.clone(),
        maxDistance: 3.1,
        getLabel: () => `Lihat ${bed.title.split(' (')[0]} dari Dekat`,
        onInteract: () =>
          this.onInspectFlower({
            title: bed.title,
            description: bed.desc,
            focusPoint: marker.position.clone()
          })
      });
    });

    // Water droplets mesh across flower petals
    if (dewPositions.length > 0) {
      const dropGeo = new THREE.SphereGeometry(0.0065, 6, 5);
      dropGeo.scale(1, 0.78, 1);
      const dewInst = new THREE.InstancedMesh(dropGeo, this.dewMat, dewPositions.length);
      for (let i = 0; i < dewPositions.length; i++) {
        dewInst.setMatrixAt(i, dewPositions[i]);
      }
      dewInst.instanceMatrix.needsUpdate = true;
      this.group.add(dewInst);
      this.dewDropletMeshes.push(dewInst);
    }
  }

  /**
   * Creates a sculpted ceramic/glass vase with arranged 3D bouquet for indoor tables/nightstands.
   * Base of the vase is strictly at local y = 0.0 so it rests flush on any table top!
   */
  public createIndoorVaseBouquet(opts: {
    id: string;
    title: string;
    description: string;
    vaseColor: string;
    flowers: Array<{ species: FlowerSpecies; color: string }>;
    worldPosition: THREE.Vector3;
    scale?: number;
  }): THREE.Group {
    const root = new THREE.Group();
    const s = opts.scale ?? 1.0;

    // Lathe ceramic vase profile (base at y = 0.0, lip at y = 0.22)
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.055, 0.0),
      new THREE.Vector2(0.082, 0.075),
      new THREE.Vector2(0.072, 0.145),
      new THREE.Vector2(0.044, 0.185),
      new THREE.Vector2(0.052, 0.22),
      new THREE.Vector2(0.045, 0.22),
      new THREE.Vector2(0.038, 0.17)
    ];
    const vaseGeo = new THREE.LatheGeometry(pts, 18);
    const vaseMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(opts.vaseColor),
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12
    });
    const vaseMesh = new THREE.Mesh(vaseGeo, vaseMat);
    vaseMesh.castShadow = true;
    vaseMesh.receiveShadow = true;
    root.add(vaseMesh);

    // Arranged flowers fanning gracefully out of vase mouth (merged into 1 draw call per bouquet!)
    const bouquetGeos: THREE.BufferGeometry[] = [];
    const dummy = new THREE.Object3D();
    opts.flowers.forEach((f, idx) => {
      const fGeo = this.createFlowerGeometry(f.species, f.color, 0.28 + (idx % 3) * 0.035);
      const ang = (idx / opts.flowers.length) * Math.PI * 2;
      const tilt = opts.flowers.length === 1 ? 0.04 : 0.18 + (idx % 2) * 0.1;
      dummy.position.set(Math.cos(ang) * 0.012, 0.11, Math.sin(ang) * 0.012);
      dummy.rotation.set(Math.sin(ang) * tilt, ang, -Math.cos(ang) * tilt);
      dummy.updateMatrix();
      fGeo.applyMatrix4(dummy.matrix);
      bouquetGeos.push(fGeo);
    });
    const bouquetMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(bouquetGeos, false), this.indoorPetalMat);
    bouquetMesh.castShadow = false;
    bouquetGeos.forEach((g) => g.dispose());
    root.add(bouquetMesh);

    root.scale.setScalar(s);
    root.position.copy(opts.worldPosition);

    const focusPoint = opts.worldPosition.clone().add(new THREE.Vector3(0, 0.26 * s, 0));
    this.interactables.push({
      id: opts.id,
      meshes: [root],
      position: focusPoint,
      maxDistance: 2.5,
      getLabel: () => `Lihat ${opts.title} dari Dekat`,
      onInteract: () =>
        this.onInspectFlower({
          title: opts.title,
          description: opts.description,
          focusPoint
        })
    });

    return root;
  }

  public update(weather: WeatherState): void {
    // Dew & raindrops glisten on flower petals during Rain AND After Rain!
    const hasDew = weather.wetness > 0.16;
    this.dewMat.opacity = Math.min(0.92, weather.wetness * 1.1);
    for (let i = 0; i < this.dewDropletMeshes.length; i++) {
      this.dewDropletMeshes[i].visible = hasDew;
    }

    // Fresh post-rain sunlight vibrancy on outdoor petals
    const freshSheen = weather.wetness * (0.4 + weather.sunIntensity * 0.6);
    this.outdoorPetalMat.clearcoat = THREE.MathUtils.lerp(0.2, 0.95, weather.wetness);
    this.outdoorPetalMat.clearcoatRoughness = THREE.MathUtils.lerp(0.28, 0.05, freshSheen);
    this.outdoorPetalMat.envMapIntensity = THREE.MathUtils.lerp(0.9, 1.75, freshSheen);
  }
}
