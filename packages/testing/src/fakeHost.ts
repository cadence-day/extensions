/**
 * A fake engine host for extension tests (PRD §2, §3, §4, §11): resolves only
 * declared and granted capabilities, clamps windows and projects source rows
 * the way the engine does, supplies `ui`, `format` and `t`, renders widgets
 * and the detail sheet, and carries out presses (`openDetail`, `setParams`)
 * through the same rules as the engine (`resolvePress`, `clampWindow`). Since
 * SDK 1.2.0 it also plays a provider account for `auth.oauth` and
 * `network.fetch` (connected, disconnected, needing a reconnect), attaches a
 * fake token the extension never sees, and answers the kill switch. Since
 * SDK 1.3.0 it applies preferences (`gates`: hidden widgets and cards, gated
 * metrics left out of queries; the read-only `preferences` prop) and presses
 * and formats Tier 1 cards (`metricCards`, `pressMetric`, `formatMetric`).
 * Since SDK 1.4.0 it projects the declared `location.segments` fields and
 * the `activityId` filter, keeps the newest 24 segments like the engine,
 * passes `format.distance` and `measurementSystem`, and records
 * `openFullscreenMap` presses (`mapOpens`). Since SDK 1.5.0 it carries out
 * `openLink` presses against the granted `links.open` hosts (`linkOpens`;
 * anything outside them is ignored, as in the engine) and shows what the
 * gallery reads from the manifest (`about`: author, email, reference; never a
 * certification, which only the app grants). Since SDK 1.6.0 it runs a
 * widget's or sheet's `followUp`, and a 401 after a refresh that worked is a
 * refused permission (`no-data`), not a lost sign-in. No app import and no
 * react-native.
 */
import { createElement, type ComponentType, type ReactElement } from "react";
import {
  CAPABILITY_MAX_DAYS, acceptFetchResponse, checkFetchRequest, checkFollowUp, clampWindow, createTranslator, effectivePreferences, formatDistance,
  gateScope, isFetchKey, metricPress, pickUnit, preferenceGates, resolvePress, roundMetric, startOfLocalDay, windowFor,
  type CapabilityId, type CapabilityQuery, type CapabilityResults, type CapabilityScope, type CapabilityWindow, type ClosedGates,
  type DetailContext, type EmptyReason, type ExtensionAuthor, type ExtensionDefinition, type LinkHostGrant, type FetchRequest, type FetchResponse, type FullscreenMapParams, type IssueCode,
  type MeasurementSystem, type PreferenceValues, type PressOutcome, type SdkFormat, type SdkTranslate, type SdkUi, type Span,
  type Surface, type TimesliceMetricDefinition, type TimesliceWidgetContext, type WidgetSize, type WidgetState,
} from "@cadence-day/extensions-sdk";
import {
  projectCalendarEvents, projectHealthHours, projectLocationSegments,
  type FakeCalendarEvent, type FakeHealthRow, type FakeLocationSegment,
} from "./fakeEngine.js";

export const UI_NAMES = [
  "Card", "Stack", "Text", "Stat", "StatRange", "Row", "List", "Section", "Badge", "Button", "Bars", "Sparkline", "Map",
  "Empty", "Swatch",
] as const;

const fakeNumber: SdkFormat["number"] = (n, o) => `${n.toFixed(o?.digits ?? 0)}${o?.unit ? ` ${o.unit}` : ""}`;

/** The fake host's `format` for a measurement system (SDK 1.4.0 `distance`: `formatDistance` over `number`, as the engine builds it). */
export function createFakeFormat(measurementSystem: MeasurementSystem = "metric"): SdkFormat {
  return Object.freeze({
    number: fakeNumber,
    time: (ms: number) => new Date(ms).toISOString().slice(11, 16),
    date: (ms: number) => new Date(ms).toISOString().slice(0, 10),
    duration: (ms: number) => `${Math.round(ms / 60000)} min`,
    distance: (meters: number) => formatDistance(meters, measurementSystem, fakeNumber),
  });
}
/** The metric `format` (the host's default). */
export const fakeFormat: SdkFormat = createFakeFormat("metric");

const HOUR_MS = 3_600_000;
/** What the engine sets when nothing a widget or sheet asked for came back (it then never calls `select`). */
export const NO_DATA: WidgetState<never> = Object.freeze({ status: "empty", reason: "no-data" });
/** What the engine sets when the kill switch lists the extension: before any request, `select` never called. */
export const DISABLED: WidgetState<never> = Object.freeze({ status: "empty", reason: "unavailable.disabled" });

/** What the engine's sources hold. Projected like the engine: window, all-day, fields, caps. */
export interface FakeSources {
  calendarEvents?: FakeCalendarEvent[];
  healthHours?: FakeHealthRow[];
  locationSegments?: FakeLocationSegment[];
  kv?: Record<string, string>;
}

/** The provider account's state, as the engine's Keychain and settings entry hold it (PRD §11.2). */
export type FakeConnection = "connected" | "disconnected" | "reconnect";

/** A request the engine made to the provider: the extension's request plus the header only the engine adds. */
export interface FakeProviderRequest extends FetchRequest {
  /** `Bearer <token>`: the token an extension never sees in props, results or state. */
  authorization: string;
}

/**
 * The provider's answer. `json` is sent as the body (`text` wins when both
 * are given, for a non-JSON body). A 3xx is a redirect, which the engine
 * refuses. "network-error" and "timeout" keep the token and answer `no-data`.
 */
export type FakeProviderReply = { status: number; json?: unknown; text?: string } | "network-error" | "timeout";

export interface FakeProviderOptions {
  /** Default "connected". */
  connection?: FakeConnection;
  /** Answers every request the engine makes. Default: `{ status: 404, json: {} }`. */
  respond?: (req: Readonly<FakeProviderRequest>) => FakeProviderReply;
  /**
   * What the refresh after a 401 does: "ok" (default; the token rotates and
   * the request is retried once) or "invalid_grant" (the token is deleted:
   * `reconnect`). A 401 after a refresh that worked is a refused permission:
   * `no-data`, the token is kept, and its next 401s are not refreshed.
   */
  refresh?: "ok" | "invalid_grant";
}

/** The access token the fake provider account starts with. A refresh appends `.r<n>`. */
export const FAKE_ACCESS_TOKEN = "fake-oauth-access-token";

export interface FakeHostOptions {
  /** Defaults to every non-optional declared capability. */
  granted?: CapabilityId[];
  /**
   * Results per capability, returned as given (a deep copy): no window and no
   * projection. Kept from 0.1; prefer `sources`. Wins over `sources` for the
   * capabilities it names.
   */
  data?: CapabilityResults;
  /** Source rows, resolved like the engine for each query's surface and window. */
  sources?: FakeSources;
  /** The clock, in ms. Default: `Date.now()` when the host is created. */
  now?: number;
  /** For `t` and `DetailContext.locale`. Default "en". */
  locale?: string;
  timeZone?: string;
  /** The kill switch (`extension-status`, PRD §12.2): everything answers `unavailable.disabled` before any request. */
  disabled?: boolean;
  /** The provider account behind `auth.oauth` and `network.fetch` (SDK 1.2.0). */
  provider?: FakeProviderOptions;
  /**
   * The user's stored preference values (SDK 1.3.0), as the settings store
   * holds them. Missing keys take the manifest default. Change them later
   * with `setPreference`.
   */
  preferences?: Record<string, boolean>;
  /**
   * The device's measurement system, for a card's `{ metric, imperial }` unit
   * (SDK 1.3.0), `format.distance` and the `measurementSystem` prop (1.4.0).
   * Default "metric".
   */
  measurementSystem?: MeasurementSystem;
}

/** One `openFullscreenMap` the engine carried out (SDK 1.4.0): it pushed its fullscreen map route with these. */
export interface FakeMapOpen {
  surface: Surface;
  /** The anchor day's local midnight: the fragment's day (widget) or `DetailContext.windowStartMs`'s day (detail). */
  anchorDayMs: number;
  /** As `checkFullscreenMapParams` normalised them. */
  params: FullscreenMapParams;
  /** The local day the map frames: `startOfLocalDay(anchor, params.dayOffset ?? 0)`. */
  dayStartMs: number;
}

/** One `openLink` the engine carried out (SDK 1.5.0): it opened `url` in its in-app browser. */
export interface FakeLinkOpen {
  surface: Surface;
  /** As `checkLinkUrl` accepted it: https, a declared host, inside its prefix, no query or fragment. */
  url: string;
}

/**
 * What the gallery's detail screen reads from the manifest (SDK 1.5.0):
 * "By <author.name>", the author's email, and the "Reference" link. Whether
 * Cadence certified the extension is not here: the app records it, never the
 * manifest.
 */
export interface FakeAbout {
  id: string;
  name: string;
  summary: string;
  author: Readonly<ExtensionAuthor>;
  /** A link only: it grants no network access. */
  reference: string | null;
}

export interface ResolveAt {
  surface?: Surface;
  /** The fragment (widget) or the detail context's window. Default: the hour before `now`. */
  anchor?: Span;
  /** For `timeslice.context`. */
  timeslice?: TimesliceWidgetContext | null;
}

/** One open detail sheet, driven the way the engine drives it. */
export interface FakeDetail {
  readonly context: DetailContext;
  readonly mode: "live" | "sample";
  /** Current params (the opening params, then each `setParams`). */
  readonly params: unknown;
  /** Every params value the sheet has had, opening params first. */
  readonly history: readonly unknown[];
  /** What the last resolve asked the engine for, after the declared-capability cut; a follow-up's queries last. */
  readonly queries: readonly CapabilityQuery[];
  readonly state: WidgetState<unknown>;
  readonly closed: boolean;
  /** The element the engine mounts for the current state. Re-call after a change. */
  element(): ReactElement;
  /** The component's `setParams`: replace params and re-resolve (no-op in sample mode). */
  setParams(next: unknown): void;
  /** A press inside the sheet (`Button`/`Card` `onPress`). */
  press(action: unknown): PressOutcome;
  close(): void;
}

export interface PressResult {
  outcome: PressOutcome;
  /** The sheet a widget press opened. */
  detail?: FakeDetail;
}

const isWidgetState = (s: unknown): s is WidgetState<unknown> =>
  !!s && typeof s === "object" && ["loading", "empty", "error", "ready"].includes((s as { status?: string }).status ?? "") &&
  ((s as { status: string }).status !== "empty" || typeof (s as { reason?: unknown }).reason === "string");

type Windowed = "calendar.events" | "health.hourly" | "location.segments";

export function createFakeHost(def: ExtensionDefinition, opts: FakeHostOptions = {}) {
  const { manifest } = def;
  const declared = manifest.capabilities;
  const declaredIds = new Set<CapabilityId>(declared.map((c) => c.id));
  const granted = new Set<CapabilityId>(opts.granted ?? declared.filter((c) => !c.optional).map((c) => c.id));
  const now = opts.now ?? Date.now();
  const locale = opts.locale ?? "en";
  const t: SdkTranslate = createTranslator(manifest.locales, locale);
  const issues: IssueCode[] = [];
  const report = (code: IssueCode) => void issues.push(code);
  const ui = Object.fromEntries(
    UI_NAMES.map((n) => [n, ((props: Record<string, unknown>) => createElement(`sdk-${n}`, props)) as ComponentType<never>]),
  ) as unknown as SdkUi;
  ui.reportIssue = report;
  /** Every detail sheet opened, in order. */
  const details: FakeDetail[] = [];
  const measurementSystem: MeasurementSystem = opts.measurementSystem ?? "metric";
  const format = createFakeFormat(measurementSystem);
  /** Every fullscreen map the engine pushed (SDK 1.4.0), in order. */
  const mapOpens: FakeMapOpen[] = [];
  /** `openFullscreenMap` is allowed: location.segments declared and granted (the fake engine has the map). */
  const hasMap = declaredIds.has("location.segments") && granted.has("location.segments");
  /** Every link the engine opened (SDK 1.5.0), in order. */
  const linkOpens: FakeLinkOpen[] = [];
  /** The `links.open` hosts, when declared and granted (SDK 1.5.0); otherwise every `openLink` is ignored. */
  const links: readonly LinkHostGrant[] | undefined = declaredIds.has("links.open") && granted.has("links.open")
    ? (declared.find((c) => c.id === "links.open")?.scope as CapabilityScope["links.open"] | undefined)?.hosts
    : undefined;
  const openLink = (surface: Surface, url: string) => void linkOpens.push(Object.freeze({ surface, url }));
  const openMap = (surface: Surface, anchorMs: number, params: FullscreenMapParams) => {
    const anchorDayMs = startOfLocalDay(anchorMs);
    mapOpens.push(Object.freeze({ surface, anchorDayMs, params, dayStartMs: startOfLocalDay(anchorMs, params.dayOffset ?? 0) }));
  };

  /* ---------- preferences (SDK 1.3.0) ---------- */
  const stored: Record<string, boolean> = { ...(opts.preferences ?? {}) };
  let preferences: PreferenceValues = effectivePreferences(manifest.preferences, stored);
  let gates: ClosedGates = preferenceGates(manifest, preferences);

  /** The declared scope, with the gated metrics taken out (null: nothing left to read). */
  const scopeOf = <C extends CapabilityId>(id: C): CapabilityScope[C] | null | undefined => {
    const scope = declared.find((c) => c.id === id)?.scope as CapabilityScope[C] | undefined;
    return scope === undefined ? undefined : gateScope(id, scope, gates);
  };

  type Outcome = { ok: true; value: unknown } | { ok: false; reason: EmptyReason };
  const EMPTY: Outcome = { ok: false, reason: "no-data" };
  const ready = (value: unknown): Outcome => (value === undefined ? EMPTY : { ok: true, value });

  /* ---------- the provider account (SDK 1.2.0) ---------- */
  const providerOpts = opts.provider ?? {};
  let connection: FakeConnection = providerOpts.connection ?? "connected";
  let token = FAKE_ACCESS_TOKEN;
  let refreshes = 0;
  /** The token the provider refused right after giving it. The engine forgets this after 15 minutes; `now` is fixed here. */
  let refusedToken: string | null = null;
  /** Every request sent; its length is also the hour's budget used (`now` is fixed, so one hour). */
  const requests: FakeProviderRequest[] = [];
  let budgetUsed = 0;

  function send(req: Readonly<FetchRequest>): FakeProviderReply {
    const r = Object.freeze({ ...req, authorization: `Bearer ${token}` });
    requests.push(r);
    return (providerOpts.respond ?? (() => ({ status: 404, json: {} })))(r);
  }

  /**
   * PRD §11.2 steps 7 to 9, in order: check the request against the grant;
   * check the hour's budget; read the Keychain (not connected:
   * `unavailable.permission`; needs a reconnect: `unavailable.reconnect`);
   * send with the token; on a 401 one refresh and one retry; an
   * `invalid_grant` refresh deletes the token; a 401 after a refresh that
   * worked is a refused permission, so the token is kept. One query uses one
   * unit of `perHour`, the retry included.
   */
  function fetchOne(q: CapabilityQuery): Outcome {
    const scope = scopeOf("network.fetch");
    if (!scope) return EMPTY;
    const req = checkFetchRequest(scope, q.params);
    if (!req) return EMPTY;
    if (budgetUsed >= scope.perHour) return EMPTY;
    if (!granted.has("auth.oauth") || !declaredIds.has("auth.oauth") || connection === "disconnected") {
      return { ok: false, reason: "unavailable.permission" };
    }
    if (connection === "reconnect") return { ok: false, reason: "unavailable.reconnect" };
    budgetUsed++;
    let reply = send(req);
    if (typeof reply === "object" && reply.status === 401) {
      if (refusedToken === token) return EMPTY;
      if (providerOpts.refresh === "invalid_grant") {
        connection = "reconnect";
        return { ok: false, reason: "unavailable.reconnect" };
      }
      refreshes++;
      token = `${FAKE_ACCESS_TOKEN}.r${refreshes}`;
      reply = send(req);
      if (typeof reply === "object" && reply.status === 401) {
        refusedToken = token;
        return EMPTY;
      }
    }
    if (typeof reply !== "object") return EMPTY; // network error or timeout: the token is kept
    const body = reply.text !== undefined ? reply.text : reply.json !== undefined ? JSON.stringify(reply.json) : null;
    const res: FetchResponse | null = acceptFetchResponse(reply.status, body, scope.maxResponseKb);
    return res ? { ok: true, value: res } : EMPTY;
  }

  function resolveOne(q: CapabilityQuery, at: Required<Pick<ResolveAt, "surface" | "anchor">> & ResolveAt): Outcome {
    const id = q.capability;
    if (!granted.has(id) || !declaredIds.has(id)) return EMPTY;
    if (opts.disabled) return { ok: false, reason: "unavailable.disabled" };
    if (opts.data && id in opts.data) return ready(structuredClone((opts.data as Record<string, unknown>)[id]));
    if (id === "network.fetch") return fetchOne(q);
    if (id === "auth.oauth" || id === "links.open") return EMPTY; // never queried: the token stays in the engine; links are presses
    const src = opts.sources;
    if (!src) return EMPTY;
    if (id === "timeslice.context") {
      const c = at.timeslice;
      return ready(c ? Object.freeze({ timesliceId: c.timesliceId, startMs: c.startMs, endMs: Math.min(c.endMs, now), isCurrent: c.endMs > now, activityColor: c.activityColor }) : undefined);
    }
    if (id === "storage.kv") return ready(src.kv ? Object.freeze({ ...src.kv }) : undefined);
    const scope = scopeOf(id as Windowed) as { window: CapabilityWindow; detailWindow?: CapabilityWindow } | null | undefined;
    if (!scope) return EMPTY;
    const span = clampWindow(windowFor(scope, at.surface), at.anchor, now, CAPABILITY_MAX_DAYS[id as Windowed], q.params ?? {}, at.surface);
    if (!span) return EMPTY;
    if (id === "calendar.events") {
      return ready(src.calendarEvents ? projectCalendarEvents(src.calendarEvents, span, scope as CapabilityScope["calendar.events"]) : undefined);
    }
    if (id === "health.hourly") {
      const rows = projectHealthHours(src.healthHours ?? [], span, scope as CapabilityScope["health.hourly"]);
      return ready(rows.length ? rows : undefined);
    }
    const segs = projectLocationSegments(src.locationSegments ?? [], span, scope as CapabilityScope["location.segments"], q.params ?? {});
    return ready(segs.length ? segs : undefined);
  }

  /**
   * Ready data per capability, plus the first reason that is not `no-data`
   * (what the engine shows when nothing came back). `network.fetch` results
   * are keyed by each query's `key`; a query with a missing or malformed key
   * is not run, and of two with the same key only the first is.
   */
  function resolveWithReason(queries: readonly CapabilityQuery[], at: ResolveAt = {}): { results: CapabilityResults; reason: EmptyReason } {
    const full = { ...at, surface: at.surface ?? "widget", anchor: at.anchor ?? { startMs: now - HOUR_MS, endMs: now } };
    const out: Record<string, unknown> = {};
    const fetched: Record<string, FetchResponse> = {};
    const keys = new Set<string>();
    const legacyFetch = !!opts.data && "network.fetch" in opts.data;
    let reason: EmptyReason = "no-data";
    for (const q of queries) {
      const keyed = q.capability === "network.fetch" && !legacyFetch;
      if (keyed) {
        if (!isFetchKey(q.key) || keys.has(q.key)) continue;
        keys.add(q.key);
      }
      const o = resolveOne(q, full);
      if (!o.ok) {
        if (reason === "no-data") reason = o.reason;
        continue;
      }
      if (keyed) fetched[q.key as string] = o.value as FetchResponse;
      else out[q.capability] = o.value;
    }
    if (Object.keys(fetched).length) out["network.fetch"] = Object.freeze(fetched);
    return { results: out as CapabilityResults, reason };
  }

  /** An undeclared or ungranted capability is simply absent, like "no data". */
  function resolve(queries: readonly CapabilityQuery[], at: ResolveAt = {}): CapabilityResults {
    return resolveWithReason(queries, at).results;
  }

  /**
   * The second round (SDK 1.6.0): `followUp` with the first round's results,
   * checked whole by `checkFollowUp`, resolved like the first round, merged
   * under its own keys. A throw or a bad query is reported and skipped.
   */
  function runFollowUp(followUp: (r: CapabilityResults) => unknown, first: readonly CapabilityQuery[], results: CapabilityResults, at: ResolveAt) {
    let next: readonly CapabilityQuery[] | null = null;
    try {
      next = checkFollowUp(scopeOf("network.fetch"), first, followUp(Object.freeze({ ...results })));
    } catch {
      /* reported below */
    }
    if (!next) report("data-unexpected");
    if (!next?.length) return { queries: [], results };
    const more = resolveWithReason(next, at).results["network.fetch"];
    return { queries: next, results: more ? { ...results, "network.fetch": Object.freeze({ ...results["network.fetch"], ...more }) } : results };
  }

  /** request → declared cut → resolve → followUp → resolve → select, as the engine runs it; untrusted output becomes NO_DATA. */
  function run(
    request: () => CapabilityQuery[], select: (r: CapabilityResults) => unknown, at: ResolveAt, followUp?: (r: CapabilityResults) => unknown,
  ) {
    let queries: CapabilityQuery[];
    try {
      queries = request().filter((q) => declaredIds.has(q.capability));
    } catch {
      report("data-unexpected");
      return { queries: [], state: NO_DATA as WidgetState<unknown> };
    }
    if (opts.disabled) return { queries, state: DISABLED as WidgetState<unknown> };
    const first = resolveWithReason(queries, at);
    let { results } = first;
    const { reason } = first;
    if (queries.length > 0 && Object.keys(results).length === 0) {
      return { queries, state: (reason === "no-data" ? NO_DATA : Object.freeze({ status: "empty", reason })) as WidgetState<unknown> };
    }
    if (followUp) {
      const second = runFollowUp(followUp, queries, results, at);
      results = second.results;
      queries = [...queries, ...second.queries];
    }
    try {
      const s = select(results);
      if (isWidgetState(s)) return { queries, state: s };
    } catch {
      /* reported below */
    }
    report("data-unexpected");
    return { queries, state: NO_DATA as WidgetState<unknown> };
  }

  function widgetParts(key: string) {
    const entry = manifest.widgets.find((w) => w.key === key);
    const widget = def.widgets.find((w) => w.key === key);
    if (!entry || !widget) throw new Error(`no widget "${key}"`);
    return { entry, widget, hasDetail: entry.hasDetail === true && !!manifest.detailSheet && !!def.detailSheet };
  }

  function openDetail(o: { context?: TimesliceWidgetContext | null; params?: unknown; mode?: "live" | "sample"; seed?: number } = {}): FakeDetail {
    const sheet = def.detailSheet;
    if (!sheet) throw new Error(`${manifest.id} has no detail sheet`);
    const c = o.context ?? null;
    const startMs = c ? c.startMs : now - HOUR_MS;
    const endMs = Math.min(c ? c.endMs : now, now);
    const context: DetailContext = Object.freeze({
      ...(c ? { timesliceId: c.timesliceId } : {}),
      windowStartMs: Math.min(startMs, endMs),
      windowEndMs: Math.max(endMs, Math.min(startMs, endMs)),
      locale,
      timeZone: opts.timeZone ?? "UTC",
    });
    const mode = o.mode ?? "live";
    let params = o.params;
    const history: unknown[] = [params];
    let queries: readonly CapabilityQuery[] = [];
    let state: WidgetState<unknown> = { status: "loading" };
    let closed = false;
    const refresh = () => {
      if (mode === "sample") {
        try {
          const s = sheet.fixtures(o.seed ?? 1);
          state = isWidgetState(s) ? s : NO_DATA;
        } catch {
          report("data-unexpected");
          state = NO_DATA;
        }
        return;
      }
      const at: ResolveAt = { surface: "detail", anchor: { startMs: context.windowStartMs, endMs: context.windowEndMs }, timeslice: c };
      const r = run(() => sheet.request(params, context), (res) => sheet.select(res, context, params), at,
        sheet.followUp && ((res) => sheet.followUp!(res, context, params)));
      queries = r.queries;
      state = r.state;
    };
    const detail: FakeDetail = {
      context, mode,
      get params() { return params; },
      get history() { return history; },
      get queries() { return queries; },
      get state() { return state; },
      get closed() { return closed; },
      element: () =>
        createElement(sheet.Component, {
          state, params, mode, ui, format, t, preferences, measurementSystem,
          setParams: (next: unknown) => detail.setParams(next),
          close: () => detail.close(),
        }),
      setParams(next) {
        if (mode === "sample" || closed) return;
        params = next;
        history.push(next);
        refresh();
      },
      press(action) {
        const outcome = resolvePress(action, { surface: "detail", mode, hasDetail: false, hasMap, links });
        if (outcome.kind === "openLink") openLink("detail", outcome.url);
        if (outcome.kind === "invalid") report("press-invalid");
        if (outcome.kind === "setParams") detail.setParams(outcome.params);
        if (outcome.kind === "openFullscreenMap") {
          // The engine closes the sheet, then pushes its map route.
          closed = true;
          openMap("detail", context.windowStartMs, outcome.params);
        }
        return outcome;
      },
      close() { closed = true; },
    };
    refresh();
    details.push(detail);
    return detail;
  }

  function cardOf(key: string): TimesliceMetricDefinition {
    const card = (manifest.timesliceMetrics ?? []).find((c) => c.key === key);
    if (!card) throw new Error(`no timesliceMetrics card "${key}"`);
    return card;
  }
  /** A card is on the sheet when its source capability is declared and granted and no preference hides it. */
  const cardVisible = (card: TimesliceMetricDefinition) =>
    declaredIds.has(card.source.id) && granted.has(card.source.id) && !gates.cards.has(card.key);
  const hasSheet = !!manifest.detailSheet && !!def.detailSheet;

  return {
    ui, issues, t, resolve, details, now, format, measurementSystem,
    /** Every fullscreen map an `openFullscreenMap` press pushed (SDK 1.4.0), in order. */
    mapOpens: mapOpens as readonly FakeMapOpen[],
    /** Every link an `openLink` press opened (SDK 1.5.0), in order. An ignored press adds nothing. */
    linkOpens: linkOpens as readonly FakeLinkOpen[],
    /** What the gallery's detail screen reads from the manifest (SDK 1.5.0). */
    about: Object.freeze({
      id: manifest.id,
      name: manifest.name,
      summary: manifest.summary,
      author: Object.freeze({ ...manifest.author }),
      reference: manifest.reference ?? null,
    }) as Readonly<FakeAbout>,
    /** The values components receive as `preferences` (SDK 1.3.0): effective, frozen. */
    get preferences(): PreferenceValues { return preferences; },
    /** What the preferences that are off switch off: metrics, widgets and cards. */
    get gates(): ClosedGates { return gates; },
    /** The settings screen's switch: stores `value` and re-applies every gate. */
    setPreference(key: string, value: boolean): void {
      stored[key] = value;
      preferences = effectivePreferences(manifest.preferences, stored);
      gates = preferenceGates(manifest, preferences);
    },
    /** The Tier 1 cards the sheet shows (SDK 1.3.0), in manifest order: granted source, not hidden by a preference. */
    metricCards(): string[] {
      return (manifest.timesliceMetrics ?? []).filter(cardVisible).map((c) => c.key);
    },
    /**
     * A tap on a Tier 1 card (SDK 1.3.0): with `detail`, opens the detail sheet
     * with its params, through `metricPress` and `resolvePress` like the
     * engine. A card without `detail`, a hidden card, or sample mode: ignored.
     */
    pressMetric(key: string, ctx: TimesliceWidgetContext, mode: "live" | "sample" = "live"): PressResult {
      const card = cardOf(key);
      const press = cardVisible(card) ? metricPress(card) : null;
      if (!press) return { outcome: { kind: "ignored" } };
      const outcome = resolvePress(press, { surface: "widget", mode, hasDetail: hasSheet });
      if (outcome.kind === "invalid") report("press-invalid");
      if (outcome.kind === "openDetail") return { outcome, detail: openDetail({ context: ctx, params: outcome.params }) };
      return { outcome };
    },
    /**
     * How a Tier 1 card writes `value` (SDK 1.3.0): `roundMetric` with the
     * card's `precision`, the unit from `pickUnit` for the host's measurement
     * system, then `format.number`. Empty string for a non-finite value.
     */
    formatMetric(key: string, value: number): string {
      const card = cardOf(key);
      const r = roundMetric(value, card.precision);
      if (!r) return "";
      const unit = pickUnit(card.unit, measurementSystem);
      return format.number(r.value, { digits: r.digits, ...(unit ? { unit } : {}) });
    },
    /** The provider account: its state, every request the engine sent (with the header it added), refreshes. */
    provider: {
      get connection(): FakeConnection { return connection; },
      get requests(): readonly Readonly<FakeProviderRequest>[] { return requests; },
      get refreshes(): number { return refreshes; },
      /** Gallery "Connect" succeeded: a fresh token. */
      connect(): void { connection = "connected"; token = FAKE_ACCESS_TOKEN; refusedToken = null; },
      /** "Disconnect": the token is deleted. */
      disconnect(): void { connection = "disconnected"; },
    },
    /** The element the host mounts, or null when a required capability is not granted or a preference hides it (widget absent). */
    renderWidget(key: string, o: { ctx: TimesliceWidgetContext; size?: WidgetSize; mode?: "live" | "sample"; seed?: number }): ReactElement | null {
      const { entry, widget, hasDetail } = widgetParts(key);
      if (!entry.requires.every((r) => granted.has(r)) || gates.widgets.has(key)) return null;
      const size = o.size ?? entry.defaultSize;
      const mode = o.mode ?? "live";
      const anchor = { startMs: o.ctx.startMs, endMs: Math.min(o.ctx.endMs, now) };
      const state: WidgetState<unknown> = mode === "sample"
        ? widget.fixtures(o.seed ?? 1, size)
        : run(() => widget.request(o.ctx), (res) => widget.select(res, o.ctx), { surface: "widget", anchor, timeslice: o.ctx },
          widget.followUp && ((res) => widget.followUp!(res, o.ctx))).state;
      const open = hasDetail && mode === "live" ? (params?: unknown) => void openDetail({ context: o.ctx, params }) : undefined;
      return createElement(widget.Component, { state, size, mode, ui, format, t, preferences, measurementSystem, openDetail: open });
    },
    openDetail,
    /**
     * A tap on a widget: `action` is a `Card`/`Button` `onPress` from the
     * rendered tree; omit it for a tap on the engine's card chrome, which opens
     * the detail sheet (params undefined) when the widget has one.
     */
    pressWidget(key: string, ctx: TimesliceWidgetContext, action?: unknown, mode: "live" | "sample" = "live"): PressResult {
      const { hasDetail } = widgetParts(key);
      if (gates.widgets.has(key)) return { outcome: { kind: "ignored" } };
      const outcome: PressOutcome = action === undefined
        ? (hasDetail ? (mode === "live" ? { kind: "openDetail", params: undefined } : { kind: "ignored" }) : { kind: "ignored" })
        : resolvePress(action, { surface: "widget", mode, hasDetail, hasMap, links });
      if (outcome.kind === "invalid") report("press-invalid");
      if (outcome.kind === "openDetail") return { outcome, detail: openDetail({ context: ctx, params: outcome.params }) };
      if (outcome.kind === "openFullscreenMap") openMap("widget", ctx.startMs, outcome.params);
      if (outcome.kind === "openLink") openLink("widget", outcome.url);
      return { outcome };
    },
  };
}

export type FakeHost = ReturnType<typeof createFakeHost>;
