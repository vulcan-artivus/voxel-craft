import * as THREE from 'three';
import type VoxelWorld from './VoxelWorld';

const MOVE_SPEED = 0.15;
const JUMP_VELOCITY = 0.25;
const GRAVITY = 0.015;
const PLAYER_HEIGHT = 1.7;
const REACH_DISTANCE = 6;
const PITCH_LIMIT = (89 * Math.PI) / 180;

export default class PlayerController {
  public isLocked = false;
  public onBlockRemove: ((x: number, y: number, z: number) => void) | null = null;
  public onBlockPlace: ((x: number, y: number, z: number, type: number) => void) | null = null;
  public selectedBlockType = 1;

  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;

  private yaw = 0;
  private pitch = 0;
  private velocity = new THREE.Vector3();

  private keys: Record<string, boolean> = {};
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Bound handlers for clean add/remove
  private _onMouseMove: (e: MouseEvent) => void;
  private _onPointerDown: (e: PointerEvent) => void;
  private _onKeyDown: (e: KeyboardEvent) => void;
  private _onKeyUp: (e: KeyboardEvent) => void;
  private _onPointerlockChange: () => void;
  private _onPointerlockError: () => void;
  private _onContextMenu: (e: Event) => void;

  // Store world reference for click-time raycasting
  private _world: VoxelWorld | null = null;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;

    // Bind all event handlers
    this._onMouseMove = this.handleMouseMove.bind(this);
    this._onPointerDown = this.handlePointerDown.bind(this);
    this._onKeyDown = this.handleKeyDown.bind(this);
    this._onKeyUp = this.handleKeyUp.bind(this);
    this._onPointerlockChange = this.handlePointerlockChange.bind(this);
    this._onPointerlockError = this.handlePointerlockError.bind(this);
    this._onContextMenu = (e: Event) => e.preventDefault();

    // Register listeners
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('pointerdown', this._onPointerDown);
    document.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('pointerlockchange', this._onPointerlockChange);
    document.addEventListener('pointerlockerror', this._onPointerlockError);
    this.domElement.addEventListener('contextmenu', this._onContextMenu);
  }

  // ─── Pointer Lock ──────────────────────────────────────────────

  lock(): void {
    this.domElement.requestPointerLock();
  }

  unlock(): void {
    document.exitPointerLock();
  }

  // ─── Mouse Look ────────────────────────────────────────────────

  private handleMouseMove(event: MouseEvent): void {
    if (!this.isLocked) return;

    const sensitivity = 0.002;
    this.yaw -= event.movementX * sensitivity;
    this.pitch -= event.movementY * sensitivity;

    // Clamp pitch to ±89°
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));

    // Apply rotation via Euler (YXZ order: yaw around Y first, then pitch around X)
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
  }

  // ─── Pointer Lock State ────────────────────────────────────────

  private handlePointerlockChange(): void {
    this.isLocked = document.pointerLockElement === this.domElement;
    if (!this.isLocked) {
      // Clear all keys on unlock to prevent stuck movement
      this.keys = {};
    }
  }

  private handlePointerlockError(): void {
    console.error('PlayerController: Pointer lock error');
  }

  // ─── Keyboard ──────────────────────────────────────────────────

  private handleKeyDown(event: KeyboardEvent): void {
    this.keys[event.code] = true;

    // Number keys 1-7 change selected block type
    if (event.code >= 'Digit1' && event.code <= 'Digit7') {
      this.selectedBlockType = parseInt(event.code.charAt(5), 10);
      return;
    }

    if (!this.isLocked) {
      if (event.code === 'Enter' || event.code === 'Space') {
        this.lock();
      }
      return;
    }

    // Keyboard fallback for trackpad-only users.
    if (event.code === 'KeyE') {
      this.removeBlock();
    } else if (event.code === 'KeyQ') {
      this.placeBlock();
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    this.keys[event.code] = false;
  }

  // ─── Block Interaction (Mouse Click) ───────────────────────────

  private handlePointerDown(event: PointerEvent): void {
    if (!this.isLocked) {
      // Clicking while unlocked → lock
      this.lock();
      return;
    }

    const isPlace = event.button === 2 || event.button === 1 || (event.button === 0 && event.ctrlKey);
    const isBreak = event.button === 0 && !event.ctrlKey;

    if (isBreak) {
      this.removeBlock();
    } else if (isPlace) {
      this.placeBlock();
    }
  }

  /**
   * Raycast into the voxel world by stepping along the ray in small increments.
   * Returns the block coordinate hit and the previous air block (for face-adjacent placement).
   */
  private raycastVoxel(
    world: VoxelWorld | null
  ): { hit: THREE.Vector3; previous: THREE.Vector3 } | null {
    if (!world) return null;

    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const origin = this.camera.position.clone();

    const step = 0.05;
    const maxSteps = Math.ceil(REACH_DISTANCE / step);

    let prevBx = NaN;
    let prevBy = NaN;
    let prevBz = NaN;
    let hasPrev = false;

    const current = new THREE.Vector3();

    for (let i = 0; i <= maxSteps; i++) {
      const t = i * step;
      current.copy(origin).addScaledVector(direction, t);

      const bx = Math.floor(current.x);
      const by = Math.floor(current.y);
      const bz = Math.floor(current.z);

      // Skip if same block as last step
      if (bx === prevBx && by === prevBy && bz === prevBz) continue;

      if (world.getBlock(bx, by, bz) !== 0) {
        return {
          hit: new THREE.Vector3(bx, by, bz),
          previous: hasPrev
            ? new THREE.Vector3(prevBx, prevBy, prevBz)
            : new THREE.Vector3(bx, by, bz),
        };
      }

      prevBx = bx;
      prevBy = by;
      prevBz = bz;
      hasPrev = true;
    }

    return null;
  }

  private removeBlock(): void {
    const result = this.raycastVoxel(this._world);
    if (!result) return;

    const { hit } = result;
    if (this.onBlockRemove) {
      this.onBlockRemove(hit.x, hit.y, hit.z);
    }
  }

  private placeBlock(): void {
    const result = this.raycastVoxel(this._world);
    if (!result) return;

    const { previous, hit } = result;

    // Don't place if previous == hit (looking from inside a block)
    if (previous.equals(hit)) return;

    const bx = previous.x;
    const by = previous.y;
    const bz = previous.z;

    // Don't place a block where the player is standing
    const px = this.camera.position.x;
    const py = this.camera.position.y;
    const pz = this.camera.position.z;
    const halfWidth = 0.3;
    const feetY = py - PLAYER_HEIGHT;

    // Check if the target block overlaps the player's bounding box
    if (
      bx + 1 > px - halfWidth &&
      bx < px + halfWidth &&
      by + 1 > feetY &&
      by < py &&
      bz + 1 > pz - halfWidth &&
      bz < pz + halfWidth
    ) {
      return;
    }

    if (this.onBlockPlace) {
      this.onBlockPlace(bx, by, bz, this.selectedBlockType);
    }
  }

  // ─── Crosshair ─────────────────────────────────────────────────

  getCrosshairPosition(): { x: number; y: number } {
    return {
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    };
  }

  // ─── Collision Detection ───────────────────────────────────────

  /**
   * Check if a position (player eye position) collides with any solid block.
   * Player occupies a 0.6-wide, PLAYER_HEIGHT-tall bounding box centered on x/z.
   */
  private collidesAt(world: VoxelWorld, x: number, y: number, z: number): boolean {
    const halfWidth = 0.3;
    const feetY = y - PLAYER_HEIGHT;

    const minBx = Math.floor(x - halfWidth);
    const maxBx = Math.floor(x + halfWidth);
    const minBy = Math.floor(feetY);
    const maxBy = Math.floor(y);
    const minBz = Math.floor(z - halfWidth);
    const maxBz = Math.floor(z + halfWidth);

    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let by = minBy; by <= maxBy; by++) {
        for (let bz = minBz; bz <= maxBz; bz++) {
          if (world.getBlock(bx, by, bz) !== 0) {
            return true;
          }
        }
      }
    }

    return false;
  }

  /**
   * Check if there's a solid block just below the player's feet.
   */
  private isOnGround(world: VoxelWorld, x: number, feetY: number, z: number): boolean {
    const halfWidth = 0.3;
    const checkY = feetY - 0.05; // slightly below feet

    const corners: [number, number][] = [
      [x - halfWidth, z - halfWidth],
      [x + halfWidth, z - halfWidth],
      [x - halfWidth, z + halfWidth],
      [x + halfWidth, z + halfWidth],
    ];

    for (const [cx, cz] of corners) {
      if (world.getBlock(Math.floor(cx), Math.floor(checkY), Math.floor(cz)) !== 0) {
        return true;
      }
    }

    return false;
  }

  // ─── Main Update Loop ─────────────────────────────────────────

  update(world: VoxelWorld): void {
    // Store world reference for click-time raycasting
    this._world = world;

    if (!this.isLocked) return;

    const pos = this.camera.position;

    // ── Compute movement direction (horizontal only) ──

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    forward.y = 0;
    forward.normalize();

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    right.y = 0;
    right.normalize();

    const moveDir = new THREE.Vector3(0, 0, 0);

    if (this.keys['KeyW']) moveDir.add(forward);
    if (this.keys['KeyS']) moveDir.sub(forward);
    if (this.keys['KeyD']) moveDir.add(right);
    if (this.keys['KeyA']) moveDir.sub(right);

    if (moveDir.lengthSq() > 0) {
      moveDir.normalize().multiplyScalar(MOVE_SPEED);
    }

    // ── Apply gravity ──

    this.velocity.y -= GRAVITY;

    // ── Jump ──

    const feetY = pos.y - PLAYER_HEIGHT;
    const onGround = this.isOnGround(world, pos.x, feetY, pos.z);

    if (this.keys['Space'] && onGround) {
      this.velocity.y = JUMP_VELOCITY;
    }

    // ── Resolve movement with collision (axis-separated) ──

    // X axis
    const newX = pos.x + moveDir.x;
    if (!this.collidesAt(world, newX, pos.y, pos.z)) {
      pos.x = newX;
    }

    // Z axis
    const newZ = pos.z + moveDir.z;
    if (!this.collidesAt(world, pos.x, pos.y, newZ)) {
      pos.z = newZ;
    }

    // Y axis (gravity + jump)
    const newY = pos.y + this.velocity.y;
    if (!this.collidesAt(world, pos.x, newY, pos.z)) {
      pos.y = newY;
    } else {
      if (this.velocity.y < 0) {
        // Falling: snap feet to top of the block we hit
        const snappedFeetY = Math.floor(feetY - 0.05) + 1;
        pos.y = snappedFeetY + PLAYER_HEIGHT;
      }
      this.velocity.y = 0;
    }

    // ── Safety floor: don't fall into the void ──
    if (pos.y < -10) {
      pos.set(32, 25, 32);
      this.velocity.set(0, 0, 0);
    }
  }

  // ─── Cleanup ───────────────────────────────────────────────────

  dispose(): void {
    document.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('pointerdown', this._onPointerDown);
    document.removeEventListener('keydown', this._onKeyDown);
    document.removeEventListener('keyup', this._onKeyUp);
    document.removeEventListener('pointerlockchange', this._onPointerlockChange);
    document.removeEventListener('pointerlockerror', this._onPointerlockError);
    this.domElement.removeEventListener('contextmenu', this._onContextMenu);

    if (this.isLocked) {
      this.unlock();
    }

    this._world = null;
    this.onBlockRemove = null;
    this.onBlockPlace = null;
  }
}
