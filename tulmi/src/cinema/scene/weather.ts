/**
 * WEATHER. Rain, snow, dust, embers or leaves: a particle emitter above what the camera sees, instancing one small shape, and stepped
 * with the bodies (a particle system, like a pile of coins, only exists once its frames have been visited in order).
 *
 * Each kind is a handful of numbers, not a recipe a model writes: how fast it falls (or rises), how long a particle lives, how many
 * there are to a square metre of the sky, how big and what it looks like. The sky it falls from is sized from the camera: wide enough
 * that nothing the camera sees is outside it, and the count follows the area so a wide shot is as thick with rain as a tight one.
 *
 * Nothing here reads the environment, a store or a model.
 */
import { n, py, rgb, v3 } from "./script.js";
import { CAPS, type Scene, type Vec3 } from "./types.js";
import { WEATHER, type Weather, type WeatherKind } from "./motion.js";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const x = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};

export function checkWeather(raw: unknown, notes: string[]): Weather | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw)) { notes.push("weather: not weather, dropped"); return undefined; }
  const kind = (WEATHER as readonly string[]).includes(raw.kind as string) ? (raw.kind as WeatherKind) : undefined;
  if (!kind) { notes.push(`weather: ${String(raw.kind)} is not weather we have (${WEATHER.join(", ")}), dropped`); return undefined; }
  const w: Weather = { kind, amount: num(raw.amount, 0, 1, 0.5) };
  if (Array.isArray(raw.wind) && raw.wind.length >= 3) {
    const r = 20;
    w.wind = [num(raw.wind[0], -r, r, 0), num(raw.wind[1], -r, r, 0), num(raw.wind[2], -r, r, 0)];
  }
  return w;
}

interface Look {
  /** Metres a second, along z (negative falls). */
  speed: number;
  /** How far up it starts, above where the camera looks (or, for embers, how far above the ground they are let go). */
  height: number;
  /** Particles to a square metre of sky at amount 1. */
  density: number;
  /** The shape: [x, y, z] half-sizes in metres of a small cube or a ball, and which. */
  shape: "ball" | "streak" | "leaf";
  size: Vec3;
  colour: string;
  /** Glow: so it reads against a dark sky and is caught by nothing in particular. */
  glow: number;
  /** A drift of its own, as a fraction of the speed. */
  drift: number;
  /** A leaf tumbles. */
  tumble: number;
}

const LOOKS: Record<WeatherKind, Look> = {
  rain: { speed: -11, height: 7, density: 14, shape: "streak", size: [0.005, 0.005, 0.17], colour: "#cfe2ff", glow: 8, drift: 0, tumble: 0 },
  snow: { speed: -1.1, height: 6, density: 16, shape: "ball", size: [0.014, 0.014, 0.014], colour: "#ffffff", glow: 1.4, drift: 0.35, tumble: 0 },
  dust: { speed: -0.04, height: 2.2, density: 6, shape: "ball", size: [0.005, 0.005, 0.005], colour: "#fff1d0", glow: 3, drift: 4, tumble: 0 },
  embers: { speed: 0.9, height: 0, density: 3, shape: "ball", size: [0.012, 0.012, 0.012], colour: "#ff4a0a", glow: 5, drift: 0.9, tumble: 0 },
  leaves: { speed: -1.3, height: 5, density: 0.35, shape: "leaf", size: [0.05, 0.035, 0.002], colour: "#b5601c", glow: 0, drift: 0.6, tumble: 3 },
};

/** How many seconds a particle lives: long enough to cross the sky it was let go in. */
function lifeSeconds(look: Look): number {
  if (look.height <= 0) return 4.5;
  return Math.min(12, Math.max(1, (look.height * 1.25) / Math.max(0.03, Math.abs(look.speed))));
}

/** Frames of the sky to fill before the first one, so the first picture is already in the weather. Negative frames are fine to Blender. */
export function weatherWarm(scene: Scene): number {
  if (!scene.weather) return 0;
  const fps = scene.move?.fps ?? 24;
  return Math.round(lifeSeconds(LOOKS[scene.weather.kind]) * fps);
}

const WEATHER_PY = `def weather(fps, kind, count, centre, reach, top, speed, life, start, end, shape, size, colour, glow, drift, tumble, wind):
    """An emitter plane over the shot, and one small shape instanced on every particle it lets go. The particles are given their speed
    straight (no gravity, no air to fight), so how fast rain falls is a number we chose, not what a solver settled on."""
    bm_ = bpy.data.meshes.new("weather-sky")
    bm_.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [(0, 1, 2, 3)])
    sky = bpy.data.objects.new("weather-sky", bm_)
    S.collection.objects.link(sky)
    sky.location = (centre[0], centre[1], top)
    sky.scale = (reach, reach, 1.0)
    sky.hide_render = False
    # What every particle looks like.
    if shape == "ball":
        bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=8, ring_count=6, location=(0, 0, -500))
    elif shape == "streak":
        bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=2, vertices=6, location=(0, 0, -500))
    else:
        bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, -500))
    drop = bpy.context.view_layer.objects.active
    drop.name = "weather-drop"
    drop.scale = size
    m = bpy.data.materials.new("weather")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = colour
    b.inputs["Roughness"].default_value = 0.5
    for key in ("Emission Color", "Emission"):
        if key in b.inputs:
            b.inputs[key].default_value = colour
            break
    if "Emission Strength" in b.inputs:
        b.inputs["Emission Strength"].default_value = glow
    drop.data.materials.append(m)
    mod = sky.modifiers.new("weather", "PARTICLE_SYSTEM")
    ps = mod.particle_system
    st = ps.settings
    st.count = count
    st.frame_start = start
    st.frame_end = end
    st.lifetime = life
    st.lifetime_random = 0.15
    st.emit_from = "FACE"
    st.use_emit_random = True
    st.distribution = "RAND"
    # How far a particle goes in a frame is its velocity times the time step, which Blender fixes at a 25th of a second unless told: so it is
    # told, and a speed in metres a second is the speed on any frame rate. Straight along z, whichever way the emitter's face points.
    st.timestep = 1.0 / fps
    st.normal_factor = 0.0
    # The wind is a speed every particle is carried at, on top of its own fall: it blows from the first frame, and nothing has to build up.
    st.object_align_factor = (wind[0], wind[1], speed + wind[2])
    st.factor_random = abs(speed) * drift * 0.5
    st.object_factor = 0.0
    st.render_type = "OBJECT"
    st.instance_object = drop
    st.particle_size = 1.0
    st.size_random = 0.2
    st.show_unborn = False
    st.use_dead = False
    sky.show_instancer_for_render = False
    sky.show_instancer_for_viewport = False
    st.effector_weights.gravity = 0.0
    if tumble > 0:
        st.use_rotations = True
        st.rotation_mode = "NONE"
        st.rotation_factor_random = 1.0
        st.angular_velocity_mode = "RAND"
        st.angular_velocity_factor = tumble
    try:
        ps.point_cache.frame_start = start
        ps.point_cache.frame_end = end
    except Exception as e:
        print("cinema: weather cache not set (", e, ")")
    # The shape it was cut from stays where it was made, far below anything that is seen, and unrendered.
    drop.hide_render = True
`;

/** The Python that makes the weather. Empty for a scene without any. */
export function weatherPy(scene: Scene): string {
  const w = scene.weather;
  if (!w || w.amount <= 0) return "";
  const look = LOOKS[w.kind];
  const c = scene.camera;
  const dist = Math.hypot(c.at[0] - c.to[0], c.at[1] - c.to[1], c.at[2] - c.to[2]);
  // Half the width the camera takes in at the middle of the shot, and more: weather is deepest where it is furthest from the lens.
  const wind = w.wind ?? [0, 0, 0];
  const life = lifeSeconds(look);
  // A wind carries what falls sideways while it falls: the sky is let go upwind of the shot, and made wider by how far it is carried.
  const carried = Math.hypot(wind[0], wind[1]) * life * 0.5;
  const reach = Math.min(60, Math.max(4, dist * 1.1) + carried);
  const area = (2 * reach) ** 2;
  const count = Math.min(CAPS.weatherParticles, Math.max(20, Math.round(w.amount * look.density * area)));
  const fps = scene.move?.fps ?? 24;
  const frames = scene.move ? Math.max(1, Math.round(scene.move.seconds * scene.move.fps)) : 1 + Math.round((scene.physics?.settle ?? 3) * fps);
  const centre: Vec3 = [(c.at[0] + c.to[0]) / 2 - (wind[0] * life) / 2, (c.at[1] + c.to[1]) / 2 - (wind[1] * life) / 2, 0];
  // Rain and snow start well above the shot; embers start at the ground (z = 0); dust hangs where the camera looks.
  const top = w.kind === "embers" ? 0.05 : w.kind === "dust" ? c.to[2] + look.height * 0.2 : Math.max(c.to[2], c.at[2]) + look.height;
  const warm = weatherWarm(scene);
  // Small things are sub-pixel from far away: they are drawn larger the further the camera stands, so weather reads at any distance.
  const seen = Math.max(1, dist / 6);
  return [
    "", `# ---- weather: ${w.kind}`, WEATHER_PY,
    `try:`,
    `    weather(${fps}, ${py(w.kind)}, ${count}, ${v3(centre)}, ${n(reach)}, ${n(top)}, ${n(look.speed)}, ${n(life * fps)}, ${1 - warm}, ${frames}, ${py(look.shape)}, ${v3(look.size.map((x) => x * seen) as Vec3)}, ${rgb(look.colour)}, ${n(look.glow)}, ${n(look.drift)}, ${n(look.tumble)}, ${v3(wind)})`,
    `except Exception as e:`,
    `    print("cinema: no weather (", e, ")")`,
  ].join("\n");
}
