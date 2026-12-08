/**
 * SDK 1.3.0 rules as pure functions: Tier 1 cards (`timesliceMetrics`) and
 * preferences. The engine, `@cadence-day/extensions-testing` and (as copies
 * kept equal by a test) `packages/check` use them, so an extension's tests
 * see what the app does. No I/O and no clock.
 */
import type {
  CapabilityId, CapabilityScope, ExtensionManifest, LocalizedUnit, MeasurementSystem, MetricAggregate, MetricKind,
  MetricPrecision, MetricRenderer, MetricRounding, MetricUnit, PreferenceDeclaration, PreferenceValues, PressAction,
  TimesliceMetricDefinition,
} from "./types.js";
import { checkPress } from "./rules.js";

/* ---------- legality (PRD timeslice-sheet-widgets.md §6) ---------- */

/** Kind decides the legal aggregates and renderers. An illegal pair fails `packages/check`. */
export const METRIC_LEGALITY = {
  count: { aggregates: ["sum", "count"], renderers: ["stat"] },
  quantity: { aggregates: ["sum", "count"], renderers: ["stat"] },
  duration: { aggregates: ["sum", "count"], renderers: ["stat"] },
  level: { aggregates: ["latest", "mean"], renderers: ["stat"] },
  range: { aggregates: ["min", "mean", "max"], renderers: ["stat-range"] },
} as const satisfies Record<MetricKind, { aggregates: readonly MetricAggregate[]; renderers: readonly MetricRenderer[] }>;

/** Is `aggregate` and `renderer` legal for `kind`? */
export function isLegalMetric(kind: unknown, aggregate: unknown, renderer: unknown): boolean {
  if (typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(METRIC_LEGALITY, kind)) return false;
  const legal = METRIC_LEGALITY[kind as MetricKind];
  return (legal.aggregates as readonly unknown[]).includes(aggregate) && (legal.renderers as readonly unknown[]).includes(renderer);
}

export const METRIC_UNITS = [
  "steps", "bpm", "kcal", "min", "h", "ms", "km", "mi", "m", "ft", "floors", "%",
] as const satisfies readonly MetricUnit[];

/** The locale-dependent pairs a `LocalizedUnit` may name. */
export const UNIT_PAIRS = [
  { metric: "km", imperial: "mi" },
  { metric: "m", imperial: "ft" },
] as const satisfies readonly LocalizedUnit[];

/** Capabilities a Tier 1 card may read, with the scope list its `source.metric` must be in. */
export const METRIC_SOURCES = { "health.hourly": "metrics" } as const satisfies Partial<Record<CapabilityId, string>>;

/** Letters, digits, `.`, `_`, `-`; starts with a letter; at most 64. */
export const METRIC_KEY = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
export const METRIC_LABEL_MAX = 24;
export const METRIC_DESCRIPTION_MAX = 120;
export const METRIC_MAX_DECIMALS = 3;
export const METRIC_ROUNDINGS = ["half-up", "half-even", "floor", "ceil", "trunc"] as const satisfies readonly MetricRounding[];

/* ---------- units ---------- */

/** `us` and `uk` draw imperial units, the same switch the engine uses to convert `health.hourly` distance rows. */
export function usesImperialUnits(system: MeasurementSystem | string | null | undefined): boolean {
  return system === "us" || system === "uk";
}

/** The unit a card draws: a fixed unit as is, a `LocalizedUnit` by measurement system, none when absent. */
export function pickUnit(unit: MetricUnit | LocalizedUnit | undefined, system: MeasurementSystem | string | null | undefined): MetricUnit | undefined {
  if (unit === undefined) return undefined;
  if (typeof unit === "string") return unit;
  return usesImperialUnits(system) ? unit.imperial : unit.metric;
}

/* ---------- precision ---------- */

const DEFAULT_PRECISION: MetricPrecision = { decimals: 0, rounding: "half-up" };

const digitsOf = (v: unknown, fallback: number): number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= METRIC_MAX_DECIMALS ? (v as number) : fallback;

/** `v * 10^d` through the decimal string, so 1.005 at 2 decimals is 100.5, not 100.49999. */
function shift(v: number, d: number): number {
  const n = Number(`${v}e${d}`);
  return Number.isFinite(n) ? n : v * 10 ** d;
}

/** `value` rounded to `decimals` digits by `rounding`. -0 becomes 0. */
export function roundTo(value: number, decimals: number, rounding: MetricRounding = "half-up"): number {
  const x = shift(value, decimals);
  let r: number;
  switch (rounding) {
    case "floor": r = Math.floor(x); break;
    case "ceil": r = Math.ceil(x); break;
    case "trunc": r = Math.trunc(x); break;
    case "half-even": {
      const f = Math.floor(x);
      const diff = x - f;
      r = diff > 0.5 ? f + 1 : diff < 0.5 ? f : f % 2 === 0 ? f : f + 1;
      break;
    }
    default: r = Math.sign(x) * Math.round(Math.abs(x));
  }
  const out = shift(r, -decimals);
  return out === 0 ? 0 : out;
}

/**
 * How a Tier 1 card writes one number: the rounded value and the digits to
 * show, which the engine hands to its own formatter
 * (`format.number(value, { digits, unit })`, digit grouping by locale).
 * Absent or malformed precision: 0 decimals, `half-up`. `decimalsBelowOne`
 * applies when the value rounded to `decimals` is below 1 in magnitude. Null
 * for a value that is not a finite number (the card then shows nothing).
 */
export function roundMetric(value: unknown, precision?: MetricPrecision): { value: number; digits: number } | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const p: MetricPrecision = precision && typeof precision === "object" ? precision : DEFAULT_PRECISION;
  const rounding: MetricRounding = (METRIC_ROUNDINGS as readonly unknown[]).includes(p.rounding) ? p.rounding! : "half-up";
  const decimals = digitsOf(p.decimals, 0);
  const first = roundTo(value, decimals, rounding);
  if (p.decimalsBelowOne === undefined || Math.abs(first) >= 1) return { value: first, digits: decimals };
  const small = digitsOf(p.decimalsBelowOne, decimals);
  return { value: roundTo(value, small, rounding), digits: small };
}

/* ---------- tap ---------- */

/**
 * The press a tap on a Tier 1 card makes (1.3.0): `{ action: "openDetail",
 * params }` from the card's `detail`, checked like any press, or null when the
 * card has no `detail` (or its params break the press rules). The engine then
 * runs `resolvePress(press, { surface: "widget", mode, hasDetail })` with
 * `hasDetail` true when the manifest declares a `detailSheet`.
 */
export function metricPress(card: Pick<TimesliceMetricDefinition, "detail">): PressAction | null {
  const d = card.detail;
  if (!d || typeof d !== "object") return null;
  return checkPress(d.params === undefined ? { action: "openDetail" } : { action: "openDetail", params: d.params });
}

/* ---------- preferences ---------- */

const own = (o: Readonly<Record<string, unknown>> | undefined, k: string): unknown =>
  o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

/**
 * The values components receive (`PreferenceValues`): one entry per declared
 * key, the stored boolean or else the default, and off while its `dependsOn`
 * parent is off (a cycle or an unknown parent counts as off). Stored values
 * for undeclared keys and non-booleans are ignored. Frozen.
 */
export function effectivePreferences(
  declarations: readonly PreferenceDeclaration[] | undefined,
  stored?: Readonly<Record<string, unknown>>,
): PreferenceValues {
  const decls = (declarations ?? []).filter((d) => d && typeof d.key === "string");
  const byKey = new Map(decls.map((d) => [d.key, d]));
  const memo = new Map<string, boolean>();
  const valueOf = (key: string, seen: Set<string>): boolean => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    const d = byKey.get(key);
    if (!d || seen.has(key)) return false;
    seen.add(key);
    const s = own(stored, key);
    const mine = typeof s === "boolean" ? s : d.default === true;
    const v = mine && (d.dependsOn === undefined || valueOf(d.dependsOn, seen));
    memo.set(key, v);
    return v;
  };
  const out: Record<string, boolean> = {};
  for (const d of decls) Object.defineProperty(out, d.key, { value: valueOf(d.key, new Set()), enumerable: true });
  return Object.freeze(out);
}

/** What the preferences that are off switch off. `cards` includes every card whose source metric is gated. */
export interface ClosedGates {
  metrics: ReadonlySet<string>;
  widgets: ReadonlySet<string>;
  cards: ReadonlySet<string>;
}

/**
 * The gates in force for `values` (from `effectivePreferences`): the union of
 * the `gates` of every preference that is off. A target gated by several
 * preferences is closed while any of them is off.
 */
export function preferenceGates(
  manifest: Pick<ExtensionManifest, "preferences" | "timesliceMetrics">,
  values: PreferenceValues,
): ClosedGates {
  const metrics = new Set<string>();
  const widgets = new Set<string>();
  const cards = new Set<string>();
  for (const p of manifest.preferences ?? []) {
    if (own(values, p.key) !== false || !Array.isArray(p.gates)) continue;
    for (const g of p.gates) {
      if (!g || typeof g !== "object") continue;
      const v = g as Record<string, unknown>;
      if (typeof v.metric === "string") metrics.add(v.metric);
      if (typeof v.widget === "string") widgets.add(v.widget);
      if (typeof v.card === "string") cards.add(v.card);
    }
  }
  for (const c of manifest.timesliceMetrics ?? []) {
    if (c?.source && metrics.has(c.source.metric)) cards.add(c.key);
  }
  return { metrics, widgets, cards };
}

/**
 * A granted scope with the gated metrics taken out (only `health.hourly` has
 * metrics), or null when none is left: the engine then answers `no-data`
 * without reading anything. Every other capability's scope is returned as is.
 */
export function gateScope<C extends CapabilityId>(id: C, scope: CapabilityScope[C], gates: Pick<ClosedGates, "metrics">): CapabilityScope[C] | null {
  if (id !== "health.hourly" || gates.metrics.size === 0) return scope;
  const s = scope as CapabilityScope["health.hourly"];
  const metrics = s.metrics.filter((m) => !gates.metrics.has(m));
  if (metrics.length === 0) return null;
  return Object.freeze({ ...s, metrics }) as CapabilityScope[C];
}
