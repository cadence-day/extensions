/** Internal: plain-JSON copies for presses and fetch bodies. Not exported from the package. */

/**
 * A deep, frozen copy of plain JSON data (objects with the plain prototype,
 * arrays, strings, finite numbers, booleans, null), or `{ ok: false }` when
 * anything in it is not plain JSON or it nests deeper than `maxDepth` levels
 * (the value itself is level 1).
 */
export function jsonCopy(v: unknown, maxDepth: number, depth = 0): { ok: true; value: unknown } | { ok: false } {
  if (v === null || typeof v === "string" || typeof v === "boolean") return { ok: true, value: v };
  if (typeof v === "number") return Number.isFinite(v) ? { ok: true, value: v } : { ok: false };
  if (typeof v !== "object" || depth >= maxDepth) return { ok: false };
  if (Array.isArray(v)) {
    const out: unknown[] = [];
    for (const x of v) {
      const c = jsonCopy(x, maxDepth, depth + 1);
      if (!c.ok) return c;
      out.push(c.value);
    }
    return { ok: true, value: Object.freeze(out) };
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return { ok: false };
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    const c = jsonCopy((v as Record<string, unknown>)[k], maxDepth, depth + 1);
    if (!c.ok) return c;
    out[k] = c.value;
  }
  return { ok: true, value: Object.freeze(out) };
}

/** Deep-freezes parsed JSON in place (JSON.parse output is always plain). */
export function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
    Object.freeze(v);
  }
  return v;
}
