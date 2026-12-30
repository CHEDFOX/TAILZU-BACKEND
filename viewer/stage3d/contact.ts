/**
 * THE SHADOW UNDER THINGS: what makes an object stand on the floor instead of floating in front of it.
 *
 * The light that comes from everywhere is what a shadow map cannot shade, and right under a cup it does not arrive. So the things are looked at from
 * below the floor, the nearer to the floor the darker, and that small picture is blurred and laid on the floor.
 */
import {
  CustomBlending, DoubleSide, HalfFloatType, LinearFilter, Mesh, MeshDepthMaterial, NoBlending, OrthographicCamera, PlaneGeometry, ShaderMaterial, UnsignedByteType, Vector2,
  WebGLRenderTarget, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, Color, Camera,
} from "three";
import type { Object3D, Scene, WebGLRenderer } from "three";
import type { Extent } from "./light.js";

const SIZE = 256;

export interface Contact {
  readonly plane: Mesh;
  /** Lay it under what there is. */
  place(e: Extent, floor: number): void;
  draw(scene: Scene, hidden: readonly Object3D[]): void;
  dispose(): void;
}

export function createContact(renderer: WebGLRenderer, dark: number): Contact {
  const target = (): WebGLRenderTarget => new WebGLRenderTarget(SIZE, SIZE, { type: light ? HalfFloatType : UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  const light = renderer.getContext().getExtension("EXT_color_buffer_float");
  let a = target();
  let b = target();
  const from = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // Looking up: x stays x, and the picture's up is the scene's z.
  from.up.set(0, 0, 1);

  const height = new MeshDepthMaterial({ side: DoubleSide, blending: NoBlending });
  height.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(/gl_FragColor = [^;]+;/g, "");
    s.fragmentShader = s.fragmentShader.replace(/}\s*$/, "float up = gl_FragCoord.z; gl_FragColor = vec4(0.0, 0.0, 0.0, pow(1.0 - up, 2.2));\n}");
  };
  const flat = new Camera();
  const blurring = new ShaderMaterial({
    depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: { t: { value: null }, step: { value: new Vector2() } },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `varying vec2 at; uniform sampler2D t; uniform vec2 step;
      void main() { float s = 0.0, w = 0.0; for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / 14.0); s += texture2D(t, at + step * float(i)).a * k; w += k; } gl_FragColor = vec4(0.0, 0.0, 0.0, s / w); }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), blurring);
  quad.frustumCulled = false;

  const laid = new ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, blending: CustomBlending,
    blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    uniforms: { t: { value: null }, dark: { value: dark } },
    vertexShader: "varying vec2 at; void main() { at = vec2(uv.x, 1.0 - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `varying vec2 at; uniform sampler2D t; uniform float dark;
      void main() { vec2 e = min(at, 1.0 - at); float edge = smoothstep(0.0, 0.08, min(e.x, e.y)); gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(texture2D(t, at).a * dark * edge, 0.0, 1.0)); }`,
  });
  const geometry = new PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const plane = new Mesh(geometry, laid);
  plane.renderOrder = -1;
  plane.name = "contact shadow";
  plane.userData.stage = true;
  let spread = 1;
  const clear = new Color();

  return {
    plane,
    place(e, floor) {
      const half = Math.max(e.box.max.x - e.box.min.x, e.box.max.z - e.box.min.z) * 0.5 + e.radius * 0.45;
      const tall = Math.min(Math.max(e.box.max.y - floor, e.radius * 0.1), e.radius * 0.7);
      plane.position.set(e.center.x, floor + e.radius * 0.0015, e.center.z);
      plane.scale.set(half * 2, 1, half * 2);
      from.left = -half;
      from.right = half;
      from.top = half;
      from.bottom = -half;
      from.near = 0;
      from.far = tall;
      from.position.set(e.center.x, floor - e.radius * 0.004, e.center.z);
      from.lookAt(e.center.x, floor + 1, e.center.z);
      from.updateProjectionMatrix();
      from.updateMatrixWorld();
      // The blur is a share of the things, not of the picture they are in.
      spread = (e.radius * 0.055) / (half * 2);
    },
    draw(scene, hidden) {
      const were = hidden.map((o) => o.visible);
      for (const o of hidden) o.visible = false;
      const wasMaterial = scene.overrideMaterial, wasBackground = scene.background, wasAlpha = renderer.getClearAlpha(), wasAuto = renderer.shadowMap.autoUpdate;
      renderer.getClearColor(clear);
      scene.background = null;
      scene.overrideMaterial = height;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(a);
      renderer.clear();
      renderer.render(scene, from);
      scene.overrideMaterial = wasMaterial;
      scene.background = wasBackground;
      hidden.forEach((o, i) => (o.visible = were[i]!));
      // Three times, each reaching further between fewer looks: one wide blur with gaps between its samples would leave a comb.
      for (const wide of [0.12, 0.36, 1]) {
        for (const across of [true, false]) {
          blurring.uniforms.t!.value = a.texture;
          (blurring.uniforms.step!.value as Vector2).set(across ? spread * wide * 0.5 : 0, across ? 0 : spread * wide * 0.5);
          renderer.setRenderTarget(b);
          renderer.render(quad, flat);
          [a, b] = [b, a];
        }
      }
      laid.uniforms.t!.value = a.texture;
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, wasAlpha);
      renderer.shadowMap.autoUpdate = wasAuto;
    },
    dispose() {
      a.dispose();
      b.dispose();
      geometry.dispose();
      quad.geometry.dispose();
      for (const m of [height, blurring, laid]) m.dispose();
    },
  };
}
