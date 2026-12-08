/**
 * Extension SDK contract, v1 (PRD docs/prd/extensions-open-library.md §3, §4).
 * Type-only: no app import, no native import. Extractable to a public repo.
 */
import type { ComponentType } from "react";

export const CONTRACT_VERSION = 1 as const;
/**
 * The contract's own version, which `engine.sdk` ranges are checked against.
 * 1.1.0 adds, without breaking 1.0.0: press actions, `detailWindow`,
 * `dayOffset`, `Swatch`, `t` and extra locales. An extension that uses any of
 * them declares `engine.sdk: "^1.1.0"`.
 * 1.2.0 adds, without breaking 1.1.0: the provider capabilities `auth.oauth`
 * and `network.fetch` (PRD §11.1), `CapabilityQuery.key`, `encrypted:
 * "keychain"` and the `EmptyReason`s `unavailable.reconnect` and
 * `unavailable.disabled`. An extension that declares a provider capability
 * declares `engine.sdk: "^1.2.0"`.
 * 1.3.0 adds, without breaking 1.2.0: typed and validated `timesliceMetrics`
 * (`TimesliceMetricDefinition`) with `detail`, `precision` and a
 * locale-dependent `unit`; `PreferenceDeclaration.gates`; the read-only
 * `preferences` prop; and, on the detail surface, `lastDays` counted back from
 * the detail day (`clampWindow`). An extension that uses `detail`,
 * `precision`, a `{ metric, imperial }` unit or `gates` declares
 * `engine.sdk: "^1.3.0"` (`packages/check` refuses a lower floor).
 */
export const SDK_VERSION = "1.3.0";

export type WidgetSize = "square" | "half" | "flow";
export type Platform = "ios" | "web" | "android";
export type CapabilityId =
  | "timeslice.context"
  | "health.hourly"
  | "location.segments"
  | "calendar.events"
  | "storage.kv"
  /** 1.2.0: sign in to one provider account (PRD §11.1). The token never reaches the extension. */
  | "auth.oauth"
  /** 1.2.0: declared HTTPS requests to that provider's hosts, made by the engine. */
  | "network.fetch";

export type HealthMetric =
  | "heartRate" | "steps" | "activeEnergy" | "sleep" | "workouts" | "mindfulMinutes"
  | "distanceWalkingRunning" | "distanceCycling" | "flightsClimbed" | "exerciseMinutes"
  | "standHours" | "restingHeartRate" | "heartRateVariability";
export type CalendarField = "time" | "title" | "calendarColor";
export type CapabilityWindow =
  | { kind: "fragment" }
  | { kind: "day" }
  | { kind: "lastDays"; max: number };

/** Where a query comes from. The engine picks the capability's window by surface. */
export type Surface = "widget" | "detail";

/**
 * `window` is what widgets see. `detailWindow`, when present, is what the
 * detail sheet sees instead; it must be at least as wide as `window`
 * (fragment < day < lastDays, then by `max`). Absent: the detail sheet sees
 * `window`, exactly as in 1.0.0.
 */
export type CapabilityScope = {
  "timeslice.context": Record<string, never>;
  "health.hourly": {
    metrics: HealthMetric[];
    window: Exclude<CapabilityWindow, { kind: "day" }>;
    detailWindow?: Exclude<CapabilityWindow, { kind: "day" }>;
  };
  "location.segments": {
    precision: "place" | "path";
    window: Exclude<CapabilityWindow, { kind: "day" }>;
    detailWindow?: Exclude<CapabilityWindow, { kind: "day" }>;
  };
  "calendar.events": { fields: CalendarField[]; window: CapabilityWindow; detailWindow?: CapabilityWindow };
  "storage.kv": { quotaKb: number };
  "auth.oauth": OAuthScope;
  "network.fetch": FetchScope;
};

/**
 * `auth.oauth` (1.2.0, PRD §11.1). At most one per extension (a capability is
 * declared once), never `optional`. The provider must be in the engine's
 * provider registry (`OAUTH_PROVIDERS` is its public part); an extension can
 * only name a provider, never add a host, a URL or a scope. The request's
 * `reason` is the text shown before "Connect".
 */
export interface OAuthScope {
  /** A provider id in the registry: "strava". */
  provider: string;
  /** A non-empty subset of the registry's read-only scopes for that provider. */
  scopes: string[];
  /** Always "S256": the engine always uses PKCE, even where the provider ignores it. */
  pkce: "S256";
  /** Must equal the registry's flow for the provider. */
  flow: OAuthFlow;
}
/** `broker`: token exchange and refresh go through Cadence's `extension-oauth` function; `direct`: at the provider. */
export type OAuthFlow = "broker" | "direct";
export type FetchMethod = "GET" | "POST";

/** One host an extension may reach, inside the registry entry of its provider. */
export interface FetchHostGrant {
  /** Exact lower-case DNS name; the engine always uses HTTPS. No scheme, port, path, IP address or wildcard. */
  host: string;
  /** Starts with "/". A request path must equal it or continue it at a "/" boundary ("/api/v3/" covers "/api/v3/athlete"). */
  pathPrefix: string;
  /** Non-empty, no repeats. */
  methods: FetchMethod[];
  /** POST bodies are parsed as GraphQL; a mutation or subscription is refused. Needs `methods: ["POST"]`. */
  graphql?: "query-only";
}

/**
 * `network.fetch` (1.2.0, PRD §11.1). Needs `auth.oauth` in the same
 * manifest, `platforms: ["ios"]`, and none of `health.hourly`,
 * `location.segments` or `calendar.events` (v1 ban, owner decision 15).
 */
export interface FetchScope {
  hosts: FetchHostGrant[];
  /** Integer 1..512: a larger response is dropped (the query answers `no-data`). */
  maxResponseKb: number;
  /** Integer 1..120: requests per extension per device per hour; past it, `no-data`. */
  perHour: number;
}

/**
 * `params` of a `network.fetch` query. The engine checks it against the
 * granted scope (`checkFetchRequest`), then makes the request itself.
 */
export interface FetchParams {
  host: string;
  /** Path only: no query string, no fragment, no "." or ".." segment. */
  path: string;
  method: FetchMethod;
  /** Becomes the query string. Strings, finite numbers and booleans only. */
  query?: Record<string, string | number | boolean>;
  /** POST only: plain JSON, sent as `application/json`. On a `query-only` host: `{ query, variables?, operationName? }`. */
  body?: unknown;
}

/**
 * What the engine returns for one `network.fetch` query, deep-frozen: the
 * final status and the parsed JSON body. Never headers, cookies, a redirect
 * target or a non-JSON body.
 */
export interface FetchResponse {
  status: number;
  json: unknown;
}

export interface CapabilityRequest<C extends CapabilityId = CapabilityId> {
  id: C;
  scope: CapabilityScope[C];
  /** <= 120 chars, shown verbatim on the consent screen. */
  reason: string;
  optional?: boolean;
}

/**
 * The query params the engine itself reads. Both narrow only; anything else in
 * `params` is ignored by the engine (the extension may still read it in `select`).
 */
export interface WindowParams {
  /**
   * `day` windows, detail sheet only: which local day, relative to the anchor
   * day (the day of `DetailContext.windowStartMs`). The engine truncates it to
   * an integer and clamps it to `[-(maxDays - 1), 0]`, where `maxDays` is the
   * capability's catalogue limit (`CAPABILITY_MAX_DAYS`, 7 for
   * `calendar.events`), so it never reaches a day after the anchor day and the
   * window never ends after now. Anything that is not a finite number is 0.
   * Ignored on the widget surface and for `fragment` and `lastDays` windows.
   */
  dayOffset?: number;
  /**
   * `lastDays` windows: show only the last `days` days (an integer, clamped to
   * `1..max`). On the widget surface the days end today (at now); on the
   * detail surface (1.3.0) they end on the anchor day, the local day of
   * `DetailContext.windowStartMs`, and are still cut at now.
   */
  days?: number;
}

export interface CapabilityQuery {
  capability: CapabilityId;
  /**
   * 1.2.0. Required for `network.fetch` (`FETCH_KEY`: 1..64 of letters,
   * digits, `.`, `_`, `-`): its result is `results["network.fetch"][key]`, so
   * one widget can make several requests. A repeated key: the first query
   * wins. Ignored for every other capability.
   */
  key?: string;
  /**
   * Narrowing only; the engine clamps to the granted scope (see
   * `WindowParams`). For `network.fetch`, a `FetchParams`.
   */
  params?: WindowParams & Record<string, unknown>;
}
/**
 * Ready data only; a capability with nothing to give is absent. For
 * `network.fetch`, a frozen record from each query's `key` to its
 * `FetchResponse`, holding only the keys that got one. `auth.oauth` is never
 * queried and never present.
 */
export type CapabilityResults = Partial<Record<Exclude<CapabilityId, "network.fetch">, unknown>> & {
  "network.fetch"?: Readonly<Record<string, FetchResponse>>;
};

/**
 * Why the engine has nothing for a widget or sheet (1.2.0 names the closed
 * set; 1.0.0 already sent most of them). When nothing a widget asked for came
 * back, the engine sets `{ status: "empty", reason }` with the first reason
 * that is not `no-data`, and never calls `select`. An extension renders it
 * with `ui.Empty reasonKey={reason}`; the engine owns the words.
 *
 * - `no-data`: nothing there, or the request was outside the grant (a probe
 *   learns nothing), or a provider request failed in transit (the token is kept).
 * - `unavailable.flag`, `.reviewBuild`, `.guest`: the build or account has it off.
 * - `unavailable.permission`: an OS permission is not granted, or (provider
 *   extensions) the account is not connected.
 * - `unavailable.reconnect` (1.2.0): the provider refused the refresh, or
 *   answered 401 after one; the token is deleted and the user must reconnect.
 * - `unavailable.disabled` (1.2.0): Cadence's kill switch turned the
 *   extension, or this version of it, off.
 */
export type EmptyReason =
  | "no-data"
  | "unavailable.flag"
  | "unavailable.reviewBuild"
  | "unavailable.guest"
  | "unavailable.permission"
  | "unavailable.reconnect"
  | "unavailable.disabled";

export type WidgetState<T> =
  | { status: "loading" }
  | { status: "empty"; reason: string }
  | { status: "error" }
  | { status: "ready"; data: T };

/** No activity name, no note text (PRD §3). */
export interface TimesliceWidgetContext {
  timesliceId: string;
  startMs: number;
  endMs: number;
  isCurrent: boolean;
  activityColor: string | null;
}
/**
 * Fixed for the life of one open detail sheet; `setParams` does not change it.
 * `windowStartMs`..`windowEndMs` is the fragment the sheet was opened from
 * (the hour before now when it has none), cut at now. Its local day is the
 * anchor day: `dayOffset` counts from it, and (1.3.0) a `lastDays`
 * `detailWindow` ends on it, so a sheet opened from last Tuesday sees the
 * days up to last Tuesday, not up to today.
 */
export interface DetailContext {
  timesliceId?: string;
  windowStartMs: number;
  windowEndMs: number;
  locale: string;
  timeZone: string;
}

export interface SdkFormat {
  number: (n: number, opts?: { unit?: string; digits?: number }) => string;
  time: (ms: number) => string;
  date: (ms: number) => string;
  duration: (ms: number) => string;
}

/** Colour is a token name, never a literal. */
export type ColorToken = "text" | "muted" | "accent" | "success" | "warning" | "danger" | "activity";
export type TextRole = "title" | "body" | "caption";
export type IssueCode = "data-unexpected" | "render-failed" | "unsupported-size" | "press-invalid";

/** Actions only the engine performs, with no extension code involved (1.0.0). */
export type EngineAction = "openSystemSettings" | "close";

/**
 * What a press does, as data (1.1.0). The engine validates it when it is
 * pressed (`resolvePress`) and then calls its own `openDetail` or `setParams`;
 * no extension function runs on a press. `params` must be plain JSON data
 * (objects, arrays, strings, finite numbers, booleans, null), at most
 * `PRESS_PARAMS_MAX_DEPTH` deep and `PRESS_PARAMS_MAX_CHARS` long as JSON.
 *
 * - `openDetail`: widget surface only, and only when the widget's manifest
 *   entry has `hasDetail: true`. Opens the extension's detail sheet with
 *   `params`.
 * - `setParams`: detail sheet only. Replaces the sheet's params with `params`
 *   (no merge); the engine re-runs `request`, re-resolves with the window
 *   re-clamped, then `select`.
 *
 * In sample mode every press is a no-op. A press that is malformed, or used on
 * the wrong surface, does nothing and the engine records `press-invalid`.
 */
export type PressAction<P = unknown> =
  | { action: "openDetail"; params?: P }
  | { action: "setParams"; params: P };

/**
 * A colour that came from capability data, such as a calendar's
 * `calendarColor`. Only `#rgb`, `#rrggbb` or `#rrggbbaa` is drawn (opaque);
 * anything else draws the `muted` token. Never CSS: see `normalizeSwatchColor`.
 */
export type DataColor = string;
export type SwatchValue = ColorToken | DataColor | null | undefined;

/**
 * The extension's own strings (1.1.0): `key` is a key of its `locales` tables,
 * without the `ext.<id>.` prefix. Resolved for the user's locale, then its
 * language, then `en`; a missing key returns the key. `{name}` placeholders
 * are replaced from `vars`; an unknown placeholder stays as written.
 */
export type SdkTranslate = (key: string, vars?: Record<string, string | number>) => string;

export type ButtonProps =
  | { label: string; action: EngineAction; onPress?: never; disabled?: boolean }
  | { label: string; onPress: PressAction; action?: never; disabled?: boolean };

/** Implemented natively by the engine; faked by `testing/fakeHost`. */
export interface SdkUi {
  /** With `onPress`, the whole card is one button (innermost press wins). */
  Card: ComponentType<{ children?: unknown; accessibilityLabel?: string; onPress?: PressAction }>;
  Stack: ComponentType<{ children?: unknown; direction?: "row" | "column"; gap?: 0 | 4 | 8 | 12 | 16 }>;
  Text: ComponentType<{ children?: unknown; role?: TextRole; color?: ColorToken }>;
  Stat: ComponentType<{ label: string; value: string; color?: ColorToken }>;
  StatRange: ComponentType<{ label: string; min: string; mean: string; max: string }>;
  /** `swatch` draws a small dot before the title, from data (1.1.0). */
  Row: ComponentType<{ title: string; detail?: string; color?: ColorToken; swatch?: SwatchValue }>;
  List: ComponentType<{ children?: unknown; limit?: number }>;
  Section: ComponentType<{ children?: unknown; title: string }>;
  Badge: ComponentType<{ label: string; color?: ColorToken }>;
  /** Runs an engine action, or a declarative press (1.1.0); never extension code. */
  Button: ComponentType<ButtonProps>;
  /** A fixed-size colour dot fed by data (1.1.0). Decorative unless labelled. */
  Swatch: ComponentType<{ color: SwatchValue; accessibilityLabel?: string }>;
  Bars: ComponentType<{ values: number[]; color?: ColorToken }>;
  Sparkline: ComponentType<{ values: number[]; color?: ColorToken }>;
  /** iOS only; a native view, so extension code cannot create one. */
  Map: ComponentType<{ points: { lat: number; lng: number }[] }>;
  Empty: ComponentType<{ reasonKey: string }>;
  reportIssue: (code: IssueCode) => void;
}

export interface ExtensionWidgetProps<T> {
  state: WidgetState<T>;
  size: WidgetSize;
  mode: "live" | "sample";
  ui: SdkUi;
  format: SdkFormat;
  /** The extension's own strings (1.1.0). */
  t: SdkTranslate;
  /**
   * The user's preference values (1.3.0), read-only. See `PreferenceValues`.
   * A 1.3.0 engine always passes it; it is optional in the type so code that
   * builds these props by hand (tests, a 1.2 host) still compiles. Read it as
   * `preferences?.key`.
   */
  preferences?: PreferenceValues;
  /**
   * Undefined unless the manifest says `hasDetail` and the mode is live. Kept
   * from 1.0.0; a user's tap reaches it only through a press
   * (`{ action: "openDetail" }` on `Card` or `Button`) or the card chrome.
   */
  openDetail?: (params?: unknown) => void;
}
export interface ExtensionWidget<T = unknown> {
  key: string;
  request: (ctx: TimesliceWidgetContext) => CapabilityQuery[];
  select: (results: CapabilityResults, ctx: TimesliceWidgetContext) => WidgetState<T>;
  fixtures: (seed: number, size: WidgetSize) => WidgetState<T>;
  Component: ComponentType<ExtensionWidgetProps<T>>;
}

export interface ExtensionDetailProps<T, P = unknown> {
  state: WidgetState<T>;
  params: P;
  /** Kept from 1.0.0; a user's tap reaches it through `{ action: "setParams" }`. */
  setParams: (next: P) => void;
  mode: "live" | "sample";
  ui: SdkUi;
  format: SdkFormat;
  /** The extension's own strings (1.1.0). */
  t: SdkTranslate;
  /**
   * The user's preference values (1.3.0), read-only. See `PreferenceValues`.
   * A 1.3.0 engine always passes it; it is optional in the type so code that
   * builds these props by hand (tests, a 1.2 host) still compiles. Read it as
   * `preferences?.key`.
   */
  preferences?: PreferenceValues;
  close: () => void;
}
export interface ExtensionDetailSheet<T = unknown, P = unknown> {
  key: string;
  request: (params: P, ctx: DetailContext) => CapabilityQuery[];
  select: (results: CapabilityResults, ctx: DetailContext, params: P) => WidgetState<T>;
  fixtures: (seed: number) => WidgetState<T>;
  Component: ComponentType<ExtensionDetailProps<T, P>>;
}

export interface WidgetManifestEntry {
  key: string;
  titleKey: string;
  descriptionKey: string;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
  requires: CapabilityId[];
  hasDetail?: boolean;
}
export interface PreferenceDeclaration {
  key: string;
  type: "boolean";
  default: boolean;
  labelKey: string;
  /** Another preference's key: while that one is off, this one is shown disabled and counts as off. */
  dependsOn?: string;
  /**
   * 1.3.0. What this preference switches off while it is off (see
   * `PreferenceGate`). Without `gates` a preference gates nothing: the engine
   * only stores it and hands it to components in `preferences`.
   */
  gates?: PreferenceGate[];
}

/**
 * One thing a preference switches off (1.3.0), named by exactly one key. While
 * the preference is off (its own value, or its `dependsOn` parent off):
 *
 * - `{ metric }`: a metric of the declared `health.hourly` scope. The engine
 *   leaves it out of every `health.hourly` query, on every surface (widgets,
 *   Tier 1 cards, the detail sheet), as if the scope did not list it; with no
 *   metric left the query answers `no-data`. Every Tier 1 card whose
 *   `source.metric` is that metric is hidden too.
 * - `{ widget }`: a key of `widgets`. The widget is absent, as when a
 *   required capability is not granted.
 * - `{ card }`: a key of `timesliceMetrics`. The Tier 1 card is absent.
 *
 * Hidden means absent from the sheet and from edit mode's catalogue, not an
 * empty state. `packages/check` refuses a target the manifest does not
 * declare. Rules: `effectivePreferences`, `preferenceGates`, `gateScope`.
 */
export type PreferenceGate = { metric: HealthMetric } | { widget: string } | { card: string };

/**
 * What components receive as `preferences` (1.3.0): every declared preference
 * key, mapped to its effective value (the stored value, else the default; off
 * while its `dependsOn` parent is off). Frozen. Undeclared keys are absent.
 * Changing a value is the engine's settings screen's job, never a component's.
 */
export type PreferenceValues = Readonly<Record<string, boolean>>;

/* ---------- Tier 1: timesliceMetrics (1.3.0 types and rules) ---------- */

/**
 * PRD timeslice-sheet-widgets.md §6: kind decides the legal aggregates and
 * renderers (`METRIC_LEGALITY`). `state` and `events`, and the
 * `distribution` and `event-list` renderers, have no capability that
 * supplies them in v1, so a manifest cannot declare them yet.
 */
export type MetricKind = "count" | "quantity" | "duration" | "level" | "range";
export type MetricAggregate = "sum" | "count" | "latest" | "mean" | "min" | "max";
export type MetricRenderer = "stat" | "stat-range";
/** The closed unit list (`METRIC_UNITS`). The app writes the unit; an extension cannot add one. */
export type MetricUnit = "steps" | "bpm" | "kcal" | "min" | "h" | "ms" | "km" | "mi" | "m" | "ft" | "floors" | "%";
/**
 * A unit that depends on the user's measurement system (1.3.0): the engine
 * draws `imperial` where the device's measurement system is `us` or `uk`,
 * else `metric` (`pickUnit`). Only the pairs in `UNIT_PAIRS`
 * (`km`/`mi`, `m`/`ft`). The engine converts `health.hourly` distance rows by
 * the same switch, so the label always matches the number.
 */
export interface LocalizedUnit {
  metric: MetricUnit;
  imperial: MetricUnit;
}
/** The device's measurement system, as the app reads it (expo-localization's `measurementSystem`). */
export type MeasurementSystem = "metric" | "us" | "uk";

/** `half-up` rounds .5 away from zero; `half-even` to the even digit; `floor`/`ceil` towards -∞/+∞; `trunc` towards zero. */
export type MetricRounding = "half-up" | "half-even" | "floor" | "ceil" | "trunc";
/**
 * How a Tier 1 card writes its number (1.3.0), applied by `roundMetric` to
 * the value and, for `stat-range`, to min and max as well. Absent: 0
 * decimals, `half-up` ("72", never "72.4").
 */
export interface MetricPrecision {
  /** Integer 0..3: digits after the decimal point, always shown ("2.0 km"). */
  decimals: number;
  /** Integer 0..3, used instead of `decimals` when the rounded magnitude is below 1 ("0.04 km"). */
  decimalsBelowOne?: number;
  /** Default `half-up`. */
  rounding?: MetricRounding;
}

/**
 * A Tier 1 card that opens the extension's detail sheet when tapped (1.3.0).
 * Needs `manifest.detailSheet`. `params` is plain JSON within the press
 * limits (`PRESS_PARAMS_MAX_DEPTH`, `PRESS_PARAMS_MAX_CHARS`); the engine
 * opens the sheet exactly as for `{ action: "openDetail", params }` from a
 * Tier 2 widget (`metricPress`, then `resolvePress`). Without `detail` a tap
 * on the card does nothing.
 */
export interface MetricDetail {
  params?: unknown;
}

/**
 * Where a card's number comes from: a metric of a capability the manifest
 * declares. v1: only `health.hourly`, and only one of its declared `metrics`.
 * The engine resolves it like any query (grant, clamps, preference gates).
 */
export interface MetricCapabilitySource {
  type: "capability";
  id: "health.hourly";
  metric: HealthMetric;
}

/**
 * A Tier 1 card (PRD timeslice-sheet-widgets.md §6): declared in the
 * manifest, drawn by the app's renderer families, no extension code.
 * The widget id is `ext.<extensionId>.<key>`, so a key may not repeat a
 * `widgets` key. `packages/check` enforces every comment below.
 */
export interface TimesliceMetricDefinition {
  /** Unique among `timesliceMetrics` and `widgets` (`METRIC_KEY`). */
  key: string;
  /** 1..24 characters (`METRIC_LABEL_MAX`), English. */
  label: string;
  /** One line, 1..120 characters, for edit mode and the catalogue. */
  description: string;
  kind: MetricKind;
  unit?: MetricUnit | LocalizedUnit;
  source: MetricCapabilitySource;
  aggregate: MetricAggregate;
  renderer: MetricRenderer;
  /** Non-empty, no repeats. */
  sizes: WidgetSize[];
  /** A key from the app's icon allow-list. */
  icon: string;
  goodDirection?: "up" | "down" | "neutral";
  /** 1.3.0. Absent: 0 decimals, `half-up`. */
  precision?: MetricPrecision;
  /** 1.3.0. A tap opens `detailSheet` with these params. */
  detail?: MetricDetail;
}

/**
 * PRD extension-packages.md §2. v1: every item is device-only. 1.2.0: a
 * provider extension declares its token as one item with `store:
 * "device-keychain"` and `encrypted: "keychain"` (PRD §11.1).
 */
export interface CollectedItem {
  key: string;
  plain: string;
  fields: string[];
  store: "device-sqlite" | "device-memory" | "device-keychain" | "supabase" | "supabase-vault";
  encrypted: "file-protection" | "cdv2" | "vault" | "keychain" | "none";
  sync: "device-only" | "server";
  backup: "excluded" | "included" | "n/a";
  retention: { kind: "until-deleted" } | { kind: "rolling"; hours: number } | { kind: "not-stored" };
  deletable: boolean;
  exportable: boolean;
  appPrivacy: string[];
}
export interface DataDeclaration {
  items: CollectedItem[];
}

export interface ExtensionManifest {
  contractVersion: typeof CONTRACT_VERSION;
  id: string;
  name: string;
  summary: string;
  icon: string;
  version: string;
  author: { name: string; kind: "cadence" | "community"; url?: string };
  engine: { sdk: string };
  platforms: Platform[];
  flag?: string;
  capabilities: CapabilityRequest[];
  preferences?: PreferenceDeclaration[];
  widgets: WidgetManifestEntry[];
  detailSheet?: { key: string };
  /** #1653 Tier 1 cards, drawn by the app (typed and checked since 1.3.0). */
  timesliceMetrics?: TimesliceMetricDefinition[];
  data: DataDeclaration;
  /**
   * `en` is required and is the fallback. Other tables (1.1.0) are keyed by a
   * BCP 47 tag ("fr", "pt-BR") and may hold only keys that `en` has.
   */
  locales: { en: Record<string, string>; [locale: string]: Record<string, string> };
}

export interface ExtensionDefinition {
  manifest: ExtensionManifest;
  widgets: ExtensionWidget<any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  detailSheet?: ExtensionDetailSheet<any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
