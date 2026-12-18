import './style.css';
import * as THREE from 'three';
import { ProceduralTextureLibrary } from './textures/ProceduralTextures';
import { CollisionWorld } from './world/CollisionWorld';
import { ForestEnvironment } from './world/ForestEnvironment';
import { FlowerSystem } from './world/FlowerSystem';
import { CabinArchitecture } from './world/CabinArchitecture';
import { CabinInterior } from './world/CabinInterior';
import { WeatherSystem } from './systems/WeatherSystem';
import { AudioSystem } from './systems/AudioSystem';
import { PlayerController } from './systems/PlayerController';
import { PostProcessingPipeline } from './systems/PostProcessing';
import { UIManager } from './ui/UIManager';

async function bootstrap() {
  const container = document.getElementById('canvas-container')!;

  // 1. High-Fidelity WebGL Renderer with ACESFilmic Tone Mapping & Soft Shadows
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.08, 520);

  // 2. Initialize Core Subsystems
  const audio = new AudioSystem();
  const collision = new CollisionWorld();
  const textures = new ProceduralTextureLibrary();

  // Temporary early UI reference for loading progress bar
  let player!: PlayerController;
  let weather!: WeatherSystem;
  let forest!: ForestEnvironment;
  let interior!: CabinInterior;
  let postFX!: PostProcessingPipeline;

  const ui = new UIManager({
    onPlayResume: () => {
      audio.unlockAndStart(interior.fireplaceWorldPos, interior.tvWorldPos);
      player.startExploration(true);
    },
    onExitToOverview: () => {
      player.exitToCinematicOverview();
    },
    onSelectWeather: (preset) => {
      weather.autoCycle = false;
      const chk = document.getElementById('chk-auto-weather') as HTMLInputElement | null;
      if (chk) chk.checked = false;
      weather.setPreset(preset);
    },
    onToggleAutoWeather: (enabled) => {
      weather.autoCycle = enabled;
    },
    onAudioChange: (partial) => {
      Object.assign(audio.settings, partial);
    },
    onQualityChange: (q) => {
      postFX.setQuality(q);
      weather.setQuality(q);
      forest.setQuality(q);
    },
    onMouseSensitivityChange: (sens) => {
      player.mouseSensitivity = sens;
    }
  });

  // Yield one frame so loading splash renders smoothly before generating PBR textures
  textures.setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
  await new Promise((r) => requestAnimationFrame(r));
  textures.buildAll((p) => ui.setLoadingProgress(p * 0.7));
  await new Promise((r) => requestAnimationFrame(r));

  // 3. Build Weather, Forest, Botanical Flowers, Two-Story Cabin Architecture & Complete Interior
  weather = new WeatherSystem(scene, renderer, (strength) => {
    audio.triggerThunder(strength);
  });
  scene.add(weather.group);

  forest = new ForestEnvironment(textures, collision);
  scene.add(forest.group);
  ui.setLoadingProgress(0.85);
  await new Promise((r) => requestAnimationFrame(r));

  player = new PlayerController(camera, renderer.domElement, collision, {
    onFootstep: (surface, isRunning) => {
      audio.playFootstep(surface, weather.state.wetness, isRunning);
    },
    onOpenMenu: () => {
      ui.openMenu();
    },
    onQuickWeather: (preset) => {
      weather.autoCycle = false;
      const chk = document.getElementById('chk-auto-weather') as HTMLInputElement | null;
      if (chk) chk.checked = false;
      weather.setPreset(preset);
      ui.highlightWeatherChoice(preset);
    }
  });

  const flowers = new FlowerSystem(forest.windUniforms, (info) => {
    player.enterFlowerInspect(info);
  });
  scene.add(flowers.group);

  const cabin = new CabinArchitecture(textures, collision, flowers, {
    onPlayDoorSound: (pos, isOpen, isWindow) => audio.playDoorOrWindowSound(pos, isOpen, isWindow),
    onPlaySwitchSound: (pos) => audio.playSwitchClick(pos),
    onSit: (seat) => player.enterSeat(seat)
  });
  scene.add(cabin.group);

  interior = new CabinInterior(textures, collision, flowers, {
    onPlaySwitchSound: (pos) => audio.playSwitchClick(pos),
    onFireplaceToggle: (isOn) => {
      audio.setFireplaceState(isOn);
      audio.playSwitchClick(interior.fireplaceWorldPos);
    },
    onTVToggle: (isOn) => {
      audio.setTVState(isOn);
      audio.playSwitchClick(interior.tvWorldPos);
    },
    onSit: (seat) => player.enterSeat(seat)
  });
  scene.add(interior.group);

  // Register all interactive objects across Cabin Doors/Windows, Interior Props & Botanical Flowers
  player.setInteractables([
    ...cabin.interactables,
    ...interior.interactables,
    ...flowers.interactables
  ]);

  postFX = new PostProcessingPipeline(renderer, scene, camera);

  ui.setLoadingProgress(1.0);
  ui.hideLoadingScreen();

  // Expose non-intrusive inspection helper for QA verification
  (window as unknown as Record<string, unknown>).__retreat = {
    teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
      player.leaveSeat();
      player.position.set(x, y, z);
      player.yaw = yaw;
      player.pitch = pitch;
    },
    setWeather: (preset: 'rain' | 'heavy_rain' | 'light_rain' | 'after_rain' | 'clear') => {
      weather.setPreset(preset);
      ui.highlightWeatherChoice(preset);
    },
    getStatus: () => ({
      pos: player.position.clone(),
      zone: collision.getZoneInfo(camera.position),
      weather: { ...weather.state },
      hovered: player.hoveredInteractable?.getLabel() ?? null,
      fireplaceOn: interior.isFireplaceOn,
      tvOn: interior.isTVOn,
      renderStats: {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles
      }
    })
  };

  // Handle viewport resize cleanly
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    postFX.resize(window.innerWidth, window.innerHeight);
  });

  // 4. Main Real-Time Simulation Loop
  const clock = new THREE.Clock();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTimer = 0;
  const perfReadout = document.getElementById('perf-readout');

  function animate() {
    requestAnimationFrame(animate);
    const rawDt = clock.getDelta();
    const dt = Math.min(0.05, rawDt);
    elapsed += dt;

    fpsFrames++;
    fpsTimer += rawDt;

    player.update(elapsed, dt);

    const zone = collision.getZoneInfo(camera.position);

    weather.update(elapsed, dt, camera.position);
    forest.update(elapsed, dt, weather.state, camera.position);
    flowers.update(weather.state);
    cabin.update(elapsed, dt, weather.state);
    interior.update(elapsed, dt, weather.state.windStrength, camera.position);
    audio.update(elapsed, dt, camera, weather.state, zone);

    ui.updateHUD(
      weather.state.preset,
      zone,
      player.hoveredInteractable,
      player.activeSeat,
      player.activeFlowerInspect
    );

    renderer.info.reset();
    postFX.render(weather.state, zone.isIndoors);

    if (fpsTimer >= 0.35 || elapsed < 0.1) {
      const fps = fpsTimer > 0.001 ? Math.round(fpsFrames / fpsTimer) : 60;
      if (perfReadout) {
        perfReadout.textContent = `${fps} FPS • ${renderer.info.render.calls} Draw Calls`;
      }
      fpsFrames = 0;
      fpsTimer = 0;
    }
  }

  animate();
}

bootstrap();
