/**
 * The contract's rules as pure functions (1.1.0): the window clamp, the
 * `dayOffset` clamp, press validation, swatch colours and `t`. The engine and
 * `@cadence-day/extensions-testing` both call these, so an extension's tests
 * see what the app does. No I/O and no clock: `now` is always an argument.
 */
import type {
  CapabilityId, CapabilityScope, CapabilityWindow, ColorToken, PressAction, SdkTranslate, Surface,
  SwatchValue, WindowParams,
} from "./types.js";

/** The catalogue's longest window per capability, in days (PRD §4). */
export const CAPABILITY_MAX_DAYS = {
  "health.hourly": 30,
  "location.segments": 7,
  "calendar.events": 7,
} as const satisfies Partial<Record<CapabilityId, number>>;
export type WindowedCapability = keyof typeof CAPABILITY_MAX_DAYS;

export interface Span {
  startMs: number;
  endMs: number;
}

/** How wide a window is: fragment 0, day 1, lastDays its `max`. Used for "detail >= widget". */
export function windowWidth(w: CapabilityWindow): number {
  if (w.kind === "fragment") return 0;
  if (w.kind === "day") return 1;
  return w.max;
}

/** The window a surface resolves against: the detail sheet uses `detailWindow` when declared. */
export function windowFor(
  scope: { window: CapabilityWindow; detailWindow?: CapabilityWindow },
  surface: Surface,
): CapabilityWindow {
  return surface === "detail" && scope.detailWindow ? scope.detailWindow : scope.window;
}

/** Local midnight of the day `ms` falls in, moved by `offset` days (DST-safe: built from the date). */
export function startOfLocalDay(ms: number, offset = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A day count within `[1, limit]`, floored; null for anything else. */
export function clampDays(v: unknown, limit: number): number | null {
  if (!finite(v) || v < 1) return null;
  return Math.min(Math.floor(v), limit);
}

/** `dayOffset` as the engine applies it: an integer in `[-(maxDays - 1), 0]`; non-numbers are 0. */
export function clampDayOffset(v: unknown, maxDays: number): number {
  if (!finite(v)) return 0;
  const lowest = -(Math.max(1, Math.floor(maxDays)) - 1);
  return Math.min(0, Math.max(lowest, Math.trunc(v))) || 0;
}

/**
 * The span an extension may see for one query (PRD §4 clamps):
 * - `fragment`: the anchor (the fragment, or the detail context's window);
 * - `day`: the anchor's local day, moved by `params.dayOffset` on the detail
 *   surface only (see `clampDayOffset`);
 * - `lastDays`: the last `max` local days up to now, narrowed by `params.days`.
 * Always cut at `nowMs`. Null when nothing of it is before now.
 */
export function clampWindow(
  window: CapabilityWindow,
  anchor: Span,
  nowMs: number,
  maxDays: number,
  params: WindowParams | Record<string, unknown> = {},
  surface: Surface = "widget",
): Span | null {
  let span: Span;
  if (window.kind === "fragment") span = { startMs: anchor.startMs, endMs: anchor.endMs };
  else if (window.kind === "day") {
    const offset = surface === "detail" ? clampDayOffset(params.dayOffset, maxDays) : 0;
    span = { startMs: startOfLocalDay(anchor.startMs, offset), endMs: startOfLocalDay(anchor.startMs, offset + 1) };
  } else {
    const granted = clampDays(window.max, maxDays);
    if (granted === null) return null;
    const days = clampDays(params.days, granted) ?? granted;
    span = { startMs: startOfLocalDay(nowMs, 1 - days), endMs: nowMs };
  }
  const endMs = Math.min(span.endMs, nowMs);
  return span.startMs < endMs ? { startMs: span.startMs, endMs } : null;
}

/** Convenience for a granted scope: picks the surface's window, then `clampWindow`. */
export function clampScopeWindow(
  id: WindowedCapability,
  scope: CapabilityScope[WindowedCapability],
  anchor: Span,
  nowMs: number,
  params: WindowParams | Record<string, unknown> | undefined,
  surface: Surface,
): Span | null {
  return clampWindow(windowFor(scope, surface), anchor, nowMs, CAPABILITY_MAX_DAYS[id], params ?? {}, surface);
}

/* ---------- presses ---------- */

/** Objects and arrays may nest this many levels (the params value itself is level 1). */
export const PRESS_PARAMS_MAX_DEPTH = 4;
export const PRESS_PARAMS_MAX_CHARS = 1024;

/** A deep copy of plain JSON data, or `undefined` when anything in it is not plain JSON. */
function jsonCopy(v: unknown, depth: number): { ok: true; value: unknown } | { ok: false } {
  if (v === null || typeof v === "string" || typeof v === "boolean") return { ok: true, value: v };
  if (typeof v === "number") return Number.isFinite(v) ? { ok: true, value: v } : { ok: false };
  if (typeof v !== "object" || depth >= PRESS_PARAMS_MAX_DEPTH) return { ok: false };
  if (Array.isArray(v)) {
    const out: unknown[] = [];
    for (const x of v) {
      const c = jsonCopy(x, depth + 1);
      if (!c.ok) return c;
      out.push(c.value);
    }
    return { ok: true, value: Object.freeze(out) };
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return { ok: false };
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    const c = jsonCopy((v as Record<string, unknown>)[k], depth + 1);
    if (!c.ok) return c;
    out[k] = c.value;
  }
  return { ok: true, value: Object.freeze(out) };
}

/**
 * A press as data, validated and copied (deep-frozen), or null. Only
 * `{ action: "openDetail", params? }` and `{ action: "setParams", params }`
 * with plain JSON params pass; functions, class instances, `undefined` inside
 * params, extra keys, or params over the limits do not.
 */
export function checkPress(value: unknown): PressAction | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (!keys.every((k) => k === "action" || k === "params")) return null;
  if (v.action !== "openDetail" && v.action !== "setParams") return null;
  if (v.params === undefined) {
    return v.action === "openDetail" ? Object.freeze({ action: "openDetail" as const }) : null;
  }
  const c = jsonCopy(v.params, 0);
  if (!c.ok || JSON.stringify(c.value).length > PRESS_PARAMS_MAX_CHARS) return null;
  return Object.freeze({ action: v.action, params: c.value });
}

export interface PressSite {
  surface: Surface;
  mode: "live" | "sample";
  /** Widget surface: the manifest entry's `hasDetail` and a `detailSheet` both present. */
  hasDetail: boolean;
}

export type PressOutcome =
  | { kind: "openDetail"; params: unknown }
  | { kind: "setParams"; params: unknown }
  /** Sample mode: a valid press does nothing, silently. */
  | { kind: "ignored" }
  /** Malformed, or on the wrong surface: does nothing, and the engine records `press-invalid`. */
  | { kind: "invalid" };

/** What the engine does with a press at a site. */
export function resolvePress(value: unknown, site: PressSite): PressOutcome {
  const press = checkPress(value);
  if (!press) return { kind: "invalid" };
  const allowed = press.action === "openDetail" ? site.surface === "widget" && site.hasDetail : site.surface === "detail";
  if (!allowed) return { kind: "invalid" };
  if (site.mode === "sample") return { kind: "ignored" };
  return { kind: press.action, params: press.params };
}

/* ---------- swatch ---------- */

export const COLOR_TOKENS = ["text", "muted", "accent", "success", "warning", "danger", "activity"] as const satisfies readonly ColorToken[];

/**
 * What a swatch draws: a colour token, or an opaque `#rrggbb` (lower case)
 * parsed from `#rgb`, `#rrggbb` or `#rrggbbaa`. Null for anything else (named
 * colours, `rgb()`, `var()`, `url()`, gradients, non-strings): the engine
 * then draws `muted`. The engine may adjust a hex colour for contrast; it
 * never draws anything but a fixed-size dot from it.
 */
export function normalizeSwatchColor(value: SwatchValue | unknown): ColorToken | `#${string}` | null {
  if (typeof value !== "string") return null;
  if ((COLOR_TOKENS as readonly string[]).includes(value)) return value as ColorToken;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (!m) return null;
  const hex = m[1]!.toLowerCase();
  const six = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex.slice(0, 6);
  return `#${six}`;
}

/* ---------- t ---------- */

/** `{name}` placeholders replaced from `vars`; unknown placeholders stay as written. */
export function interpolate(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/** The tables to try, in order: the exact locale, its language, then `en` (case-insensitive tags). */
export function localeChain(locale: string | undefined): string[] {
  const tag = (locale ?? "").replace(/_/g, "-").toLowerCase();
  const lang = tag.split("-")[0] ?? "";
  return [...new Set([tag, lang, "en"].filter((x) => x !== ""))];
}

/** Builds the `t` the engine hands to components, from the manifest's `locales`. */
export function createTranslator(
  locales: Readonly<Record<string, Readonly<Record<string, string>> | undefined>>,
  locale: string | undefined,
): SdkTranslate {
  const byTag = new Map(Object.keys(locales).map((k) => [k.replace(/_/g, "-").toLowerCase(), locales[k]]));
  const tables = localeChain(locale).map((t) => byTag.get(t)).filter((t): t is Readonly<Record<string, string>> => !!t);
  return (key, vars) => {
    for (const table of tables) {
      const msg = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
      if (typeof msg === "string") return interpolate(msg, vars);
    }
    return key;
  };
}
