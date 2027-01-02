/** A small real 3D model (binary glTF): a box with a picture on its sides, and a light and a camera like those a render leaves inside. */
const RED = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export function boxGlb(o: { picture?: string } = {}): string {
  const F: Array<[number[], number[], number[]]> = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  F.forEach(([n, u, v], f) => {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      // Made far from the middle and 20 units tall, as a scene's object may be: the page brings it to one size.
      for (let i = 0; i < 3; i++) pos.push(40 + 10 * (n[i]! + a * u[i]! + b * v[i]!));
      nor.push(...n); uv.push((a + 1) / 2, (b + 1) / 2);
    }
    idx.push(...[0, 1, 2, 0, 2, 3].map((k) => f * 4 + k));
  });
  const png = Buffer.from(o.picture ?? RED, "base64");
  const parts = [Buffer.from(new Float32Array(pos).buffer), Buffer.from(new Float32Array(nor).buffer), Buffer.from(new Float32Array(uv).buffer), Buffer.from(new Uint16Array(idx).buffer), png];
  const views: object[] = [], body: Buffer[] = [];
  let at = 0;
  for (const p of parts) { views.push({ buffer: 0, byteOffset: at, byteLength: p.length }); const pad = (4 - (p.length % 4)) % 4; body.push(p, Buffer.alloc(pad)); at += p.length + pad; }
  const json = {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0, 1, 2] }], extensionsUsed: ["KHR_lights_punctual"],
    extensions: { KHR_lights_punctual: { lights: [{ type: "point", intensity: 90000, color: [1, 1, 1] }] } },
    nodes: [{ mesh: 0 }, { extensions: { KHR_lights_punctual: { light: 0 } }, translation: [60, 70, 60] }, { camera: 0 }],
    cameras: [{ type: "perspective", perspective: { yfov: 0.6, znear: 0.1 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.6 } }],
    textures: [{ source: 0 }], images: [{ bufferView: 4, mimeType: "image/png" }], buffers: [{ byteLength: at }], bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [20, 20, 20], max: [60, 60, 60] }, { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 24, type: "VEC2" }, { bufferView: 3, componentType: 5123, count: 36, type: "SCALAR" },
    ],
  };
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(body), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, mid, bin]).toString("base64");
}
