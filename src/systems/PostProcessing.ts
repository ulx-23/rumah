import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GraphicsQuality, WeatherState } from '../types';

/**
 * Combined Contrast-Adaptive HD Sharpening (CAS) + Cinematic Color Grading + Vignette
 * Delivers crisp HD micro-texture clarity (wood grain, stone, needles, petals) at lightweight DPR!
 */
const CinematicCASGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTexelSize: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uSharpen: { value: 0.42 },
    uWarmth: { value: 0.04 },
    uVignette: { value: 0.25 },
    uContrast: { value: 1.045 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexelSize;
    uniform float uSharpen;
    uniform float uWarmth;
    uniform float uVignette;
    uniform float uContrast;
    varying vec2 vUv;

    void main() {
      vec3 c = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));

      // 5-tap Contrast-Adaptive Sharpening (CAS) — enhances fine wood/foliage detail without edge halos
      if (uSharpen > 0.01) {
        vec3 n = max(texture2D(tDiffuse, vUv + vec2(0.0, -uTexelSize.y)).rgb, vec3(0.0));
        vec3 s = max(texture2D(tDiffuse, vUv + vec2(0.0,  uTexelSize.y)).rgb, vec3(0.0));
        vec3 w = max(texture2D(tDiffuse, vUv + vec2(-uTexelSize.x, 0.0)).rgb, vec3(0.0));
        vec3 e = max(texture2D(tDiffuse, vUv + vec2( uTexelSize.x, 0.0)).rgb, vec3(0.0));

        vec3 minCol = min(c, min(min(n, s), min(w, e)));
        vec3 maxCol = max(c, max(max(n, s), max(w, e)));
        // Adaptive weight attenuates sharpening on already-extreme high-contrast edges
        float amp = clamp(min(minCol.g, 1.0 - maxCol.g) / max(maxCol.g, 0.001), 0.0, 1.0);
        float wgt = -amp * (0.16 * uSharpen);
        c = clamp((c + (n + s + w + e) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
      }

      // Subtle cinema S-curve contrast & atmospheric warmth
      c = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
      c.r += uWarmth * 0.42;
      c.g += uWarmth * 0.15;
      c.b -= uWarmth * 0.22;

      // Gentle optical vignette
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette;
      c *= clamp(vig, 0.0, 1.0);

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `
};

export class PostProcessingPipeline {
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private quality: GraphicsQuality = 'high';

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = this.getDprForQuality('high');

    this.renderer.setPixelRatio(dpr);

    // Lightweight 2x MSAA HalfFloat RenderTarget paired with CAS sharpening gives razor-sharp HD at high FPS
    const rt = new THREE.WebGLRenderTarget(Math.floor(w * dpr), Math.floor(h * dpr), {
      type: THREE.HalfFloatType,
      samples: 2
    });

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);

    this.composer.addPass(new RenderPass(scene, camera));

    // Half-resolution bloom cuts Gaussian blur bandwidth by 75% with identical soft halation
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.22,
      0.48,
      0.88
    );
    this.composer.addPass(this.bloomPass);

    this.composer.addPass(new OutputPass());

    this.gradePass = new ShaderPass(CinematicCASGradeShader);
    this.composer.addPass(this.gradePass);

    this.setQuality('high');
  }

  private getDprForQuality(q: GraphicsQuality): number {
    const native = window.devicePixelRatio || 1;
    // Smart DPR caps paired with CAS HD sharpening keep GPU fill-rate light & crisp
    const cap = q === 'low' ? 0.9 : q === 'medium' ? 1.1 : q === 'high' ? 1.3 : 1.75;
    return Math.min(Math.max(native, 1.0), cap);
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
    const dpr = this.getDprForQuality(q);
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);

    this.bloomPass.enabled = q !== 'low';
    this.gradePass.uniforms.uSharpen.value = q === 'low' ? 0.5 : q === 'ultra' ? 0.35 : 0.45;
    this.resize(window.innerWidth, window.innerHeight);
  }

  public resize(width: number, height: number): void {
    const dpr = this.getDprForQuality(this.quality);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    // Keep bloom at half resolution for ultra-fast soft glow!
    this.bloomPass.setSize(
      Math.max(1, Math.floor(width * 0.5)),
      Math.max(1, Math.floor(height * 0.5))
    );
    this.gradePass.uniforms.uTexelSize.value.set(1 / Math.max(1, width * dpr), 1 / Math.max(1, height * dpr));
  }

  public render(weather: WeatherState, isIndoors: boolean): void {
    const indoorWarm = isIndoors ? 0.04 : 0.0;
    const sunWarm = weather.sunIntensity * 0.035 - weather.rainIntensity * 0.015;
    this.gradePass.uniforms.uWarmth.value = indoorWarm + sunWarm;
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(
      1.05,
      1.16,
      isIndoors ? 0.75 : weather.sunIntensity * 0.5
    );

    this.composer.render();
  }
}
