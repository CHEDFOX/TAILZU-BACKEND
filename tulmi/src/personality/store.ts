/**
 * Per-user personality storage. Saved in the Supabase `personalities` table
 * (one row per user, the profile kept as JSON). Reads/writes go through the
 * user's own JWT (RLS-scoped) or the service-role client — see dataClientFor.
 * When neither is available (DEV_SKIP_AUTH local testing) we fall back to an
 * in-memory map so the feature still works end-to-end without a database.
 */
import { randomUUID } from "node:crypto";
import { offsetOf } from "../clock/clock.js";
import { dataClientFor, supabase, type AuthedUser } from "../auth/supabase.js";
import { applyPresetOverrides, MAX_PINNED_PRESETS } from "../experience/personalityPresets.js";
import type { Personality } from "../../../shared/types/api.js";

const memory = new Map<string, Personality>();

// Serialize per-user read-modify-writes of the whole personality doc
// (updatePersonality, upsertPresetTone): two concurrent ones could each read
// the old doc and clobber the other's change. Chain the work per userId so
// those writes run one-at-a-time instead of interleaving.
const userLocks = new Map<string, Promise<unknown>>();

async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = userLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const tail = prev.then(() => gate);
  userLocks.set(userId, tail);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    // Drop the entry once this is the last waiter, so the map doesn't grow one
    // permanent entry per distinct user for the process lifetime.
    if (userLocks.get(userId) === tail) userLocks.delete(userId);
  }
}

/**
 * Locked read-modify-write of the whole personality doc. `mutate` gets the
 * current doc and returns the next one; the get→save cycle runs under the
 * per-user lock so a PUT / pin update can't clobber a concurrent tone write
 * (which takes the same lock). Routes that used to do an
 * un-serialized getPersonality()→savePersonality() must go through this.
 */
export async function updatePersonality(
  user: AuthedUser,
  mutate: (current: Personality) => Personality,
): Promise<Personality> {
  return withUserLock(user.id, async () => {
    const current = await getPersonality(user);
    const next = mutate(current);
    await savePersonality(user, next);
    return next;
  });
}

export async function getPersonality(user: AuthedUser): Promise<Personality> {
  const sb = dataClientFor(user);
  if (!sb) return memory.get(user.id) ?? {};

  const { data, error } = await sb
    .from("personalities")
    .select("data")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error(`[personality] load failed for ${user.id}:`, error.message);
    return {};
  }
  return (data?.data as Personality) ?? {};
}

/** The clock kept on somebody's portrait, from before clock/clock.ts kept everybody's; null when there is none. */
export async function portraitTz(userId: string): Promise<number | null> {
  const sb = supabase();
  if (!sb) return offsetOf(memory.get(userId)?.stylePortrait?.tzOffsetMinutes) ?? null;
  const { data, error } = await sb.from("personalities").select("tz:data->stylePortrait->tzOffsetMinutes").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`personalities: ${error.message}`);
  return offsetOf((data as { tz?: unknown } | null)?.tz) ?? null;
}

/**
 * Create or edit a single "tone" (personality preset) — the two-field tone
 * editor. Read-modify-writes ONE entry in presetOverrides under the per-user
 * lock so it can't clobber the user's other tones (the REST PUT shallow-merges
 * the whole map, which would). Passing an `id` edits that preset (a built-in
 * override or an existing custom); omitting it mints a fresh `custom_…` id.
 * `remove` deletes the override (reset a built-in / delete a custom). On save
 * the tone becomes the active voice so the change takes effect immediately.
 */
export async function upsertPresetTone(
  user: AuthedUser,
  opts: { id?: string; name?: string; promptStyle?: string; remove?: boolean; pin?: boolean },
): Promise<{ personality: Personality; toneId: string }> {
  return withUserLock(user.id, async () => {
    const current = await getPersonality(user);
    const overrides: Record<string, NonNullable<Personality["presetOverrides"]>[string]> = {
      ...(current.presetOverrides ?? {}),
    };
    let activePresetId = current.activePresetId;
    let pinnedIds = Array.isArray(current.pinnedPresetIds) ? [...current.pinnedPresetIds] : [];

    if (opts.remove && opts.id) {
      delete overrides[opts.id];
      if (activePresetId === opts.id) activePresetId = "signature";
      // A deleted voice must leave the keyboard set too — a dead id would
      // silently eat one of the pin slots forever.
      pinnedIds = pinnedIds.filter((x) => x !== opts.id);
      const next: Personality = {
        ...current,
        presetOverrides: overrides,
        activePresetId,
        pinnedPresetIds: pinnedIds,
      };
      await savePersonality(user, next);
      return { personality: next, toneId: opts.id };
    }

    // An id that names an Object member ("__proto__", "constructor") is not a
    // key this map can hold honestly — it would set the map's prototype or
    // shadow a builtin — so it is minted fresh like an absent one.
    const asked = opts.id?.trim();
    const toneId = asked && !(asked in Object.prototype) ? asked : `custom_${randomUUID()}`;
    overrides[toneId] = {
      ...(overrides[toneId] ?? {}),
      name: (opts.name ?? "").trim(),
      promptStyle: (opts.promptStyle ?? "").trim(),
    };
    // `pin` — the "new voice for the keyboard" path: the tone lands in the
    // library (presetOverrides) AND on the keyboard set in one atomic write,
    // same oldest-eviction cap as POST /v1/personality/pin.
    if (opts.pin && !pinnedIds.includes(toneId)) {
      pinnedIds = [...pinnedIds, toneId].slice(-MAX_PINNED_PRESETS);
    }
    const next: Personality = {
      ...current,
      presetOverrides: overrides,
      activePresetId: toneId,
      pinnedPresetIds: pinnedIds,
    };
    await savePersonality(user, next);
    return { personality: next, toneId };
  });
}

export async function savePersonality(
  user: AuthedUser,
  personality: Personality,
): Promise<void> {
  const sb = dataClientFor(user);
  if (!sb) {
    memory.set(user.id, personality);
    return;
  }

  const { error } = await sb
    .from("personalities")
    .upsert(
      { user_id: user.id, data: personality, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );

  if (error) {
    throw new Error(`Failed to save personality: ${error.message}`);
  }
}

/**
 * Resolve the personality to use for a request: an inline override from the app
 * wins; otherwise fall back to the user's saved profile.
 *
 * When the profile has a selected preset (activePresetId), we layer the
 * preset's promptStyle onto customInstructions here — every downstream
 * prompt composer already reads customInstructions, so this makes the
 * "you're now writing as Signature / Executive / Playful" behavior work
 * uniformly across refine, clean, draft, and speak paths without any
 * pipeline-side change.
 */
export async function resolvePersonality(
  user: AuthedUser,
  override: Personality | undefined,
): Promise<Personality> {
  const base = (override && Object.keys(override).length > 0)
    ? override
    : await getPersonality(user);
  return applyPresetOverlay(base);
}

/**
 * Overlay the selected preset's promptStyle + tone hint into the profile.
 *
 * "none" tone skips the overlay: their own words, just cleaned up and
 * readable — not restyled. This is the default for new users.
 */
function applyPresetOverlay(p: Personality): Personality {
  if (!p.activePresetId) return p;
  // Effective preset = built-in with any per-user override merged on top.
  // This is the same list the personality UI renders — so a user's rename /
  // promptStyle edit flows into the refine step without a rebuild.
  const effective = applyPresetOverrides(p.presetOverrides);
  const preset = effective.find((x) => x.id === p.activePresetId);
  if (!preset) return p;

  const effectiveTone = p.activeTone ?? preset.defaultTone;
  if (effectiveTone === "none") return p;

  const overlay = `[Voice: ${preset.name}] ${preset.promptStyle} Preferred tone: ${effectiveTone}.`.trim();
  const existing = (p.customInstructions ?? "").trim();
  const merged = existing
    ? `${overlay}\n\n${existing}`
    : overlay;
  return {
    ...p,
    customInstructions: merged,
    // Also normalize formality + emojiUse to the preset defaults so
    // downstream dial-based composers pick sane values when the user
    // hasn't set their own.
    formality: p.formality ?? preset.formality,
    emoji: p.emoji ?? preset.emojiUse,
  };
}
