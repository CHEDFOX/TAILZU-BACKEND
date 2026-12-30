/**
 * NOISE: the raw material of every surface here (grain, veins, pores, dents) and of a landscape.
 *
 * The surfaces are worked out in the volume of the object, not painted on its outside, so there is nothing to unwrap and no seam: a vein in marble
 * comes out on the other side. Doing that with arithmetic for every pixel is slow, so one small block of noise is worked out once, on the device, and
 * the graphics chip reads it: a value AND its slope in every cell, because the slope is what tilts the light on a dent. The block repeats without an edge.
 *
 * Plain numbers, no three: the unit tests check that it repeats and that the slope is right.
 */

const PERM = new Uint8Array(512);
{
  // A fixed shuffle: the same page looks the same every time and everywhere.
  const p = Uint8Array.from({ length: 256 }, (_, i) => i);
  let s = 0x2545f491;
  for (let i = 255; i > 0; i--) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const j = (s >>> 0) % (i + 1);
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]!;
}

const G = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1];

const cell = (v: number, period: number): number => {
  const m = v % period;
  return m < 0 ? m + period : m;
};

/** Perlin noise that repeats every `period` units, about -1..1, with its slope: [value, d/dx, d/dy, d/dz]. */
export function noise3(x: number, y: number, z: number, period = 256, out: number[] = [0, 0, 0, 0]): number[] {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const du = 30 * fx * fx * (fx * (fx - 2) + 1), dv = 30 * fy * fy * (fy * (fy - 2) + 1), dw = 30 * fz * fz * (fz * (fz - 2) + 1);
  const x0 = cell(xi, period), y0 = cell(yi, period), z0 = cell(zi, period);
  const x1 = cell(xi + 1, period), y1 = cell(yi + 1, period), z1 = cell(zi + 1, period);
  let value = 0, gx = 0, gy = 0, gz = 0;
  for (let c = 0; c < 8; c++) {
    const cx = c & 1, cy = (c >> 1) & 1, cz = c >> 2;
    const h = (PERM[PERM[PERM[(cx ? x1 : x0) & 255]! + ((cy ? y1 : y0) & 255)]! + ((cz ? z1 : z0) & 255)]! % 12) * 3;
    const ax = G[h]!, ay = G[h + 1]!, az = G[h + 2]!;
    const d = ax * (fx - cx) + ay * (fy - cy) + az * (fz - cz);
    const wx = cx ? u : 1 - u, wy = cy ? v : 1 - v, wz = cz ? w : 1 - w;
    const wt = wx * wy * wz;
    value += d * wt;
    gx += ax * wt + d * (cx ? du : -du) * wy * wz;
    gy += ay * wt + d * (cy ? dv : -dv) * wx * wz;
    gz += az * wt + d * (cz ? dw : -dw) * wx * wy;
  }
  out[0] = value;
  out[1] = gx;
  out[2] = gy;
  out[3] = gz;
  return out;
}

/** For a page's own shapes: smooth noise about -1..1. */
export const noise = (x: number, y = 0, z = 0): number => noise3(x, y, z)[0]!;

export const BLOCK = 64;
export const BLOCK_CELLS = 8;
/** What a slope is divided by to fit a byte; the shader multiplies it back. */
export const SLOPE = 2.5;

const byte = (v: number): number => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));

/** The block of noise the chip reads: BLOCK³ cells of (slope x, slope y, slope z, value), BLOCK_CELLS bumps across. */
export function noiseBlock(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(BLOCK ** 3 * 4);
  const n = [0, 0, 0, 0];
  const k = BLOCK_CELLS / BLOCK;
  let o = 0;
  for (let z = 0; z < BLOCK; z++) {
    for (let y = 0; y < BLOCK; y++) {
      for (let x = 0; x < BLOCK; x++) {
        noise3(x * k, y * k, z * k, BLOCK_CELLS, n);
        data[o++] = byte(n[1]! / SLOPE);
        data[o++] = byte(n[2]! / SLOPE);
        data[o++] = byte(n[3]! / SLOPE);
        data[o++] = byte(n[0]!);
      }
    }
  }
  return data;
}

/**
 * The block for things made of pieces (leather, granite, chips in terrazzo, hammer marks): for every cell the distance to the nearest of the
 * scattered points, how far it is from the border between two pieces, and two random numbers that belong to the piece.
 */
export function piecesBlock(): Uint8Array<ArrayBuffer> {
  const n = BLOCK_CELLS;
  const points = new Float32Array(n ** 3 * 5);
  let s = 0x9e3779b9;
  const random = (): number => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) | 0;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < points.length; i++) points[i] = random();
  const data = new Uint8Array(BLOCK ** 3 * 4);
  const k = n / BLOCK;
  let o = 0;
  for (let z = 0; z < BLOCK; z++) {
    for (let y = 0; y < BLOCK; y++) {
      for (let x = 0; x < BLOCK; x++) {
        const px = x * k, py = y * k, pz = z * k;
        const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
        let a = 9, b = 9, id = 0;
        for (let dz = -1; dz < 2; dz++) {
          for (let dy = -1; dy < 2; dy++) {
            for (let dx = -1; dx < 2; dx++) {
              const i = (cell(cx + dx, n) + n * (cell(cy + dy, n) + n * cell(cz + dz, n))) * 5;
              const d = (cx + dx + points[i]! - px) ** 2 + (cy + dy + points[i + 1]! - py) ** 2 + (cz + dz + points[i + 2]! - pz) ** 2;
              if (d < a) {
                b = a;
                a = d;
                id = i;
              } else if (d < b) b = d;
            }
          }
        }
        a = Math.sqrt(a);
        b = Math.sqrt(b);
        data[o++] = Math.min(255, Math.round(a * 200));
        data[o++] = Math.min(255, Math.round((b - a) * 255));
        data[o++] = Math.round(points[id + 3]! * 255);
        data[o++] = Math.round(points[id + 4]! * 255);
      }
    }
  }
  return data;
}
