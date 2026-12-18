import {
  AudioSettingsState,
  FlowerInspectInfo,
  GraphicsQuality,
  Interactable,
  SeatTarget,
  WeatherPreset,
  ZoneInfo
} from '../types';

const WEATHER_LABELS: Record<WeatherPreset, { name: string; dotColor: string }> = {
  rain: { name: 'Hujan Tenang (Rain)', dotColor: '#7fb8d8' },
  heavy_rain: { name: 'Hujan Deras (Heavy Rain)', dotColor: '#5b8fb8' },
  light_rain: { name: 'Gerimis Lembut (Light Rain)', dotColor: '#9fd0e6' },
  after_rain: { name: 'Seusai Hujan (After Rain)', dotColor: '#f2c06b' },
  clear: { name: 'Cerah Segar (Clear Weather)', dotColor: '#ffd466' }
};

export class UIManager {
  private menuOverlay = document.getElementById('menu-overlay')!;
  private hud = document.getElementById('hud')!;
  private playBtn = document.getElementById('btn-play')!;
  private playBtnText = document.getElementById('play-btn-text')!;
  private exitBtn = document.getElementById('btn-exit')!;
  private loadingScreen = document.getElementById('loading-screen')!;
  private loaderFill = document.getElementById('loader-fill')!;

  private statusWeather = document.getElementById('status-weather')!;
  private statusZone = document.getElementById('status-zone')!;
  private weatherDot = document.getElementById('weather-dot')!;
  private reticle = document.getElementById('reticle')!;
  private interactPrompt = document.getElementById('interact-prompt')!;
  private interactLabel = document.getElementById('interact-label')!;
  private sitBanner = document.getElementById('sit-banner')!;
  private flowerCard = document.getElementById('flower-card')!;
  private flowerCardTitle = document.getElementById('flower-card-title')!;
  private flowerCardDesc = document.getElementById('flower-card-desc')!;

  public isMenuOpen = true;
  private hasStartedOnce = false;

  constructor(private callbacks: {
    onPlayResume: () => void;
    onExitToOverview: () => void;
    onSelectWeather: (preset: WeatherPreset) => void;
    onToggleAutoWeather: (enabled: boolean) => void;
    onAudioChange: (settings: Partial<AudioSettingsState>) => void;
    onQualityChange: (q: GraphicsQuality) => void;
    onMouseSensitivityChange: (sens: number) => void;
  }) {
    this.bindMenuEvents();
  }

  public setLoadingProgress(p: number): void {
    this.loaderFill.style.width = `${Math.round(p * 100)}%`;
  }

  public hideLoadingScreen(): void {
    this.loadingScreen.classList.add('hidden');
    setTimeout(() => {
      this.loadingScreen.style.display = 'none';
    }, 750);
  }

  private bindMenuEvents(): void {
    // Tab switching
    const tabBtns = document.querySelectorAll<HTMLButtonElement>('.tab-btn');
    const panels = document.querySelectorAll<HTMLElement>('.settings-panel');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabBtns.forEach((b) => b.classList.remove('active'));
        panels.forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        const targetId = btn.dataset.tab!;
        document.getElementById(targetId)?.classList.add('active');
      });
    });

    // Play / Resume
    this.playBtn.addEventListener('click', () => {
      this.hasStartedOnce = true;
      this.playBtnText.textContent = 'Lanjutkan / Resume';
      this.closeMenu();
      this.callbacks.onPlayResume();
    });

    // Exit to tranquil forest cabin overview
    this.exitBtn.addEventListener('click', () => {
      this.hasStartedOnce = false;
      this.playBtnText.textContent = 'Play / Mulai';
      this.openMenu();
      this.callbacks.onExitToOverview();
    });

    // Weather preset buttons
    const weatherBtns = document.querySelectorAll<HTMLButtonElement>('.weather-choice');
    weatherBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.weather as WeatherPreset;
        this.highlightWeatherChoice(preset);
        this.callbacks.onSelectWeather(preset);
      });
    });

    // Auto dynamic weather toggle
    const autoChk = document.getElementById('chk-auto-weather') as HTMLInputElement;
    autoChk.addEventListener('change', () => {
      this.callbacks.onToggleAutoWeather(autoChk.checked);
    });

    // Audio sliders
    const bindAudioSlider = (id: string, valId: string, key: keyof AudioSettingsState) => {
      const input = document.getElementById(id) as HTMLInputElement;
      const out = document.getElementById(valId)!;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        out.textContent = `${v}%`;
        this.callbacks.onAudioChange({ [key]: v / 100 });
      });
    };

    bindAudioSlider('vol-rain', 'val-vol-rain', 'rainVolume');
    bindAudioSlider('vol-wind', 'val-vol-wind', 'windVolume');
    bindAudioSlider('vol-fire', 'val-vol-fire', 'fireplaceVolume');
    bindAudioSlider('vol-env', 'val-vol-env', 'envVolume');

    // Graphics quality buttons
    const qBtns = document.querySelectorAll<HTMLButtonElement>('.quality-choice');
    qBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        qBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onQualityChange(btn.dataset.quality as GraphicsQuality);
      });
    });

    // Mouse sensitivity slider
    const sensSlider = document.getElementById('mouse-sens') as HTMLInputElement;
    const sensVal = document.getElementById('val-mouse-sens')!;
    sensSlider.addEventListener('input', () => {
      const mult = Number(sensSlider.value) / 100;
      sensVal.textContent = `${mult.toFixed(1)}x`;
      this.callbacks.onMouseSensitivityChange(mult);
    });
  }

  public highlightWeatherChoice(preset: WeatherPreset): void {
    const weatherBtns = document.querySelectorAll<HTMLButtonElement>('.weather-choice');
    weatherBtns.forEach((b) => {
      b.classList.toggle('active', b.dataset.weather === preset);
    });
  }

  public openMenu(): void {
    this.isMenuOpen = true;
    this.menuOverlay.classList.remove('hidden');
    this.hud.classList.add('hidden');
  }

  public closeMenu(): void {
    this.isMenuOpen = false;
    this.menuOverlay.classList.add('hidden');
    this.hud.classList.remove('hidden');
  }

  public updateHUD(
    preset: WeatherPreset,
    zone: ZoneInfo,
    hovered: Interactable | null,
    activeSeat: SeatTarget | null,
    activeFlower: FlowerInspectInfo | null
  ): void {
    if (this.isMenuOpen) return;

    const wInfo = WEATHER_LABELS[preset];
    this.statusWeather.textContent = wInfo.name;
    this.weatherDot.style.background = wInfo.dotColor;
    this.weatherDot.style.boxShadow = `0 0 8px ${wInfo.dotColor}`;
    this.statusZone.textContent = zone.zoneName;

    this.highlightWeatherChoice(preset);

    // Reticle & Interaction Pill
    if (hovered && !activeSeat && !activeFlower) {
      this.reticle.classList.add('active');
      this.interactLabel.textContent = hovered.getLabel();
      this.interactPrompt.classList.remove('hidden');
    } else {
      this.reticle.classList.remove('active');
      this.interactPrompt.classList.add('hidden');
    }

    // Sitting Banner
    if (activeSeat) {
      this.sitBanner.classList.remove('hidden');
    } else {
      this.sitBanner.classList.add('hidden');
    }

    // Close-up Botanical Flower Inspection Card
    if (activeFlower) {
      this.flowerCardTitle.textContent = activeFlower.title;
      this.flowerCardDesc.textContent = activeFlower.description;
      this.flowerCard.classList.remove('hidden');
    } else {
      this.flowerCard.classList.add('hidden');
    }
  }
}
