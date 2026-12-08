/**
 * A fake engine host for extension tests (PRD §2, §3, §4): resolves only
 * declared and granted capabilities, clamps windows and projects source rows
 * the way the engine does, supplies `ui`, `format` and `t`, renders widgets
 * and the detail sheet, and carries out presses (`openDetail`, `setParams`)
 * through the same rules as the engine (`resolvePress`, `clampWindow`). No app
 * import and no react-native.
 */
import { createElement, type ComponentType, type ReactElement } from "react";
import {
  CAPABILITY_MAX_DAYS, clampWindow, createTranslator, resolvePress, windowFor,
  type CapabilityId, type CapabilityQuery, type CapabilityResults, type CapabilityScope, type CapabilityWindow,
  type DetailContext, type ExtensionDefinition, type IssueCode, type PressOutcome, type SdkFormat, type SdkTranslate,
  type SdkUi, type Span, type Surface, type TimesliceWidgetContext, type WidgetSize, type WidgetState,
} from "@cadence-day/extensions-sdk";
import {
  projectCalendarEvents, projectHealthHours, projectLocationSegments,
  type FakeCalendarEvent, type FakeHealthRow, type FakeLocationSegment,
} from "./fakeEngine.js";

export const UI_NAMES = [
  "Card", "Stack", "Text", "Stat", "StatRange", "Row", "List", "Section", "Badge", "Button", "Bars", "Sparkline", "Map",
  "Empty", "Swatch",
] as const;

export const fakeFormat: SdkFormat = {
  number: (n, o) => `${n.toFixed(o?.digits ?? 0)}${o?.unit ? ` ${o.unit}` : ""}`,
  time: (ms) => new Date(ms).toISOString().slice(11, 16),
  date: (ms) => new Date(ms).toISOString().slice(0, 10),
  duration: (ms) => `${Math.round(ms / 60000)} min`,
};

const HOUR_MS = 3_600_000;
/** What the engine sets when nothing a widget or sheet asked for came back (it then never calls `select`). */
export const NO_DATA: WidgetState<never> = Object.freeze({ status: "empty", reason: "no-data" });

/** What the engine's sources hold. Projected like the engine: window, all-day, fields, caps. */
export interface FakeSources {
  calendarEvents?: FakeCalendarEvent[];
  healthHours?: FakeHealthRow[];
  locationSegments?: FakeLocationSegment[];
  kv?: Record<string, string>;
}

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
  /** What the last resolve asked the engine for, after the declared-capability cut. */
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

  const scopeOf = <C extends CapabilityId>(id: C) => declared.find((c) => c.id === id)?.scope as CapabilityScope[C] | undefined;

  function resolveOne(q: CapabilityQuery, at: Required<Pick<ResolveAt, "surface" | "anchor">> & ResolveAt): unknown {
    const id = q.capability;
    if (!granted.has(id) || !declaredIds.has(id)) return undefined;
    if (opts.data && id in opts.data) return structuredClone(opts.data[id]);
    const src = opts.sources;
    if (!src) return undefined;
    if (id === "timeslice.context") {
      const c = at.timeslice;
      return c ? Object.freeze({ timesliceId: c.timesliceId, startMs: c.startMs, endMs: Math.min(c.endMs, now), isCurrent: c.endMs > now, activityColor: c.activityColor }) : undefined;
    }
    if (id === "storage.kv") return src.kv ? Object.freeze({ ...src.kv }) : undefined;
    const scope = scopeOf(id as Windowed) as { window: CapabilityWindow; detailWindow?: CapabilityWindow } | undefined;
    if (!scope) return undefined;
    const span = clampWindow(windowFor(scope, at.surface), at.anchor, now, CAPABILITY_MAX_DAYS[id as Windowed], q.params ?? {}, at.surface);
    if (!span) return undefined;
    if (id === "calendar.events") {
      return src.calendarEvents ? projectCalendarEvents(src.calendarEvents, span, scope as CapabilityScope["calendar.events"]) : undefined;
    }
    if (id === "health.hourly") {
      const rows = projectHealthHours(src.healthHours ?? [], span, scope as CapabilityScope["health.hourly"]);
      return rows.length ? rows : undefined;
    }
    const segs = projectLocationSegments(src.locationSegments ?? [], span, scope as CapabilityScope["location.segments"]);
    return segs.length ? segs : undefined;
  }

  /** An undeclared or ungranted capability is simply absent, like "no data". */
  function resolve(queries: readonly CapabilityQuery[], at: ResolveAt = {}): CapabilityResults {
    const full = { ...at, surface: at.surface ?? "widget", anchor: at.anchor ?? { startMs: now - HOUR_MS, endMs: now } };
    const out: CapabilityResults = {};
    for (const q of queries) {
      const v = resolveOne(q, full);
      if (v !== undefined) out[q.capability] = v;
    }
    return out;
  }

  /** request → declared cut → resolve → select, as the engine runs it; untrusted output becomes NO_DATA. */
  function run(request: () => CapabilityQuery[], select: (r: CapabilityResults) => unknown, at: ResolveAt) {
    let queries: CapabilityQuery[];
    try {
      queries = request().filter((q) => declaredIds.has(q.capability));
    } catch {
      report("data-unexpected");
      return { queries: [], state: NO_DATA as WidgetState<unknown> };
    }
    const results = resolve(queries, at);
    if (queries.length > 0 && Object.keys(results).length === 0) return { queries, state: NO_DATA as WidgetState<unknown> };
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
      const r = run(() => sheet.request(params, context), (res) => sheet.select(res, context, params), at);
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
          state, params, mode, ui, format: fakeFormat, t,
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
        const outcome = resolvePress(action, { surface: "detail", mode, hasDetail: false });
        if (outcome.kind === "invalid") report("press-invalid");
        if (outcome.kind === "setParams") detail.setParams(outcome.params);
        return outcome;
      },
      close() { closed = true; },
    };
    refresh();
    details.push(detail);
    return detail;
  }

  return {
    ui, issues, t, resolve, details, now,
    /** The element the host mounts, or null when a required capability is not granted (widget absent). */
    renderWidget(key: string, o: { ctx: TimesliceWidgetContext; size?: WidgetSize; mode?: "live" | "sample"; seed?: number }): ReactElement | null {
      const { entry, widget, hasDetail } = widgetParts(key);
      if (!entry.requires.every((r) => granted.has(r))) return null;
      const size = o.size ?? entry.defaultSize;
      const mode = o.mode ?? "live";
      const anchor = { startMs: o.ctx.startMs, endMs: Math.min(o.ctx.endMs, now) };
      const state: WidgetState<unknown> = mode === "sample"
        ? widget.fixtures(o.seed ?? 1, size)
        : run(() => widget.request(o.ctx), (res) => widget.select(res, o.ctx), { surface: "widget", anchor, timeslice: o.ctx }).state;
      const open = hasDetail && mode === "live" ? (params?: unknown) => void openDetail({ context: o.ctx, params }) : undefined;
      return createElement(widget.Component, { state, size, mode, ui, format: fakeFormat, t, openDetail: open });
    },
    openDetail,
    /**
     * A tap on a widget: `action` is a `Card`/`Button` `onPress` from the
     * rendered tree; omit it for a tap on the engine's card chrome, which opens
     * the detail sheet (params undefined) when the widget has one.
     */
    pressWidget(key: string, ctx: TimesliceWidgetContext, action?: unknown, mode: "live" | "sample" = "live"): PressResult {
      const { hasDetail } = widgetParts(key);
      const outcome: PressOutcome = action === undefined
        ? (hasDetail ? (mode === "live" ? { kind: "openDetail", params: undefined } : { kind: "ignored" }) : { kind: "ignored" })
        : resolvePress(action, { surface: "widget", mode, hasDetail });
      if (outcome.kind === "invalid") report("press-invalid");
      if (outcome.kind === "openDetail") return { outcome, detail: openDetail({ context: ctx, params: outcome.params }) };
      return { outcome };
    },
  };
}

export type FakeHost = ReturnType<typeof createFakeHost>;
