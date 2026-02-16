import * as THREE from 'three';
import { textureTileForFace, textureUvBounds } from './blockTextures';

// Block type enum
export const BlockType = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WOOD: 5,
  LEAVES: 6,
  WATER: 7,
  GRAVEL: 8,
} as const;

export type BlockTypeValue = (typeof BlockType)[keyof typeof BlockType];

// Face direction descriptor
interface FaceDir {
  dir: [number, number, number];
  axis: number;   // normal axis (0=x, 1=y, 2=z)
  sign: number;   // +1 or -1
  u: number;      // first tangent axis index
  v: number;      // second tangent axis index
  flipWinding: boolean;
}

const FACE_DIRS: FaceDir[] = [
  { dir: [ 1,  0,  0], axis: 0, sign:  1, u: 2, v: 1, flipWinding: true  }, // +X
  { dir: [-1,  0,  0], axis: 0, sign: -1, u: 2, v: 1, flipWinding: false }, // -X
  { dir: [ 0,  1,  0], axis: 1, sign:  1, u: 0, v: 2, flipWinding: true  }, // +Y
  { dir: [ 0, -1,  0], axis: 1, sign: -1, u: 0, v: 2, flipWinding: false }, // -Y
  { dir: [ 0,  0,  1], axis: 2, sign:  1, u: 0, v: 1, flipWinding: false }, // +Z
  { dir: [ 0,  0, -1], axis: 2, sign: -1, u: 0, v: 1, flipWinding: true  }, // -Z
];

// ---- Simple 2D gradient noise (permutation-based) ----

function buildPermutation(seed: number): Uint8Array {
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed;
  const rng = (): number => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff;
  };
  for (let i = 255; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  return p;
}

const GRAD2: readonly (readonly [number, number])[] = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
];

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function dot2(g: readonly [number, number], x: number, y: number): number {
  return g[0] * x + g[1] * y;
}

class PerlinNoise2D {
  private perm: Uint8Array;

  constructor(seed: number = 42) {
    this.perm = buildPermutation(seed);
  }

  /** Returns value roughly in [-1, 1] */
  noise(x: number, y: number): number {
    const p = this.perm;
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = fade(xf);
    const v = fade(yf);

    const aa = p[p[X] + Y] & 7;
    const ab = p[p[X] + Y + 1] & 7;
    const ba = p[p[X + 1] + Y] & 7;
    const bb = p[p[X + 1] + Y + 1] & 7;

    const x1 = lerp(dot2(GRAD2[aa], xf, yf), dot2(GRAD2[ba], xf - 1, yf), u);
    const x2 = lerp(dot2(GRAD2[ab], xf, yf - 1), dot2(GRAD2[bb], xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  }

  /** Fractal Brownian Motion — layered noise for natural terrain */
  fbm(
    x: number,
    y: number,
    octaves: number = 4,
    lacunarity: number = 2,
    gain: number = 0.5,
  ): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let max = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.noise(x * freq, y * freq) * amp;
      max += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / max;
  }
}

// ---- VoxelWorld ----

export default class VoxelWorld {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  private blocks: Uint8Array;
  private dirty: boolean = true;
  private cachedGeometry: THREE.BufferGeometry | null = null;
  private noise: PerlinNoise2D;

  constructor(
    sizeX: number = 64,
    sizeY: number = 32,
    sizeZ: number = 64,
    seed: number = 42,
  ) {
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.sizeZ = sizeZ;
    this.blocks = new Uint8Array(sizeX * sizeY * sizeZ);
    this.noise = new PerlinNoise2D(seed);
    this.generateTerrain(seed);
  }

  // ---- Flat-array indexing ----

  private index(x: number, y: number, z: number): number {
    return (y * this.sizeZ + z) * this.sizeX + x;
  }

  private inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.sizeX &&
           y >= 0 && y < this.sizeY &&
           z >= 0 && z < this.sizeZ;
  }

  // ---- Public block accessors ----

  getBlock(x: number, y: number, z: number): BlockTypeValue {
    if (!this.inBounds(x, y, z)) return BlockType.AIR;
    return this.blocks[this.index(x, y, z)] as BlockTypeValue;
  }

  setBlock(x: number, y: number, z: number, type: BlockTypeValue): void {
    if (!this.inBounds(x, y, z)) return;
    this.blocks[this.index(x, y, z)] = type;
    this.dirty = true;
  }

  removeBlock(x: number, y: number, z: number): BlockTypeValue {
    const prev = this.getBlock(x, y, z);
    if (prev !== BlockType.AIR) {
      this.setBlock(x, y, z, BlockType.AIR);
    }
    return prev;
  }

  addBlock(x: number, y: number, z: number, type: BlockTypeValue): boolean {
    if (!this.inBounds(x, y, z)) return false;
    if (this.getBlock(x, y, z) !== BlockType.AIR) return false;
    this.setBlock(x, y, z, type);
    return true;
  }

  // ---- Terrain generation ----

  private generateTerrain(seed: number): void {
    const noise = this.noise;
    const noise2 = new PerlinNoise2D(seed + 1337);
    const WATER_LEVEL = 10;

    // Seeded PRNG for tree placement
    let treeSeed = seed ^ 0xbeef;
    const treeRng = (): number => {
      treeSeed = (treeSeed * 1664525 + 1013904223) & 0xffffffff;
      return (treeSeed >>> 0) / 0xffffffff;
    };

    const treePositions: [number, number, number][] = [];

    // First pass: base terrain columns
    for (let x = 0; x < this.sizeX; x++) {
      for (let z = 0; z < this.sizeZ; z++) {
        const nx = x / this.sizeX;
        const nz = z / this.sizeZ;

        // Multi-octave noise for terrain height in range [8, 20]
        const baseNoise = noise.fbm(nx * 4, nz * 4, 4, 2.0, 0.5);
        const detailNoise = noise2.fbm(nx * 8, nz * 8, 2, 2.0, 0.4);
        const heightF = 14 + baseNoise * 5 + detailNoise * 2;
        const height = Math.max(1, Math.min(this.sizeY - 1, Math.round(heightF)));

        for (let y = 0; y < this.sizeY; y++) {
          let block: BlockTypeValue = BlockType.AIR;

          if (y === 0) {
            block = BlockType.STONE; // bedrock
          } else if (y < height - 3) {
            block = BlockType.STONE;
          } else if (y < height) {
            block = BlockType.DIRT;
          } else if (y === height) {
            block = height <= WATER_LEVEL ? BlockType.SAND : BlockType.GRASS;
          } else if (y <= WATER_LEVEL && y > height) {
            block = BlockType.WATER;
          }

          this.blocks[this.index(x, y, z)] = block;
        }

        // Tree placement candidates
        if (height > WATER_LEVEL && height < this.sizeY - 8) {
          if (treeRng() < 0.012) {
            if (x > 2 && x < this.sizeX - 3 && z > 2 && z < this.sizeZ - 3) {
              treePositions.push([x, height + 1, z]);
            }
          }
        }
      }
    }

    // Second pass: replace some stone with gravel at lower elevations
    const noise3 = new PerlinNoise2D(seed + 2468);
    for (let x = 0; x < this.sizeX; x++) {
      for (let z = 0; z < this.sizeZ; z++) {
        const nx = x / this.sizeX;
        const nz = z / this.sizeZ;
        const gravelNoise = noise3.fbm(nx * 6, nz * 6, 3, 2.0, 0.5);
        
        for (let y = 1; y < 14; y++) {
          const block = this.blocks[this.index(x, y, z)];
          if (block === BlockType.STONE) {
            // Replace roughly 15-20% of stone at these depths with gravel
            if (gravelNoise > 0.6) {
              this.blocks[this.index(x, y, z)] = BlockType.GRAVEL;
            }
          }
        }
      }
    }

    // Third pass: place trees
    for (const [tx, ty, tz] of treePositions) {
      this.placeTree(tx, ty, tz);
    }

    this.dirty = true;
  }

  private placeTree(x: number, baseY: number, z: number): void {
    const trunkHeight = 4 + ((x * 7 + z * 13) & 1); // 4 or 5

    // Trunk
    for (let dy = 0; dy < trunkHeight; dy++) {
      const y = baseY + dy;
      if (this.inBounds(x, y, z)) {
        this.blocks[this.index(x, y, z)] = BlockType.WOOD;
      }
    }

    // Leaves: spherical canopy at top of trunk
    const leafCenterY = baseY + trunkHeight;
    const leafRadius = 2;
    for (let dx = -leafRadius; dx <= leafRadius; dx++) {
      for (let dy = -1; dy <= leafRadius; dy++) {
        for (let dz = -leafRadius; dz <= leafRadius; dz++) {
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq <= leafRadius * leafRadius + 1) {
            const lx = x + dx;
            const ly = leafCenterY + dy;
            const lz = z + dz;
            if (this.inBounds(lx, ly, lz)) {
              if (this.blocks[this.index(lx, ly, lz)] === BlockType.AIR) {
                this.blocks[this.index(lx, ly, lz)] = BlockType.LEAVES;
              }
            }
          }
        }
      }
    }
  }

  // ---- Face-culling meshing with texture UVs ----

  /**
   * Generates a mesh by emitting only exposed faces (air/water boundaries)
   * and assigns UVs into a block texture atlas.
   */
  generateMesh(): THREE.BufferGeometry {
    if (!this.dirty && this.cachedGeometry) {
      return this.cachedGeometry;
    }

    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertexCount = 0;

    for (let x = 0; x < this.sizeX; x++) {
      for (let y = 0; y < this.sizeY; y++) {
        for (let z = 0; z < this.sizeZ; z++) {
          const blockType = this.getBlock(x, y, z);
          if (blockType === BlockType.AIR) continue;

          for (const face of FACE_DIRS) {
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];
            const neighborType = this.getBlock(nx, ny, nz);

            const shouldRenderFace =
              blockType === BlockType.WATER
                ? neighborType === BlockType.AIR
                : neighborType === BlockType.AIR || neighborType === BlockType.WATER;

            if (!shouldRenderFace) continue;

            const base: [number, number, number] = [x, y, z];
            base[face.axis] += face.sign > 0 ? 1 : 0;

            const du: [number, number, number] = [0, 0, 0];
            du[face.u] = 1;
            const dv: [number, number, number] = [0, 0, 0];
            dv[face.v] = 1;

            const normal: [number, number, number] = [0, 0, 0];
            normal[face.axis] = face.sign;

            const v0: [number, number, number] = [base[0], base[1], base[2]];
            const v1: [number, number, number] = [base[0] + du[0], base[1] + du[1], base[2] + du[2]];
            const v2: [number, number, number] = [base[0] + du[0] + dv[0], base[1] + du[1] + dv[1], base[2] + du[2] + dv[2]];
            const v3: [number, number, number] = [base[0] + dv[0], base[1] + dv[1], base[2] + dv[2]];

            positions.push(
              v0[0], v0[1], v0[2],
              v1[0], v1[1], v1[2],
              v2[0], v2[1], v2[2],
              v3[0], v3[1], v3[2],
            );

            for (let i = 0; i < 4; i++) {
              normals.push(normal[0], normal[1], normal[2]);
            }

            const lighting =
              face.axis === 1
                ? (face.sign > 0 ? 1.0 : 0.62)
                : face.axis === 0
                  ? 0.84
                  : 0.9;
            const brightness = blockType === BlockType.WATER ? lighting * 0.92 : lighting;

            for (let i = 0; i < 4; i++) {
              colors.push(brightness, brightness, brightness);
            }

            const textureTile = textureTileForFace(blockType, face.axis, face.sign);
            const [u0, v0Uv, u1, v1Uv] = textureUvBounds(textureTile);
            uvs.push(
              u0, v1Uv,
              u1, v1Uv,
              u1, v0Uv,
              u0, v0Uv,
            );

            if (!face.flipWinding) {
              indices.push(
                vertexCount, vertexCount + 1, vertexCount + 2,
                vertexCount, vertexCount + 2, vertexCount + 3,
              );
            } else {
              indices.push(
                vertexCount, vertexCount + 2, vertexCount + 1,
                vertexCount, vertexCount + 3, vertexCount + 2,
              );
            }

            vertexCount += 4;
          }
        }
      }
    }

    // Build Three.js BufferGeometry
    const geometry = new THREE.BufferGeometry();

    const posArray = new Float32Array(positions);
    const normArray = new Float32Array(normals);
    const colorArray = new Float32Array(colors);
    const indexArray = vertexCount > 65535
      ? new Uint32Array(indices)
      : new Uint16Array(indices);

    geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));
    geometry.computeBoundingSphere();

    // Dispose previous cached geometry
    if (this.cachedGeometry) {
      this.cachedGeometry.dispose();
    }

    this.cachedGeometry = geometry;
    this.dirty = false;

    return geometry;
  }

  /** Force mesh regeneration on next generateMesh() call. */
  markDirty(): void {
    this.dirty = true;
  }

  /**
   * DDA voxel raycast (Amanatides & Woo).
   * Returns the hit block position, face normal, and block type,
   * or null if no solid block is hit within maxDistance.
   */
  raycast(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number = 64,
  ): {
    position: [number, number, number];
    normal: [number, number, number];
    blockType: BlockTypeValue;
  } | null {
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;

    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

    let tMaxX = dx !== 0
      ? (dx > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX
      : Infinity;
    let tMaxY = dy !== 0
      ? (dy > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY
      : Infinity;
    let tMaxZ = dz !== 0
      ? (dz > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ
      : Infinity;

    let nx = 0, ny = 0, nz = 0;
    let t = 0;

    while (t < maxDistance) {
      const block = this.getBlock(x, y, z);
      if (block !== BlockType.AIR && block !== BlockType.WATER) {
        return {
          position: [x, y, z],
          normal: [nx, ny, nz],
          blockType: block,
        };
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          t = tMaxX;
          x += stepX;
          tMaxX += tDeltaX;
          nx = -stepX; ny = 0; nz = 0;
        } else {
          t = tMaxZ;
          z += stepZ;
          tMaxZ += tDeltaZ;
          nx = 0; ny = 0; nz = -stepZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          t = tMaxY;
          y += stepY;
          tMaxY += tDeltaY;
          nx = 0; ny = -stepY; nz = 0;
        } else {
          t = tMaxZ;
          z += stepZ;
          tMaxZ += tDeltaZ;
          nx = 0; ny = 0; nz = -stepZ;
        }
      }
    }

    return null;
  }

  /** Get world dimensions. */
  getDimensions(): { x: number; y: number; z: number } {
    return { x: this.sizeX, y: this.sizeY, z: this.sizeZ };
  }

  /** Dispose GPU resources. */
  dispose(): void {
    if (this.cachedGeometry) {
      this.cachedGeometry.dispose();
      this.cachedGeometry = null;
    }
  }
}
