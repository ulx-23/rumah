import * as THREE from 'three';
import { CollisionWorld } from '../world/CollisionWorld';
import { FlowerInspectInfo, Interactable, SeatTarget, SurfaceMaterialType, WeatherPreset } from '../types';

export class PlayerController {
  public position = new THREE.Vector3(0.35, 0.0, 15.8); // Feet world position on stone footpath
  private velocity = new THREE.Vector3();
  private verticalVel = 0;
  private isGrounded = true;

  public yaw = 0.02; // Looking North (-Z) directly toward cabin front porch!
  public pitch = 0.04;
  public mouseSensitivity = 1.0;

  private readonly eyeHeight = 1.64;
  private readonly bodyHeight = 1.78;
  private readonly bodyRadius = 0.33;

  public isExploring = false;
  public isPointerLocked = false;
  private isMouseDragging = false;

  private keys: Record<string, boolean> = {};
  private strideAccum = 0;
  private headBobPhase = 0;
  private currentSurface: SurfaceMaterialType = 'stone_path';

  // Interaction, Sitting & Botanical Close-up Zoom
  private interactables: Interactable[] = [];
  private raycaster = new THREE.Raycaster();
  public hoveredInteractable: Interactable | null = null;

  public activeSeat: SeatTarget | null = null;
  public activeFlowerInspect: FlowerInspectInfo | null = null;
  private currentFov = 64;

  constructor(
    public camera: THREE.PerspectiveCamera,
    private domElement: HTMLElement,
    private collision: CollisionWorld,
    private callbacks: {
      onFootstep: (surface: SurfaceMaterialType, isRunning: boolean) => void;
      onOpenMenu: () => void;
      onQuickWeather: (preset: WeatherPreset) => void;
    }
  ) {
    this.camera.rotation.order = 'YXZ';
    this.setupInputs();
  }

  public setInteractables(list: Interactable[]): void {
    this.interactables = list;
  }

  public enterSeat(seat: SeatTarget): void {
    this.activeFlowerInspect = null;
    this.activeSeat = seat;
    this.yaw = seat.lookYaw;
    this.pitch = seat.lookPitch;
    this.velocity.set(0, 0, 0);
  }

  public leaveSeat(): void {
    if (!this.activeSeat) return;
    this.position.copy(this.activeSeat.exitPos);
    this.activeSeat = null;
    this.verticalVel = 0;
  }

  public enterFlowerInspect(info: FlowerInspectInfo): void {
    if (this.activeSeat) return;
    if (this.activeFlowerInspect && this.activeFlowerInspect.title === info.title) {
      this.activeFlowerInspect = null;
      return;
    }
    this.activeFlowerInspect = info;
    const eye = new THREE.Vector3(this.position.x, this.position.y + this.eyeHeight, this.position.z);
    const dir = info.focusPoint.clone().sub(eye).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85));
  }

  public startExploration(requestLock = true): void {
    this.isExploring = true;
    if (requestLock && this.domElement.requestPointerLock) {
      try {
        const res = this.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Fallback drag look remains available if pointer lock is restricted
      }
    }
  }

  public exitToCinematicOverview(): void {
    this.isExploring = false;
    this.activeSeat = null;
    this.activeFlowerInspect = null;
    this.hoveredInteractable = null;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  private setupInputs(): void {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;

      if (e.code === 'Escape') {
        if (this.isExploring) {
          if (this.activeFlowerInspect) {
            this.activeFlowerInspect = null;
          } else {
            this.callbacks.onOpenMenu();
          }
        }
        return;
      }

      if (!this.isExploring) return;

      // Quick weather hotkeys 1-5
      if (e.code === 'Digit1') this.callbacks.onQuickWeather('light_rain');
      if (e.code === 'Digit2') this.callbacks.onQuickWeather('rain');
      if (e.code === 'Digit3') this.callbacks.onQuickWeather('heavy_rain');
      if (e.code === 'Digit4') this.callbacks.onQuickWeather('after_rain');
      if (e.code === 'Digit5') this.callbacks.onQuickWeather('clear');

      if (e.code === 'KeyE') {
        if (this.activeSeat) {
          this.leaveSeat();
          return;
        }
        if (this.activeFlowerInspect) {
          this.activeFlowerInspect = null;
          return;
        }
        if (this.hoveredInteractable) {
          this.hoveredInteractable.onInteract();
        }
      }

      if (e.code === 'Space') {
        if (this.activeSeat) {
          this.leaveSeat();
          return;
        }
        if (this.isGrounded) {
          this.verticalVel = 5.5;
          this.isGrounded = false;
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.domElement;
      const wasLocked = this.isPointerLocked;
      this.isPointerLocked = locked;

      if (wasLocked && !locked && this.isExploring) {
        this.callbacks.onOpenMenu();
      }
    });

    this.domElement.addEventListener('mousedown', (e) => {
      if (!this.isExploring) return;
      this.isMouseDragging = true;
      if (!this.isPointerLocked && e.button === 0 && this.domElement.requestPointerLock) {
        try {
          const res = this.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch {
          // Ignore
        }
      }
    });

    window.addEventListener('mouseup', () => {
      this.isMouseDragging = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isExploring) return;
      if (!this.isPointerLocked && !this.isMouseDragging) return;

      const sens = 0.0021 * this.mouseSensitivity;
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.46, 1.46);
    });
  }

  private updateHoverRaycast(): void {
    if (!this.isExploring || this.activeSeat) {
      this.hoveredInteractable = null;
      return;
    }

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const camPos = this.camera.position;
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);

    let best: Interactable | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.interactables.length; i++) {
      const item = this.interactables[i];
      const maxDist = item.maxDistance ?? 2.75;

      const hits = this.raycaster.intersectObjects(item.meshes, true);
      if (hits.length > 0 && hits[0].distance <= maxDist) {
        if (hits[0].distance < bestScore) {
          bestScore = hits[0].distance;
          best = item;
        }
        continue;
      }

      const toItem = item.position.clone().sub(camPos);
      const dist = toItem.length();
      if (dist <= maxDist) {
        const align = toItem.normalize().dot(camFwd);
        if (align > 0.92) {
          const score = dist + (1.0 - align) * 4.0;
          if (score < bestScore) {
            bestScore = score;
            best = item;
          }
        }
      }
    }

    this.hoveredInteractable = best;
  }

  public update(time: number, dt: number): void {
    if (!this.isExploring) {
      const orbitAngle = Math.sin(time * 0.09) * 0.48;
      const radius = 17.8 + Math.cos(time * 0.07) * 1.6;
      const cx = Math.sin(orbitAngle) * radius;
      const cz = 5.0 + Math.cos(orbitAngle) * radius;
      this.camera.position.set(cx, 2.85 + Math.sin(time * 0.14) * 0.35, cz);
      this.camera.lookAt(0, 2.6, 2.2);
      if (Math.abs(this.camera.fov - 56) > 0.1) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 56, dt * 4);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const targetFov = this.activeFlowerInspect ? 36 : 64;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, Math.min(1, dt * 7.5));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.activeSeat) {
      this.camera.position.lerp(this.activeSeat.seatPos, Math.min(1, dt * 8.0));
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.hoveredInteractable = null;
      return;
    }

    let moveForward = 0;
    let moveRight = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) moveForward += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) moveForward -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) moveRight += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) moveRight -= 1;

    if ((moveForward !== 0 || moveRight !== 0) && this.activeFlowerInspect) {
      this.activeFlowerInspect = null;
    }

    const isRunning = Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']);
    const targetSpeed = isRunning ? 6.1 : 3.45;

    const forwardVec = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const wishDir = new THREE.Vector3()
      .addScaledVector(forwardVec, moveForward)
      .addScaledVector(rightVec, moveRight);
    if (wishDir.lengthSq() > 0) wishDir.normalize();

    const accel = this.isGrounded ? 14.0 : 5.0;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishDir.x * targetSpeed, Math.min(1, dt * accel));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishDir.z * targetSpeed, Math.min(1, dt * accel));

    const prevX = this.position.x;
    const prevZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    this.collision.resolveHorizontal(
      this.position,
      this.bodyRadius,
      this.position.y,
      this.position.y + this.bodyHeight
    );

    this.verticalVel -= 15.8 * dt;
    this.position.y += this.verticalVel * dt;

    const support = this.collision.getFloorSupport(this.position.x, this.position.z, this.position.y);
    this.currentSurface = support.surface;

    if (this.position.y <= support.y) {
      this.position.y = support.y;
      this.verticalVel = 0;
      this.isGrounded = true;
    } else if (this.isGrounded && this.verticalVel <= 0 && this.position.y - support.y < 0.35) {
      this.position.y = support.y;
      this.verticalVel = 0;
    } else {
      this.isGrounded = false;
    }

    const ceilingY = this.collision.getCeilingLimit(this.position.x, this.position.z, this.position.y);
    if (this.position.y + this.bodyHeight > ceilingY) {
      this.position.y = Math.max(support.y, ceilingY - this.bodyHeight);
      if (this.verticalVel > 0) this.verticalVel = 0;
    }

    const stepDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    let bobOffset = 0;
    if (this.isGrounded && stepDist > 0.001) {
      this.strideAccum += stepDist;
      const strideLen = isRunning ? 2.15 : 1.65;
      if (this.strideAccum >= strideLen) {
        this.strideAccum = 0;
        this.callbacks.onFootstep(this.currentSurface, isRunning);
      }
      this.headBobPhase += stepDist * (isRunning ? 3.2 : 3.6);
      bobOffset = Math.sin(this.headBobPhase) * (isRunning ? 0.032 : 0.019);
    } else {
      this.headBobPhase = 0;
    }

    this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeight + bobOffset,
      this.position.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    this.updateHoverRaycast();
  }
}
