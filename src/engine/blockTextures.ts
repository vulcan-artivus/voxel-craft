import * as THREE from 'three';

export const TILE_SIZE = 16;
export const ATLAS_COLUMNS = 4;
export const ATLAS_ROWS = 3;

export const TextureTile = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WOOD_SIDE: 5,
  WOOD_TOP: 6,
  LEAVES: 7,
  GRAVEL: 8,
  WATER: 9,
} as const;

type RGB = [number, number, number];

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function hash2d(x: number, y: number, seed: number): number {
  let h = Math.imul(x + Math.imul(seed, 131), 374_761_393);
  h = (h + Math.imul(y + Math.imul(seed, 197), 668_265_263)) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_295;
}

function rgbToCss([r, g, b]: RGB, alpha: number = 1): string {
  return `rgba(${clampChannel(r)}, ${clampChannel(g)}, ${clampChannel(b)}, ${Math.max(0, Math.min(1, alpha))})`;
}

function tileOrigin(index: number): { x: number; y: number } {
  const tx = index % ATLAS_COLUMNS;
  const ty = Math.floor(index / ATLAS_COLUMNS);
  return { x: tx * TILE_SIZE, y: ty * TILE_SIZE };
}

function drawNoisyTileWithAccent(
  ctx: CanvasRenderingContext2D,
  tileIndex: number,
  base: RGB,
  variation: number,
  seed: number,
  accent: RGB,
  accentThreshold: number,
): void {
  const origin = tileOrigin(tileIndex);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const accentNoise = hash2d(x, y, seed + 701);
      if (accentNoise > accentThreshold) {
        const accentShade = (hash2d(x, y, seed + 911) - 0.5) * (variation * 0.65);
        const accentColor: RGB = [accent[0] + accentShade, accent[1] + accentShade, accent[2] + accentShade];
        ctx.fillStyle = rgbToCss(accentColor);
        ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
        continue;
      }

      const n = hash2d(x, y, seed) - 0.5;
      const checker = ((x + y) & 1) === 0 ? 1 : -1;
      const shade = n * variation + checker * variation * 0.07;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }
}

function drawGrassSideTile(ctx: CanvasRenderingContext2D): void {
  const origin = tileOrigin(TextureTile.GRASS_SIDE);
  const topGrass: RGB = [109, 170, 62];
  const dirt: RGB = [128, 93, 59];

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const n = hash2d(x, y, 19) - 0.5;
      const isTop = y < 4;
      const isBlendRow = y === 4;
      const base: RGB = isTop
        ? topGrass
        : isBlendRow
          ? [110, 126, 61]
          : dirt;
      const variation = isTop ? 34 : 24;
      const shade = n * variation;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }

  // Sparse green blades extending into the dirt section.
  for (let x = 0; x < TILE_SIZE; x++) {
    const blade = Math.floor(hash2d(x, 0, 91) * 3);
    for (let y = 4; y < 4 + blade && y < TILE_SIZE; y++) {
      const shade = (hash2d(x, y, 33) - 0.5) * 26;
      const grass: RGB = [104 + shade, 160 + shade, 68 + shade];
      ctx.fillStyle = rgbToCss(grass);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }
}

function drawWoodSideTile(ctx: CanvasRenderingContext2D): void {
  const origin = tileOrigin(TextureTile.WOOD_SIDE);
  const base: RGB = [109, 85, 52];

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const stripe = Math.sin((x / TILE_SIZE) * Math.PI * 3.4 + 0.35) * 11;
      const plankBreak = x % 5 === 0 ? -8 : 0;
      const n = (hash2d(x, y, 57) - 0.5) * 14;
      const knot = hash2d(x, y, 77) > 0.972 ? -18 : 0;
      const grain = stripe + plankBreak + knot;
      const shade = grain + n;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }
}

function drawWoodTopTile(ctx: CanvasRenderingContext2D): void {
  const origin = tileOrigin(TextureTile.WOOD_TOP);
  const center = TILE_SIZE / 2 - 0.5;
  const base: RGB = [131, 99, 60];

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const ring = Math.sin(dist * 1.85) * 15;
      const n = (hash2d(x, y, 73) - 0.5) * 12;
      const shade = ring + n;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }
}

function drawLeavesTile(ctx: CanvasRenderingContext2D): void {
  const origin = tileOrigin(TextureTile.LEAVES);
  const base: RGB = [54, 143, 60];

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      // Cutout transparency for foliage.
      if (hash2d(x, y, 101) > 0.9) {
        ctx.clearRect(origin.x + x, origin.y + y, 1, 1);
        continue;
      }

      const shade = (hash2d(x, y, 103) - 0.5) * 54;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
    }
  }
}

function drawWaterTile(ctx: CanvasRenderingContext2D): void {
  const origin = tileOrigin(TextureTile.WATER);
  const base: RGB = [53, 112, 186];

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const wave = Math.sin((x / TILE_SIZE) * Math.PI * 2 + y * 0.35) * 7;
      const n = (hash2d(x, y, 121) - 0.5) * 12;
      const shade = wave + n;
      const color: RGB = [base[0] + shade, base[1] + shade, base[2] + shade];
      ctx.fillStyle = rgbToCss(color);
      ctx.fillRect(origin.x + x, origin.y + y, 1, 1);

      // Occasional light ripples.
      if (hash2d(x, y, 131) > 0.95) {
        const ripple: RGB = [146, 197, 246];
        ctx.fillStyle = rgbToCss(ripple, 0.65);
        ctx.fillRect(origin.x + x, origin.y + y, 1, 1);
      }
    }
  }
}

export function createBlockAtlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLUMNS * TILE_SIZE;
  canvas.height = ATLAS_ROWS * TILE_SIZE;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create block texture atlas context');
  }

  // Base tiles
  drawNoisyTileWithAccent(ctx, TextureTile.GRASS_TOP, [103, 166, 63], 28, 11, [88, 145, 57], 0.86);
  drawNoisyTileWithAccent(ctx, TextureTile.DIRT, [126, 92, 60], 24, 13, [97, 68, 46], 0.88);
  drawNoisyTileWithAccent(ctx, TextureTile.STONE, [122, 125, 131], 30, 17, [94, 98, 103], 0.87);
  drawNoisyTileWithAccent(ctx, TextureTile.SAND, [214, 203, 152], 16, 23, [198, 187, 137], 0.89);
  drawNoisyTileWithAccent(ctx, TextureTile.GRAVEL, [140, 137, 132], 22, 29, [118, 115, 110], 0.88);

  drawGrassSideTile(ctx);
  drawWoodSideTile(ctx);
  drawWoodTopTile(ctx);
  drawLeavesTile(ctx);
  drawWaterTile(ctx);

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 1;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  return texture;
}

export function textureTileForFace(blockType: number, axis: number, sign: number): number {
  switch (blockType) {
    // GRASS
    case 1:
      if (axis === 1 && sign > 0) return TextureTile.GRASS_TOP;
      if (axis === 1 && sign < 0) return TextureTile.DIRT;
      return TextureTile.GRASS_SIDE;
    // DIRT
    case 2:
      return TextureTile.DIRT;
    // STONE
    case 3:
      return TextureTile.STONE;
    // SAND
    case 4:
      return TextureTile.SAND;
    // WOOD
    case 5:
      return axis === 1 ? TextureTile.WOOD_TOP : TextureTile.WOOD_SIDE;
    // LEAVES
    case 6:
      return TextureTile.LEAVES;
    // WATER
    case 7:
      return TextureTile.WATER;
    // GRAVEL
    case 8:
      return TextureTile.GRAVEL;
    default:
      return TextureTile.STONE;
  }
}

export function textureUvBounds(tileIndex: number): [number, number, number, number] {
  const column = tileIndex % ATLAS_COLUMNS;
  const row = Math.floor(tileIndex / ATLAS_COLUMNS);
  const atlasWidth = ATLAS_COLUMNS * TILE_SIZE;
  const atlasHeight = ATLAS_ROWS * TILE_SIZE;
  const insetU = 0.35 / atlasWidth;
  const insetV = 0.35 / atlasHeight;

  const u0 = column / ATLAS_COLUMNS + insetU;
  const u1 = (column + 1) / ATLAS_COLUMNS - insetU;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + insetV;
  const v1 = 1 - row / ATLAS_ROWS - insetV;

  return [u0, v0, u1, v1];
}
