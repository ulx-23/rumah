import * as THREE from 'three';

export type WeatherPreset = 'rain' | 'heavy_rain' | 'light_rain' | 'after_rain' | 'clear';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type SurfaceMaterialType = 'earth' | 'stone_path' | 'wood' | 'tile' | 'carpet';

export interface WeatherState {
  preset: WeatherPreset;
  rainIntensity: number;      // 0..1 active falling rain
  windStrength: number;       // 0.1..1.2
  wetness: number;            // 0..1 wet darkening, window drops, leaf dew
  puddleLevel: number;        // 0..1 reflective puddles on path/clearing
  cloudCover: number;         // 0..1 sky overcast vs blue sky
  sunIntensity: number;       // 0..1 directional sun & sunbeams
  fogDensity: number;         // exponential fog density
  mistOpacity: number;        // drifting low forest mist opacity
  birdActivity: number;       // 0..1 birds chirping & flying
  butterflyActivity: number;  // 0..1 butterflies fluttering around flowers
  thunderProbability: number; // chance of distant lightning & thunder
  roofDripRate: number;       // 0..1 water dripping off cabin eaves
}

export interface AudioSettingsState {
  rainVolume: number;      // 0..1
  windVolume: number;      // 0..1
  fireplaceVolume: number; // 0..1
  envVolume: number;       // 0..1
}

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  enabled: boolean;
}

export interface FloorSlab {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  surface: SurfaceMaterialType;
  hole?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

export interface StairRamp {
  minX: number;
  maxX: number;
  startZ: number; // bottom Z (e.g. +1.80)
  endZ: number;   // top Z (e.g. -3.40)
  startY: number; // bottom Y (0.32)
  endY: number;   // top Y (3.92)
  surface: SurfaceMaterialType;
}

export interface ZoneInfo {
  isIndoors: boolean;       // inside enclosed cabin walls
  isRoofSheltered: boolean; // indoors OR under covered front porch / balcony roof
  zoneName: string;         // human-readable Indonesian zone label
  openApertureFactor: number; // 0..1 how much nearby doors/windows let outside sound in
}

export interface SeatTarget {
  seatPos: THREE.Vector3;
  lookYaw: number;
  lookPitch: number;
  exitPos: THREE.Vector3;
  label: string;
}

export interface FlowerInspectInfo {
  title: string;
  description: string;
  focusPoint: THREE.Vector3;
}

export interface Interactable {
  id: string;
  meshes: THREE.Object3D[];
  position: THREE.Vector3;
  maxDistance?: number;
  getLabel: () => string;
  onInteract: () => void;
}
