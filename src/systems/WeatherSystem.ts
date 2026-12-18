import * as THREE from 'three';
import { GraphicsQuality, WeatherPreset, WeatherState } from '../types';

const PRESET_TARGETS: Record<WeatherPreset, Omit<WeatherState, 'preset'>> = {
  rain: {
    rainIntensity: 0.62,
    windStrength: 0.48,
    wetness: 0.88,
    puddleLevel: 0.82,
    cloudCover: 0.86,
    sunIntensity: 0.1,
    fogDensity: 0.0135,
    mistOpacity: 0.72,
    birdActivity: 0.0,
    butterflyActivity: 0.0,
    thunderProbability: 0.016,
    roofDripRate: 0.78
  },
  heavy_rain: {
    rainIntensity: 1.0,
    windStrength: 0.98,
    wetness: 1.0,
    puddleLevel: 1.0,
    cloudCover: 0.98,
    sunIntensity: 0.03,
    fogDensity: 0.0185,
    mistOpacity: 0.94,
    birdActivity: 0.0,
    butterflyActivity: 0.0,
    thunderProbability: 0.065,
    roofDripRate: 1.0
  },
  light_rain: {
    rainIntensity: 0.28,
    windStrength: 0.28,
    wetness: 0.68,
    puddleLevel: 0.56,
    cloudCover: 0.68,
    sunIntensity: 0.25,
    fogDensity: 0.0105,
    mistOpacity: 0.52,
    birdActivity: 0.18,
    butterflyActivity: 0.0,
    thunderProbability: 0.0,
    roofDripRate: 0.48
  },
  after_rain: {
    rainIntensity: 0.0,
    windStrength: 0.24,
    wetness: 0.82,
    puddleLevel: 0.88,
    cloudCover: 0.28,
    sunIntensity: 0.92,
    fogDensity: 0.0052,
    mistOpacity: 0.24,
    birdActivity: 0.95,
    butterflyActivity: 0.92,
    thunderProbability: 0.0,
    roofDripRate: 0.28
  },
  clear: {
    rainIntensity: 0.0,
    windStrength: 0.2,
    wetness: 0.05,
    puddleLevel: 0.04,
    cloudCover: 0.14,
    sunIntensity: 1.0,
    fogDensity: 0.0036,
    mistOpacity: 0.06,
    birdActivity: 1.0,
    butterflyActivity: 1.0,
    thunderProbability: 0.0,
    roofDripRate: 0.0
  }
};

const AUTO_CYCLE_ORDER: WeatherPreset[] = ['rain', 'heavy_rain', 'light_rain', 'after_rain', 'clear'];

export class WeatherSystem {
  public group = new THREE.Group();
  public state: WeatherState;
  private targetPreset: WeatherPreset = 'rain';
  public autoCycle = false;
  private autoCycleTimer = 0;

  // Sky, Lighting & Fog
  private skyMesh!: THREE.Mesh;
  private skyUniforms = {
    uTime: { value: 0 },
    uCloudCover: { value: 0.86 },
    uSunIntensity: { value: 0.1 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.48, -0.68).normalize() },
    uLightning: { value: 0.0 }
  };

  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;
  public ambientLight!: THREE.AmbientLight;
  private fog!: THREE.FogExp2;

  // Volumetric-feel Golden Sunbeams through Pine Trees (After Rain & Clear)
  private sunbeamGroup = new THREE.Group();
  private sunbeamMat!: THREE.ShaderMaterial;

  // GPU Rain Streaks (strictly clipped outside cabin roof!)
  private rainMesh!: THREE.InstancedMesh;
  private maxRainCount = 9500;
  private rainUniforms = {
    uTime: { value: 0 },
    uRainIntensity: { value: 0.62 },
    uWindOffset: { value: new THREE.Vector2(1.4, 0.8) },
    uCamPos: { value: new THREE.Vector3() }
  };

  // Roof Eave Water Drips (Air menetes dari atap rumah)
  private dripMesh!: THREE.InstancedMesh;
  private dripData: Array<{ x: number; startY: number; z: number; phase: number; speed: number }> = [];
  private dripMat!: THREE.MeshBasicMaterial;

  // Lightning & Thunder timer
  private lightningFlash = 0;
  private nextThunderCheck = 6.0;

  // PMREM Reflection Environment updater
  private pmremGenerator: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envSkyMesh!: THREE.Mesh;
  private lastEnvCloud = -1;
  private currentEnvRT: THREE.WebGLRenderTarget | null = null;

  constructor(
    private scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private onThunder: (strength: number) => void
  ) {
    this.state = {
      preset: 'rain',
      ...PRESET_TARGETS.rain
    };

    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.initLightingAndFog();
    this.initSkyDome();
    this.initRainParticles();
    this.initRoofEaveDrips();
    this.initSunbeams();
    this.updateEnvironmentMap(true);
  }

  private initLightingAndFog(): void {
    this.fog = new THREE.FogExp2('#52636b', this.state.fogDensity);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight('#8fa8b5', '#2b3829', 0.95);
    this.group.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#6f828c', 0.38);
    this.group.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight('#ffe4b5', 0.65);
    this.sunLight.position.set(30, 30, -34);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 105;
    const d = 25;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.group.add(this.sunLight);
  }

  private createSkyShaderMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform float uTime;
        uniform float uCloudCover;
        uniform float uSunIntensity;
        uniform vec3 uSunDir;
        uniform float uLightning;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = clamp(dir.y, 0.0, 1.0);

          // Clear sky zenith & warm horizon
          vec3 clearZenith = vec3(0.19, 0.44, 0.72);
          vec3 clearHorizon = vec3(0.76, 0.84, 0.88);
          vec3 clearSky = mix(clearHorizon, clearZenith, pow(elev, 0.62));

          // Overcast rainy slate sky
          vec3 rainZenith = vec3(0.18, 0.23, 0.27);
          vec3 rainHorizon = vec3(0.38, 0.45, 0.49);
          vec3 rainSky = mix(rainHorizon, rainZenith, pow(elev, 0.7));

          vec3 baseSky = mix(clearSky, rainSky, uCloudCover);

          // Sun disc & golden atmospheric scatter
          float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
          vec3 sunGlow = vec3(1.0, 0.84, 0.56) * (pow(sunDot, 10.0) * 0.55 + pow(sunDot, 180.0) * 2.4) * uSunIntensity;
          baseSky += sunGlow;

          // Dynamic parting clouds projected on sky dome
          if (dir.y > 0.02) {
            vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.012, uTime * 0.007);
            float cNoise = fbm(cloudUv * 1.6);
            float threshold = mix(0.68, 0.18, uCloudCover);
            float cloudMask = smoothstep(threshold, threshold + 0.28, cNoise) * smoothstep(0.01, 0.18, dir.y);

            vec3 sunnyCloud = mix(vec3(0.96, 0.95, 0.92), vec3(1.0, 0.88, 0.70), pow(sunDot, 3.0) * uSunIntensity);
            vec3 stormCloud = mix(vec3(0.30, 0.35, 0.39), vec3(0.18, 0.22, 0.26), cNoise);
            vec3 cloudCol = mix(sunnyCloud, stormCloud, uCloudCover);

            baseSky = mix(baseSky, cloudCol, cloudMask * 0.88);
          }

          // Distant lightning illumination
          baseSky += vec3(0.65, 0.75, 0.90) * uLightning * (0.4 + 0.6 * elev);

          gl_FragColor = vec4(baseSky, 1.0);
        }
      `
    });
  }

  private initSkyDome(): void {
    const skyGeo = new THREE.SphereGeometry(380, 36, 20);
    this.skyMesh = new THREE.Mesh(skyGeo, this.createSkyShaderMaterial());
    this.group.add(this.skyMesh);

    this.envSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 14), this.createSkyShaderMaterial());
    this.envScene.add(this.envSkyMesh);
  }

  private initRainParticles(): void {
    // Thin vertical streak quad
    const streakGeo = new THREE.PlaneGeometry(0.014, 0.62);
    const seeds = new Float32Array(this.maxRainCount * 4);
    for (let i = 0; i < this.maxRainCount; i++) {
      seeds[i * 4] = (Math.random() - 0.5) * 44.0; // X offset around camera
      seeds[i * 4 + 1] = Math.random() * 22.0;     // Y height phase
      seeds[i * 4 + 2] = (Math.random() - 0.5) * 44.0; // Z offset around camera
      seeds[i * 4 + 3] = 0.75 + Math.random() * 0.5;   // Fall speed multiplier
    }
    streakGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));

    const rainMat = new THREE.ShaderMaterial({
      uniforms: this.rainUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform float uRainIntensity;
        uniform vec2 uWindOffset;
        uniform vec3 uCamPos;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;

        void main() {
          vUv = uv;
          float speed = (15.5 + uRainIntensity * 7.0) * aSeed.w;
          float spanY = 22.0;
          float fallDist = uTime * speed + aSeed.y * 5.0;
          float localY = spanY - mod(fallDist, spanY);

          // Wrap horizontally around camera so dense 3D rain follows explorer anywhere
          float wx = floor((uCamPos.x - aSeed.x) / 44.0 + 0.5) * 44.0 + aSeed.x;
          float wz = floor((uCamPos.z - aSeed.z) / 44.0 + 0.5) * 44.0 + aSeed.z;
          float wy = localY - 0.5;

          // Wind slant drift as drop falls
          float dropTravel = (spanY - localY) / spanY;
          wx += uWindOffset.x * dropTravel * 3.0;
          wz += uWindOffset.y * dropTravel * 3.0;

          // Billboard horizontally toward camera while slanting along wind vector
          vec3 toCam = normalize(vec3(uCamPos.x - wx, 0.0, uCamPos.z - wz) + vec3(0.0001));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
          vec3 upDir = normalize(vec3(-uWindOffset.x * 0.14, 1.0, -uWindOffset.y * 0.14));

          float lenScale = 0.65 + uRainIntensity * 0.65;
          vec3 worldVertex = vec3(wx, wy, wz) + right * position.x + upDir * (position.y * lenScale);

          vWorldPos = worldVertex;
          float distCam = length(worldVertex.xz - uCamPos.xz);
          vAlpha = smoothstep(22.0, 4.0, distCam) * clamp(uRainIntensity * 1.25, 0.0, 1.0);

          gl_Position = projectionMatrix * viewMatrix * vec4(worldVertex, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;

        void main() {
          if (vAlpha < 0.01) discard;

          // STRICT ROOF OCCLUSION: Never let raindrops fall inside the wooden cabin, porch, or sheltered balcony!
          float ax = abs(vWorldPos.x);
          // Main A-Gable Roof (X: -7.82..+7.82, Z: -6.12..+8.54, roof peak 9.86 sloping at 0.5)
          if (ax < 7.82 && vWorldPos.z > -6.12 && vWorldPos.z < 8.54) {
            float roofH = 9.86 - ax * 0.5;
            if (vWorldPos.y < roofH) discard;
          }
          // Side Front Porch Roof Wings (X: -7.45..+7.45, Z: 5.45..8.68, height ~3.76)
          if (ax < 7.45 && vWorldPos.z >= 5.45 && vWorldPos.z < 8.68 && vWorldPos.y < 3.78) {
            discard;
          }

          float edge = sin(vUv.y * 3.14159) * (1.0 - abs(vUv.x - 0.5) * 2.0);
          gl_FragColor = vec4(vec3(0.76, 0.85, 0.90), edge * 0.44 * vAlpha);
        }
      `
    });

    this.rainMesh = new THREE.InstancedMesh(streakGeo, rainMat, this.maxRainCount);
    this.rainMesh.frustumCulled = false;
    this.group.add(this.rainMesh);
  }

  private initRoofEaveDrips(): void {
    // Water droplets dripping realistically off the cabin's front, back, left & right eaves!
    const dripGeo = new THREE.SphereGeometry(0.016, 5, 5);
    dripGeo.scale(0.7, 2.2, 0.7);
    this.dripMat = new THREE.MeshBasicMaterial({
      color: '#d9edf5',
      transparent: true,
      opacity: 0.65
    });

    // West & East eaves (X = ±7.82, Y = 5.92, Z: -6.0..+8.4)
    for (let i = 0; i < 64; i++) {
      const side = i % 2 === 0 ? -7.82 : 7.82;
      const z = -5.9 + (Math.floor(i / 2) / 31) * 14.2;
      this.dripData.push({
        x: side,
        startY: 5.92,
        z,
        phase: Math.random(),
        speed: 0.42 + Math.random() * 0.25
      });
    }
    // Front porch & balcony eaves (Z = +8.66, X: -7.3..+7.3)
    for (let i = 0; i < 44; i++) {
      const x = -7.2 + (i / 43) * 14.4;
      const startY = Math.abs(x) < 3.45 ? 9.84 - Math.abs(x) * 0.5 : 3.58;
      this.dripData.push({
        x,
        startY,
        z: 8.66,
        phase: Math.random(),
        speed: 0.52 + Math.random() * 0.28
      });
    }
    // Back roof eave (Z = -6.14, X: -7.4..+7.4)
    for (let i = 0; i < 28; i++) {
      const x = -7.3 + (i / 27) * 14.6;
      this.dripData.push({
        x,
        startY: 9.84 - Math.abs(x) * 0.5,
        z: -6.14,
        phase: Math.random(),
        speed: 0.45 + Math.random() * 0.22
      });
    }

    this.dripMesh = new THREE.InstancedMesh(dripGeo, this.dripMat, this.dripData.length);
    this.dripMesh.frustumCulled = false;
    this.group.add(this.dripMesh);
  }

  private initSunbeams(): void {
    // Volumetric-style golden sun shafts piercing pine treetops during "After Rain" & "Clear"!
    this.sunbeamMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0.0 },
        uTime: { value: 0.0 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        uniform float uOpacity;
        uniform float uTime;

        void main() {
          if (uOpacity < 0.005) discard;
          vec3 viewDir = normalize(vViewPos);
          float fresnel = pow(abs(dot(vNormalView, viewDir)), 1.7);
          float verticalFade = sin(vUv.y * 3.14159) * (1.0 - vUv.y * 0.35);
          float shimmer = 0.85 + 0.15 * sin(vUv.x * 18.0 + uTime * 0.7);
          float alpha = fresnel * verticalFade * shimmer * uOpacity;
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.62), alpha);
        }
      `
    });

    const beamSpecs: Array<[number, number, number, number]> = [
      [-6.5, 11.5, 11.0, 3.2],
      [4.8, 12.0, 12.8, 3.6],
      [0.5, 13.0, 18.5, 4.2],
      [-11.5, 12.5, 4.0, 3.8],
      [11.2, 12.5, 3.2, 3.5],
      [-2.0, 13.5, -11.5, 4.0]
    ];

    beamSpecs.forEach(([bx, by, bz, radius]) => {
      const cone = new THREE.CylinderGeometry(radius * 0.42, radius * 1.45, 24.0, 20, 1, true);
      const beam = new THREE.Mesh(cone, this.sunbeamMat);
      beam.position.set(bx, by, bz);
      // Slant along sun direction (from +X/+Y/-Z down toward -X/-Y/+Z)
      beam.rotation.z = 0.36;
      beam.rotation.x = 0.38;
      this.sunbeamGroup.add(beam);
    });

    this.group.add(this.sunbeamGroup);
  }

  public setPreset(preset: WeatherPreset): void {
    this.targetPreset = preset;
    this.state.preset = preset;
  }

  public setQuality(quality: GraphicsQuality): void {
    const ratio = quality === 'low' ? 0.3 : quality === 'medium' ? 0.55 : quality === 'high' ? 0.82 : 1.0;
    this.rainMesh.count = Math.floor(this.maxRainCount * ratio);

    const shadowRes = quality === 'low' ? 1024 : quality === 'ultra' ? 4096 : 2048;
    if (this.sunLight.shadow.mapSize.x !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  private updateEnvironmentMap(force = false): void {
    if (!force && Math.abs(this.state.cloudCover - this.lastEnvCloud) < 0.08) return;
    this.lastEnvCloud = this.state.cloudCover;

    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
    }
    this.currentEnvRT = this.pmremGenerator.fromScene(this.envScene, 0.03);
    this.scene.environment = this.currentEnvRT.texture;
  }

  public update(time: number, dt: number, cameraPos: THREE.Vector3): void {
    // Optional automatic natural weather progression
    if (this.autoCycle) {
      this.autoCycleTimer += dt;
      if (this.autoCycleTimer > 38.0) {
        this.autoCycleTimer = 0;
        const idx = AUTO_CYCLE_ORDER.indexOf(this.targetPreset);
        const next = AUTO_CYCLE_ORDER[(idx + 1) % AUTO_CYCLE_ORDER.length];
        this.setPreset(next);
      }
    }

    // Smooth, organic transition toward target weather state
    const target = PRESET_TARGETS[this.targetPreset];
    const rate = Math.min(1, dt * 0.38); // ~6-8 seconds silky transition!
    const wetnessRate = this.targetPreset === 'clear' ? Math.min(1, dt * 0.14) : Math.min(1, dt * 0.45);

    this.state.rainIntensity = THREE.MathUtils.lerp(this.state.rainIntensity, target.rainIntensity, rate);
    this.state.windStrength = THREE.MathUtils.lerp(this.state.windStrength, target.windStrength, rate);
    this.state.wetness = THREE.MathUtils.lerp(this.state.wetness, target.wetness, wetnessRate);
    this.state.puddleLevel = THREE.MathUtils.lerp(this.state.puddleLevel, target.puddleLevel, wetnessRate);
    this.state.cloudCover = THREE.MathUtils.lerp(this.state.cloudCover, target.cloudCover, rate);
    this.state.sunIntensity = THREE.MathUtils.lerp(this.state.sunIntensity, target.sunIntensity, rate);
    this.state.fogDensity = THREE.MathUtils.lerp(this.state.fogDensity, target.fogDensity, rate);
    this.state.mistOpacity = THREE.MathUtils.lerp(this.state.mistOpacity, target.mistOpacity, rate);
    this.state.birdActivity = THREE.MathUtils.lerp(this.state.birdActivity, target.birdActivity, rate);
    this.state.butterflyActivity = THREE.MathUtils.lerp(this.state.butterflyActivity, target.butterflyActivity, rate);
    this.state.thunderProbability = THREE.MathUtils.lerp(
      this.state.thunderProbability,
      target.thunderProbability,
      rate
    );
    this.state.roofDripRate = THREE.MathUtils.lerp(this.state.roofDripRate, target.roofDripRate, rate);

    // Distant Lightning & Thunder simulation
    this.nextThunderCheck -= dt;
    if (this.nextThunderCheck <= 0) {
      this.nextThunderCheck = 3.5 + Math.random() * 5.5;
      if (Math.random() < this.state.thunderProbability * 6.0) {
        this.lightningFlash = 0.75 + Math.random() * 0.45;
        this.onThunder(this.lightningFlash);
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);

    // Update Sky Dome & Fog
    this.skyUniforms.uTime.value = time;
    this.skyUniforms.uCloudCover.value = this.state.cloudCover;
    this.skyUniforms.uSunIntensity.value = this.state.sunIntensity;
    this.skyUniforms.uLightning.value = this.lightningFlash;
    this.skyMesh.position.copy(cameraPos);

    const rainyFog = new THREE.Color('#4b5c63');
    const sunnyFog = new THREE.Color('#c9d8d2');
    this.fog.color.copy(sunnyFog).lerp(rainyFog, this.state.cloudCover);
    if (this.lightningFlash > 0.02) {
      this.fog.color.lerp(new THREE.Color('#9db5cc'), this.lightningFlash * 0.45);
    }
    this.fog.density = this.state.fogDensity;

    // Update Directional Sunlight & Hemisphere Light
    this.sunLight.intensity =
      0.35 + this.state.sunIntensity * 3.1 + this.lightningFlash * 2.4;
    this.sunLight.color
      .set('#9ab0bd')
      .lerp(new THREE.Color('#ffe1ad'), this.state.sunIntensity);

    this.hemiLight.intensity = 0.72 + this.state.sunIntensity * 0.65;
    this.hemiLight.color
      .set('#7a939e')
      .lerp(new THREE.Color('#b9dcff'), 1 - this.state.cloudCover);
    this.hemiLight.groundColor
      .set('#1f2b22')
      .lerp(new THREE.Color('#475938'), this.state.sunIntensity);

    // Update Sunbeams (especially radiant in "After Rain" when mist + sunlight coexist!)
    const beamStrength =
      this.state.sunIntensity * (0.055 + this.state.wetness * 0.045) * (1.0 - this.state.rainIntensity);
    this.sunbeamMat.uniforms.uOpacity.value = beamStrength;
    this.sunbeamMat.uniforms.uTime.value = time;
    this.sunbeamGroup.visible = beamStrength > 0.004;

    // Update Falling Rain Shader
    this.rainMesh.visible = this.state.rainIntensity > 0.015;
    this.rainUniforms.uTime.value = time;
    this.rainUniforms.uRainIntensity.value = this.state.rainIntensity;
    this.rainUniforms.uWindOffset.value.set(
      0.82 * this.state.windStrength * 2.1,
      0.57 * this.state.windStrength * 2.1
    );
    this.rainUniforms.uCamPos.value.copy(cameraPos);

    // Update Roof Eave Water Drips (active during Rain AND lingering gently in After Rain!)
    const showDrips = this.state.roofDripRate > 0.03;
    this.dripMesh.visible = showDrips;
    if (showDrips) {
      this.dripMat.opacity = Math.min(0.75, this.state.roofDripRate * 0.85);
      const dummy = new THREE.Object3D();
      const activeCount = Math.floor(this.dripData.length * Math.min(1, this.state.roofDripRate * 1.15));
      this.dripMesh.count = activeCount;
      for (let i = 0; i < activeCount; i++) {
        const d = this.dripData[i];
        d.phase = (d.phase + dt * d.speed * (0.65 + this.state.roofDripRate * 0.7)) % 1.0;
        // Gravity acceleration: y = startY - phase^2 * startY
        const curY = d.startY * (1.0 - d.phase * d.phase);
        dummy.position.set(d.x, Math.max(0.05, curY), d.z);
        dummy.updateMatrix();
        this.dripMesh.setMatrixAt(i, dummy.matrix);
      }
      this.dripMesh.instanceMatrix.needsUpdate = true;
    }

    this.updateEnvironmentMap(false);
  }
}
