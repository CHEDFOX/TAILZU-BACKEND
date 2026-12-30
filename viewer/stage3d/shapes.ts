/**
 * SHAPES three does not have ready, and copies: many of one thing for the price of one.
 *
 * Real things have no edge without a radius, and a radius is what catches the light, so the box and the cylinder here are rounded.
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, InstancedMesh, LatheGeometry, Object3D, Shape, SplineCurve, TubeGeometry, Vector2, Vector3,
} from "three";
import type { ColorRepresentation, Material } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];

const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): Vector2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / n;
    return new Vector2(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
  });

export const shapes = {
  /** `round`: the radius of its edges. */
  box(width = 1, height = 1, depth = 1, round = Math.min(width, height, depth) * 0.06): BufferGeometry {
    const r = Math.min(Math.max(0, round), Math.min(width, height, depth) / 2);
    return r > 0 ? new RoundedBoxGeometry(width, height, depth, 3, r) : new BoxGeometry(width, height, depth);
  },

  cylinder(top = 0.5, bottom = top, height = 1, round = Math.min(top, bottom, height) * 0.06, around = 96): BufferGeometry {
    const h = height / 2;
    const r = Math.min(Math.max(0, round), Math.max(top, bottom), h);
    if (r === 0 || top < r || bottom < r) return new CylinderGeometry(top, bottom, height, around);
    const line = [new Vector2(0, -h), ...arc(bottom - r, -h + r, r, -Math.PI / 2, 0, 6), ...arc(top - r, h - r, r, 0, Math.PI / 2, 6), new Vector2(0, h)];
    // The flat ends stay flat: a second point just inside the edge keeps the light of the edge out of them.
    line.splice(1, 0, new Vector2(Math.max(1e-4, bottom - r * 1.05), -h));
    line.splice(line.length - 1, 0, new Vector2(Math.max(1e-4, top - r * 1.05), h));
    return new LatheGeometry(line, around);
  },

  /** An outline turned round the upright axis: points are [distance from the axis, height], from the bottom up. `smooth` rounds the outline through them. */
  lathe(points: readonly P2[], smooth = true, around = 128): BufferGeometry {
    const line = points.map(([r, y]) => new Vector2(Math.max(0, r), y));
    if (!smooth || line.length < 3) return toCreasedNormals(new LatheGeometry(line, around), 0.6);
    return new LatheGeometry(new SplineCurve(line).getPoints(Math.min(400, line.length * 14)).map((v) => v.setX(Math.max(0, v.x))), around);
  },

  /** A flat outline ([x, y] points, or a THREE.Shape with holes) made thick, centred front to back. */
  extrude(outline: readonly P2[] | Shape, depth = 0.2, round = 0.02): BufferGeometry {
    const shape = outline instanceof Shape ? outline : new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    const r = Math.min(Math.max(0, round), depth / 2);
    const g = new ExtrudeGeometry(shape, { depth: Math.max(1e-4, depth - 2 * r), bevelEnabled: r > 0, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 4, curveSegments: 32 });
    g.translate(0, 0, r - depth / 2);
    return toCreasedNormals(g, 0.6);
  },

  /** A round rod through the points. */
  tube(points: readonly P3[], radius = 0.05, closed = false): BufferGeometry {
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), closed);
    return new TubeGeometry(curve, Math.min(1200, points.length * 24), radius, 20, closed);
  },

  /** Land: `height(x, z)` over a square of `size`, `detail` steps a side. `color(x, y, z)` paints it, with a material that has vertexColors. */
  terrain(size = 10, detail = 200, height: (x: number, z: number) => number = () => 0, color?: (x: number, y: number, z: number) => ColorRepresentation): BufferGeometry {
    const n = Math.max(1, Math.min(600, Math.round(detail)));
    const row = n + 1;
    const step = size / n;
    const position = new Float32Array(row * row * 3), normal = new Float32Array(row * row * 3), uv = new Float32Array(row * row * 2);
    const paint = color ? new Float32Array(row * row * 3) : null;
    const c = new Color(), v = new Vector3();
    // One step more on every side, so the edge knows its slope too.
    const wide = row + 2;
    const h = new Float32Array(wide * wide);
    for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) h[j * wide + i] = height((i - 1) * step - size / 2, (j - 1) * step - size / 2) || 0;
    for (let j = 0; j < row; j++) {
      for (let i = 0; i < row; i++) {
        const k = j * row + i, m = (j + 1) * wide + i + 1;
        const x = i * step - size / 2, z = j * step - size / 2, y = h[m]!;
        position.set([x, y, z], k * 3);
        v.set(h[m - 1]! - h[m + 1]!, 2 * step, h[m - wide]! - h[m + wide]!).normalize().toArray(normal, k * 3);
        uv.set([i / n, 1 - j / n], k * 2);
        if (paint) c.set(color!(x, y, z)).toArray(paint, k * 3);
      }
    }
    const index = new Uint32Array(n * n * 6);
    let o = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * row + i, b = a + row;
        index.set([a, b, a + 1, b, b + 1, a + 1], o);
        o += 6;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("normal", new BufferAttribute(normal, 3));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    if (paint) g.setAttribute("color", new BufferAttribute(paint, 3));
    g.setIndex(new BufferAttribute(index, 1));
    return g;
  },
};

/** One copy while it is being placed: an object to move, turn and scale, and its colour (multiplied with the material's). */
export class Copy extends Object3D {
  readonly color = new Color(1, 1, 1);
}

export type PlaceCopy = (copy: Copy, index: number) => void;

export class Copies extends InstancedMesh {
  private readonly one = new Copy();

  /** Place them again: every copy, each time it is called, starting from nothing. */
  update(place: PlaceCopy): this {
    const c = this.one;
    for (let i = 0; i < this.count; i++) {
      c.position.set(0, 0, 0);
      c.rotation.set(0, 0, 0);
      c.scale.set(1, 1, 1);
      c.color.setRGB(1, 1, 1);
      place(c, i);
      c.updateMatrix();
      this.setMatrixAt(i, c.matrix);
      // A material that is one colour for all of them stays without the extra list until a copy asks for a colour.
      if (this.instanceColor || c.color.r !== 1 || c.color.g !== 1 || c.color.b !== 1) {
        if (!this.instanceColor) for (let j = 0; j < i; j++) this.setColorAt(j, WHITE);
        this.setColorAt(i, c.color);
      }
    }
    this.instanceMatrix.needsUpdate = true;
    if (this.instanceColor) this.instanceColor.needsUpdate = true;
    this.boundingBox = null;
    this.boundingSphere = null;
    return this;
  }
}
const WHITE = new Color(1, 1, 1);

/** Many of one thing, drawn in one go: thousands cost about what one does. */
export function copies(geometry: BufferGeometry, material: Material, count: number, place?: PlaceCopy): Copies {
  // What costs is the triangles. A box among hundreds is small, and one bent step at its edge is as round there as four.
  const box = (geometry as RoundedBoxGeometry).parameters as unknown as { width: number; height: number; depth: number; segments: number; radius: number } | undefined;
  if (count > 300 && geometry instanceof RoundedBoxGeometry && box && box.segments > 1) {
    geometry.dispose();
    geometry = new RoundedBoxGeometry(box.width, box.height, box.depth, 1, box.radius);
  }
  const mesh = new Copies(geometry, material, Math.max(0, Math.floor(count)));
  return mesh.update(place ?? (() => undefined));
}
