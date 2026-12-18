import * as THREE from 'three';
import { AudioSettingsState, SurfaceMaterialType, WeatherState, ZoneInfo } from '../types';

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private isStarted = false;

  public settings: AudioSettingsState = {
    rainVolume: 0.8,
    windVolume: 0.7,
    fireplaceVolume: 0.85,
    envVolume: 0.8
  };

  // Master & Indoor Occlusion Nodes
  private masterGain!: GainNode;
  private exteriorOcclusionFilter!: BiquadFilterNode;
  private exteriorOcclusionGain!: GainNode;

  // Weather & Ambient Continuous Buses
  private rainLightGain!: GainNode;
  private rainHeavyGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private leafRustleGain!: GainNode;
  private insectGain!: GainNode;

  // Spatial 3D Sources
  private firePanner!: PannerNode;
  private fireRumbleGain!: GainNode;
  private fireActive = true;

  private tvPanner!: PannerNode;
  private tvGain!: GainNode;
  private tvActive = false;
  private nextTvNoteTime = 0;

  private dripPanners: PannerNode[] = [];
  private birdPanner!: PannerNode;

  // Procedural Noise Buffer (4 seconds seamless)
  private whiteNoiseBuffer!: AudioBuffer;
  private pinkNoiseBuffer!: AudioBuffer;

  // Event timers
  private nextFireCrackle = 0.2;
  private nextRoofDrip = 0.3;
  private nextBirdSong = 1.2;

  public unlockAndStart(fireplacePos: THREE.Vector3, tvPos: THREE.Vector3): void {
    if (this.isStarted) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.isStarted = true;

    this.buildNoiseBuffers();
    this.setupAudioGraph(fireplacePos, tvPos);
  }

  private buildNoiseBuffers(): void {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = sr * 4;

    this.whiteNoiseBuffer = ctx.createBuffer(1, len, sr);
    this.pinkNoiseBuffer = ctx.createBuffer(1, len, sr);
    const white = this.whiteNoiseBuffer.getChannelData(0);
    const pink = this.pinkNoiseBuffer.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      white[i] = w;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;

      // Crossfade loop seam
      if (i < 1024) {
        const fade = i / 1024;
        white[i] *= fade;
        pink[i] *= fade;
      } else if (i > len - 1024) {
        const fade = (len - i) / 1024;
        white[i] *= fade;
        pink[i] *= fade;
      }
    }
  }

  private createLoopNoise(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(0);
    return src;
  }

  private createSpatialPanner(x: number, y: number, z: number, refDist = 2.0, maxDist = 28.0): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.35;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    return p;
  }

  private setupAudioGraph(fireplacePos: THREE.Vector3, tvPos: THREE.Vector3): void {
    const ctx = this.ctx!;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.88;
    this.masterGain.connect(ctx.destination);

    // Exterior Lowpass Occlusion Filter (muffles rain & wind cozily when player enters cabin!)
    this.exteriorOcclusionFilter = ctx.createBiquadFilter();
    this.exteriorOcclusionFilter.type = 'lowpass';
    this.exteriorOcclusionFilter.frequency.value = 18000;

    this.exteriorOcclusionGain = ctx.createGain();
    this.exteriorOcclusionGain.gain.value = 1.0;

    this.exteriorOcclusionFilter.connect(this.exteriorOcclusionGain);
    this.exteriorOcclusionGain.connect(this.masterGain);

    // 1. Steady Soothing Forest Rain Layer
    const rainSrc1 = this.createLoopNoise(this.pinkNoiseBuffer);
    const rainBP1 = ctx.createBiquadFilter();
    rainBP1.type = 'bandpass';
    rainBP1.frequency.value = 1350;
    rainBP1.Q.value = 0.55;
    this.rainLightGain = ctx.createGain();
    this.rainLightGain.gain.value = 0.25;
    rainSrc1.connect(rainBP1);
    rainBP1.connect(this.rainLightGain);
    this.rainLightGain.connect(this.exteriorOcclusionFilter);

    // 2. Heavy Rain Patter & Deep Foliage Roar Layer
    const rainSrc2 = this.createLoopNoise(this.whiteNoiseBuffer);
    const rainHP2 = ctx.createBiquadFilter();
    rainHP2.type = 'bandpass';
    rainHP2.frequency.value = 3200;
    rainHP2.Q.value = 0.7;
    this.rainHeavyGain = ctx.createGain();
    this.rainHeavyGain.gain.value = 0.08;
    rainSrc2.connect(rainHP2);
    rainHP2.connect(this.rainHeavyGain);
    this.rainHeavyGain.connect(this.exteriorOcclusionFilter);

    // 3. Organic Sweeping Wind Layer
    const windSrc = this.createLoopNoise(this.pinkNoiseBuffer);
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 2.4;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.15;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.exteriorOcclusionFilter);

    // 4. Rustling Pine Needles & Leaves Layer
    const leafSrc = this.createLoopNoise(this.whiteNoiseBuffer);
    const leafFilter = ctx.createBiquadFilter();
    leafFilter.type = 'bandpass';
    leafFilter.frequency.value = 4400;
    leafFilter.Q.value = 1.6;
    this.leafRustleGain = ctx.createGain();
    this.leafRustleGain.gain.value = 0.03;
    leafSrc.connect(leafFilter);
    leafFilter.connect(this.leafRustleGain);
    this.leafRustleGain.connect(this.exteriorOcclusionFilter);

    // 5. Gentle Forest Insects Shimmer
    const insSrc = this.createLoopNoise(this.whiteNoiseBuffer);
    const insFilter = ctx.createBiquadFilter();
    insFilter.type = 'bandpass';
    insFilter.frequency.value = 6400;
    insFilter.Q.value = 12.0;
    this.insectGain = ctx.createGain();
    this.insectGain.gain.value = 0.008;
    insSrc.connect(insFilter);
    insFilter.connect(this.insectGain);
    this.insectGain.connect(this.exteriorOcclusionFilter);

    // 6. 3D Spatial Fireplace Hearth Rumble + Wood Crackles
    this.firePanner = this.createSpatialPanner(fireplacePos.x, fireplacePos.y, fireplacePos.z, 1.6, 16.0);
    this.firePanner.connect(this.masterGain);

    const fireNoise = this.createLoopNoise(this.pinkNoiseBuffer);
    const fireLow = ctx.createBiquadFilter();
    fireLow.type = 'lowpass';
    fireLow.frequency.value = 210;
    this.fireRumbleGain = ctx.createGain();
    this.fireRumbleGain.gain.value = 0.28;
    fireNoise.connect(fireLow);
    fireLow.connect(this.fireRumbleGain);
    this.fireRumbleGain.connect(this.firePanner);

    // 7. 3D Spatial Television Audio Panner
    this.tvPanner = this.createSpatialPanner(tvPos.x, tvPos.y, tvPos.z, 1.5, 14.0);
    this.tvGain = ctx.createGain();
    this.tvGain.gain.value = 0.0;
    this.tvGain.connect(this.tvPanner);
    this.tvPanner.connect(this.masterGain);

    // Gentle TV stream background whisper
    const tvStream = this.createLoopNoise(this.pinkNoiseBuffer);
    const tvFilter = ctx.createBiquadFilter();
    tvFilter.type = 'bandpass';
    tvFilter.frequency.value = 850;
    tvFilter.Q.value = 1.2;
    const tvStreamSub = ctx.createGain();
    tvStreamSub.gain.value = 0.07;
    tvStream.connect(tvFilter);
    tvFilter.connect(tvStreamSub);
    tvStreamSub.connect(this.tvGain);

    // 8. 4 Spatial Roof-Eave Water Drip Panners surrounding the cabin
    const eaveCoords: Array<[number, number, number]> = [
      [0, 3.2, 8.6],   // Front porch eave
      [-7.7, 3.2, 1.0], // West living/bedroom windows
      [7.7, 3.2, 1.5],  // East kitchen/reading windows
      [0, 3.4, -6.1]    // Back windows
    ];
    eaveCoords.forEach(([ex, ey, ez]) => {
      const p = this.createSpatialPanner(ex, ey, ez, 2.2, 22.0);
      p.connect(this.exteriorOcclusionFilter);
      this.dripPanners.push(p);
    });

    // 9. Spatial Songbird Panner
    this.birdPanner = this.createSpatialPanner(8, 7, 12, 4.0, 45.0);
    this.birdPanner.connect(this.exteriorOcclusionFilter);
  }

  public setFireplaceState(isOn: boolean): void {
    this.fireActive = isOn;
  }

  public setTVState(isOn: boolean): void {
    this.tvActive = isOn;
  }

  public triggerThunder(strength: number): void {
    if (!this.ctx || !this.isStarted) return;
    const ctx = this.ctx;
    // Realistic speed-of-sound delay after lightning flash (0.7s - 2.1s)
    const delay = 0.7 + (1.2 - strength * 0.5);
    const start = ctx.currentTime + Math.max(0.25, delay);

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190 + strength * 120, start);
    lp.frequency.exponentialRampToValueAtTime(52, start + 3.8);

    const g = ctx.createGain();
    const peak = 0.55 * strength * this.settings.rainVolume;
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(peak, start + 0.16);
    g.gain.exponentialRampToValueAtTime(peak * 0.45, start + 0.9);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 4.2);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.exteriorOcclusionFilter);
    src.start(start);
    src.stop(start + 4.3);
  }

  private triggerWoodCrackle(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200 + Math.random() * 2400;
    bp.Q.value = 3.5;

    const g = ctx.createGain();
    const amp = (0.08 + Math.random() * 0.18) * this.settings.fireplaceVolume;
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025 + Math.random() * 0.045);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.firePanner);
    src.start(now, Math.random() * 2.0, 0.08);
  }

  private triggerRoofWaterDrip(): void {
    if (!this.ctx || this.dripPanners.length === 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panner = this.dripPanners[Math.floor(Math.random() * this.dripPanners.length)];

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 720 + Math.random() * 520;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.65, now + 0.045);

    const g = ctx.createGain();
    const vol = (0.035 + Math.random() * 0.04) * this.settings.envVolume;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.065);

    osc.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  private triggerSongbirdPhrase(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Reposition bird panner in surrounding pine canopies
    const ang = Math.random() * Math.PI * 2;
    const dist = 10 + Math.random() * 18;
    this.birdPanner.positionX.setValueAtTime(Math.cos(ang) * dist, now);
    this.birdPanner.positionY.setValueAtTime(5 + Math.random() * 7, now);
    this.birdPanner.positionZ.setValueAtTime(Math.sin(ang) * dist + 4, now);

    const notes = 2 + Math.floor(Math.random() * 3);
    const base = 2100 + Math.random() * 1200;

    for (let n = 0; n < notes; n++) {
      const t0 = now + n * (0.11 + Math.random() * 0.06);
      const dur = 0.075 + Math.random() * 0.05;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f1 = base * (1 + (n % 2 === 0 ? 0.14 : -0.08));
      const f2 = f1 * (0.88 + Math.random() * 0.32);
      osc.frequency.setValueAtTime(f1, t0);
      osc.frequency.exponentialRampToValueAtTime(f2, t0 + dur);

      const g = ctx.createGain();
      const peak = 0.055 * this.settings.envVolume;
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

      osc.connect(g);
      g.connect(this.birdPanner);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    }
  }

  private triggerTVAmbientNote(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Peaceful pentatonic nature documentary tone (C4, D4, E4, G4, A4, C5)
    const freqs = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
    const f = freqs[Math.floor(Math.random() * freqs.length)];

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 950;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.08, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 2.4);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.tvGain);
    osc.start(now);
    osc.stop(now + 2.5);
  }

  public playFootstep(surface: SurfaceMaterialType, wetness: number, isRunning: boolean): void {
    if (!this.ctx || !this.isStarted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const volScale = this.settings.envVolume * (isRunning ? 1.15 : 0.82);
    if (volScale < 0.01) return;

    if (surface === 'wood' || surface === 'carpet') {
      // Warm resonant timber floorboard thud (softer on carpet)
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(surface === 'carpet' ? 95 : 132, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.085);

      const g = ctx.createGain();
      const amp = (surface === 'carpet' ? 0.07 : 0.14) * volScale;
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (surface === 'tile') {
      // Crisp ceramic bathroom tile step
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100;
      bp.Q.value = 2.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09 * volScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random(), 0.07);
    } else {
      // Forest earth / gravel stone path + subtle wet puddle splash when wet!
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = surface === 'stone_path' ? 1450 : 880;
      bp.Q.value = 1.1;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11 * volScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 2, 0.12);

      if (wetness > 0.45) {
        const wetSrc = ctx.createBufferSource();
        wetSrc.buffer = this.whiteNoiseBuffer;
        const wbp = ctx.createBiquadFilter();
        wbp.type = 'bandpass';
        wbp.frequency.value = 3400;
        const wg = ctx.createGain();
        wg.gain.setValueAtTime(0.045 * wetness * volScale, now + 0.015);
        wg.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
        wetSrc.connect(wbp);
        wbp.connect(wg);
        wg.connect(this.masterGain);
        wetSrc.start(now + 0.015, Math.random(), 0.09);
      }
    }
  }

  public playDoorOrWindowSound(pos: THREE.Vector3, isOpen: boolean, isWindow = false): void {
    if (!this.ctx || !this.isStarted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const panner = this.createSpatialPanner(pos.x, pos.y, pos.z, 1.5, 18.0);
    panner.connect(this.masterGain);

    // Subtle wood creak sweep + latch click
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const fStart = isWindow ? 320 : 185;
    const fEnd = isOpen ? fStart * 1.28 : fStart * 0.76;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.linearRampToValueAtTime(fEnd, now + 0.24);

    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = isWindow ? 620 : 380;
    lp.Q.value = 4.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075 * this.settings.envVolume, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);

    osc.connect(lp);
    lp.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playSwitchClick(pos: THREE.Vector3): void {
    if (!this.ctx || !this.isStarted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panner = this.createSpatialPanner(pos.x, pos.y, pos.z, 1.2, 12.0);
    panner.connect(this.masterGain);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09 * this.settings.envVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    osc.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public update(
    time: number,
    dt: number,
    camera: THREE.Camera,
    weather: WeatherState,
    zone: ZoneInfo
  ): void {
    if (!this.ctx || !this.isStarted) return;
    const ctx = this.ctx;

    // 1. Sync 3D AudioListener position & orientation with Camera
    const listener = ctx.listener;
    const camPos = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    if (listener.positionX) {
      listener.positionX.value = camPos.x;
      listener.positionY.value = camPos.y;
      listener.positionZ.value = camPos.z;
      listener.forwardX.value = fwd.x;
      listener.forwardY.value = fwd.y;
      listener.forwardZ.value = fwd.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    } else {
      listener.setPosition(camPos.x, camPos.y, camPos.z);
      listener.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }

    // 2. Dynamic Indoor vs Outdoor Acoustic Muffler (soft, warm muffled rain inside cabin!)
    let targetCutoff = 18500;
    let targetExtGain = 1.0;
    if (zone.isIndoors) {
      // Closed cabin = 780Hz warm muffled rain; opening windows/doors lets crisp high frequencies in!
      targetCutoff = THREE.MathUtils.lerp(780, 6200, zone.openApertureFactor);
      targetExtGain = THREE.MathUtils.lerp(0.38, 0.78, zone.openApertureFactor);
    } else if (zone.isRoofSheltered) {
      targetCutoff = 13500;
      targetExtGain = 0.92;
    }

    const smooth = Math.min(1, dt * 4.5);
    this.exteriorOcclusionFilter.frequency.value = THREE.MathUtils.lerp(
      this.exteriorOcclusionFilter.frequency.value,
      targetCutoff,
      smooth
    );
    this.exteriorOcclusionGain.gain.value = THREE.MathUtils.lerp(
      this.exteriorOcclusionGain.gain.value,
      targetExtGain,
      smooth
    );

    // 3. Weather Continuous Buses
    this.rainLightGain.gain.value = weather.rainIntensity * 0.42 * this.settings.rainVolume;
    this.rainHeavyGain.gain.value =
      Math.pow(weather.rainIntensity, 1.7) * 0.24 * this.settings.rainVolume;

    const gustMod = 0.75 + 0.25 * Math.sin(time * 0.65) + 0.15 * Math.cos(time * 1.4);
    this.windFilter.frequency.value = 180 + weather.windStrength * 260 * gustMod;
    this.windGain.gain.value = weather.windStrength * 0.34 * gustMod * this.settings.windVolume;
    this.leafRustleGain.gain.value =
      weather.windStrength * 0.065 * gustMod * this.settings.envVolume;

    // Forest insects softly emerge when rain eases
    this.insectGain.gain.value =
      (1.0 - weather.rainIntensity) * 0.016 * this.settings.envVolume;

    // 4. Spatial Fireplace Rumble & Stochastic Wood Crackles
    const targetFireRumble = this.fireActive ? 0.32 * this.settings.fireplaceVolume : 0.0;
    this.fireRumbleGain.gain.value = THREE.MathUtils.lerp(
      this.fireRumbleGain.gain.value,
      targetFireRumble,
      smooth
    );
    if (this.fireActive && this.settings.fireplaceVolume > 0.02) {
      this.nextFireCrackle -= dt;
      if (this.nextFireCrackle <= 0) {
        this.nextFireCrackle = 0.08 + Math.random() * 0.36;
        this.triggerWoodCrackle();
      }
    }

    // 5. Spatial Television Audio
    const targetTvGain = this.tvActive ? 0.45 * this.settings.envVolume : 0.0;
    this.tvGain.gain.value = THREE.MathUtils.lerp(this.tvGain.gain.value, targetTvGain, smooth);
    if (this.tvActive && this.settings.envVolume > 0.02) {
      this.nextTvNoteTime -= dt;
      if (this.nextTvNoteTime <= 0) {
        this.nextTvNoteTime = 1.3 + Math.random() * 1.8;
        this.triggerTVAmbientNote();
      }
    }

    // 6. Spatial Roof Water Drips
    if (weather.roofDripRate > 0.06 && this.settings.envVolume > 0.02) {
      this.nextRoofDrip -= dt;
      if (this.nextRoofDrip <= 0) {
        this.nextRoofDrip = (0.14 + Math.random() * 0.35) / Math.max(0.2, weather.roofDripRate);
        this.triggerRoofWaterDrip();
      }
    }

    // 7. Spatial Melodic Forest Birds (After Rain & Clear Weather!)
    if (weather.birdActivity > 0.15 && this.settings.envVolume > 0.02) {
      this.nextBirdSong -= dt;
      if (this.nextBirdSong <= 0) {
        this.nextBirdSong = (1.1 + Math.random() * 2.6) / Math.max(0.25, weather.birdActivity);
        this.triggerSongbirdPhrase();
      }
    }
  }
}
