/**
 * SDK 1.4.0 rules as pure functions: the `Map` primitive's props
 * (`normalizeMapProps`, `mapFit`), distances in the user's measurement
 * system (`distanceParts`, `formatDistance`) and the `location.segments`
 * fields (`LOCATION_FIELDS`). The engine and `@cadence-day/extensions-testing`
 * both call these, so an extension's tests see what the app does. No I/O and
 * no clock.
 */
import type {
  ColorToken, LocationField, MapFit, MapPoint, MapProps, MeasurementSystem, MetricUnit, SdkFormat, SwatchValue,
} from "./types.js";
import { normalizeSwatchColor } from "./rules.js";
import { pickUnit, roundTo, usesImperialUnits } from "./tier1.js";

/* ---------- location.segments fields ---------- */

/** The fields a `location.segments` scope may declare (1.4.0), in a fixed order. */
export const LOCATION_FIELDS = ["radius", "distance", "activity", "segmentTimes"] as const satisfies readonly LocationField[];

/* ---------- Map ---------- */

/**
 * The `Map` caps, equal to the engine's `location.segments` caps so one query's
 * rows always fit: 24 markers and 24 routes (`MAX_LOCATION_SEGMENTS`), 100
 * points a route (`MAX_PATH_POINTS`). Past them the engine keeps the first
 * markers and routes and spreads a route's points evenly, first and last kept.
 */
export const MAP_LIMITS = { markers: 24, routes: 24, routePoints: 100 } as const;
/** The smallest span the camera frames, in metres: a tight stay is not zoomed to the pavement (today's thumbnail floor). */
export const MAP_MIN_SPAN_M = 300;
export const MAP_FITS = ["all", "markers", "routes"] as const satisfies readonly MapFit[];

/** What the engine draws a map colour as: a token, or an opaque `#rrggbb`. */
export type MapColor = ColorToken | `#${string}`;
export interface NormalizedMarker extends MapPoint {
  /** Metres, > 0; null when absent or not a positive finite number. */
  radiusM: number | null;
  color: MapColor;
}
export interface NormalizedRoute {
  /** At least 2, at most `MAP_LIMITS.routePoints`. */
  points: MapPoint[];
  color: MapColor;
}
/** What the engine renders, after `normalizeMapProps`. Frozen. */
export interface NormalizedMap {
  markers: NormalizedMarker[];
  routes: NormalizedRoute[];
  interactive: boolean;
  fit: MapFit;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A drawable `{ lat, lng }` copy, or null (not finite, or off the globe). */
function point(v: unknown): MapPoint | null {
  if (!v || typeof v !== "object") return null;
  const { lat, lng } = v as Record<string, unknown>;
  if (!finite(lat) || !finite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return Object.freeze({ lat, lng });
}

/** At most `max` points, evenly spread, first and last kept (the engine's `cappedPath`). */
function spread<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max) return [...items];
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]!);
}

/** A colour as `Swatch` normalises it; absent or undrawable draws the `activity` token (the fragment's activity colour). */
export const normalizeMapColor = (c: SwatchValue | unknown): MapColor => normalizeSwatchColor(c) ?? "activity";

function routeOf(points: unknown, color: unknown): NormalizedRoute | null {
  const pts = (Array.isArray(points) ? points : []).map(point).filter((p): p is MapPoint => p !== null);
  if (pts.length < 2) return null;
  return Object.freeze({ points: Object.freeze(spread(pts, MAP_LIMITS.routePoints)) as MapPoint[], color: normalizeMapColor(color) });
}

/**
 * The `Map` props as the engine draws them: points off the globe or not
 * finite dropped, a route left with fewer than 2 points dropped, the caps
 * applied (`MAP_LIMITS`), colours normalised (`normalizeMapColor`),
 * `interactive` true unless it is `false`, `fit` "all" unless it is one of
 * `MAP_FITS`. 1.0.0's `points`, used only when neither `markers` nor `routes`
 * is given: one point is a marker, two or more one route.
 */
export function normalizeMapProps(props: MapProps | unknown): NormalizedMap {
  const p = (props && typeof props === "object" ? props : {}) as Record<string, unknown>;
  let markers: NormalizedMarker[] = [];
  let routes: NormalizedRoute[] = [];
  if (p.markers === undefined && p.routes === undefined) {
    const legacy = (Array.isArray(p.points) ? p.points : []).map(point).filter((x): x is MapPoint => x !== null);
    if (legacy.length === 1) markers = [Object.freeze({ ...legacy[0]!, radiusM: null, color: normalizeMapColor(undefined) })];
    else if (legacy.length > 1) routes = [routeOf(legacy, undefined)!];
  } else {
    for (const m of Array.isArray(p.markers) ? p.markers : []) {
      if (markers.length >= MAP_LIMITS.markers) break;
      const at = point(m);
      if (!at) continue;
      const r = (m as Record<string, unknown>).radiusM;
      markers.push(Object.freeze({ ...at, radiusM: finite(r) && r > 0 ? r : null, color: normalizeMapColor((m as Record<string, unknown>).color) }));
    }
    for (const r of Array.isArray(p.routes) ? p.routes : []) {
      if (routes.length >= MAP_LIMITS.routes) break;
      if (!r || typeof r !== "object") continue;
      const route = routeOf((r as Record<string, unknown>).points, (r as Record<string, unknown>).color);
      if (route) routes.push(route);
    }
  }
  return Object.freeze({
    markers: Object.freeze(markers) as NormalizedMarker[],
    routes: Object.freeze(routes) as NormalizedRoute[],
    interactive: p.interactive !== false,
    fit: (MAP_FITS as readonly unknown[]).includes(p.fit) ? (p.fit as MapFit) : "all",
  });
}

const METERS_PER_DEGREE_LAT = 111_320;
const metersPerDegreeLng = (lat: number) => Math.max(1, METERS_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180));

/** The region the camera frames, before the engine's padding and zoom for its viewport. */
export interface MapRegion {
  center: MapPoint;
  /** The larger of the north-south and east-west extent, in metres; at least `MAP_MIN_SPAN_M`. */
  spanM: number;
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * What the camera frames for a normalised map (today's `cameraForMapData`,
 * with radii counted where they are): the `fit` set (markers, routes, or
 * both; everything when that set is empty), each marker grown by its
 * `radiusM`, then at least `MAP_MIN_SPAN_M` across. Null when there is
 * nothing to draw.
 */
export function mapFit(map: NormalizedMap): MapRegion | null {
  const pick = (fit: MapFit) => ({
    markers: fit === "routes" ? [] : map.markers,
    routes: fit === "markers" ? [] : map.routes,
  });
  let set = pick(map.fit);
  if (set.markers.length === 0 && set.routes.length === 0) set = pick("all");
  if (set.markers.length === 0 && set.routes.length === 0) return null;
  let [south, north, west, east] = [Infinity, -Infinity, Infinity, -Infinity];
  const grow = (lat: number, lng: number, radiusM: number) => {
    const dLat = radiusM / METERS_PER_DEGREE_LAT;
    const dLng = radiusM / metersPerDegreeLng(lat);
    south = Math.min(south, lat - dLat);
    north = Math.max(north, lat + dLat);
    west = Math.min(west, lng - dLng);
    east = Math.max(east, lng + dLng);
  };
  for (const m of set.markers) grow(m.lat, m.lng, m.radiusM ?? 0);
  for (const r of set.routes) for (const q of r.points) grow(q.lat, q.lng, 0);
  south = Math.max(-90, south);
  north = Math.min(90, north);
  const center = { lat: (south + north) / 2, lng: (west + east) / 2 };
  const spanM = Math.max((north - south) * METERS_PER_DEGREE_LAT, (east - west) * metersPerDegreeLng(center.lat), MAP_MIN_SPAN_M);
  return Object.freeze({ center: Object.freeze(center), spanM, south, west, north, east });
}

/* ---------- distance ---------- */

const METERS_PER_FOOT = 0.3048;
const METERS_PER_MILE = 1609.344;

/** How one distance is written: the value to hand to `format.number` with `digits`, and its unit. */
export interface DistanceParts {
  value: number;
  digits: number;
  unit: MetricUnit;
}

/**
 * A distance in metres as the engine writes it, by the same switch as
 * `pickUnit` (`us` and `uk` imperial, anything else metric) and the same
 * unit pairs (`m`/`ft`, `km`/`mi`):
 *
 * - metric: below 1 km in whole metres ("850 m"); below 10 km with one
 *   decimal ("3.2 km"); else whole kilometres ("12 km");
 * - imperial: below 0.1 mi in whole feet ("420 ft"); below 10 mi with one
 *   decimal ("2.0 mi"); else whole miles.
 *
 * Rounded `half-up` (`roundTo`); a value that rounds up to the next unit is
 * written in it ("1.0 km", never "1000 m"). Null for a negative or
 * non-finite value.
 */
export function distanceParts(meters: unknown, system: MeasurementSystem | string | null | undefined): DistanceParts | null {
  if (!finite(meters) || meters < 0) return null;
  const small = pickUnit({ metric: "m", imperial: "ft" }, system)!;
  const large = pickUnit({ metric: "km", imperial: "mi" }, system)!;
  const imperial = usesImperialUnits(system);
  const inLarge = meters / (imperial ? METERS_PER_MILE : 1000);
  const smallValue = roundTo(meters / (imperial ? METERS_PER_FOOT : 1), 0);
  const useSmall = imperial ? inLarge < 0.1 : smallValue < 1000;
  if (useSmall) return { value: smallValue, digits: 0, unit: small };
  const oneDecimal = roundTo(inLarge, 1);
  return oneDecimal < 10 ? { value: oneDecimal, digits: 1, unit: large } : { value: roundTo(inLarge, 0), digits: 0, unit: large };
}

/** `format.distance` as the engine builds it from its own `format.number`: `distanceParts`, then `number`. */
export function formatDistance(meters: unknown, system: MeasurementSystem | string | null | undefined, number: SdkFormat["number"]): string {
  const p = distanceParts(meters, system);
  return p ? number(p.value, { digits: p.digits, unit: p.unit }) : "";
}
