/**
 * Extension SDK contract, v1 (PRD docs/prd/extensions-open-library.md §3, §4).
 * Type-only: no app import, no native import. Extractable to a public repo.
 */
import type { ComponentType } from "react";

export const CONTRACT_VERSION = 1 as const;
export const SDK_VERSION = "1.0.0";

export type WidgetSize = "square" | "half" | "flow";
export type Platform = "ios" | "web" | "android";
export type CapabilityId =
  | "timeslice.context"
  | "health.hourly"
  | "location.segments"
  | "calendar.events"
  | "storage.kv";

export type HealthMetric =
  | "heartRate" | "steps" | "activeEnergy" | "sleep" | "workouts" | "mindfulMinutes"
  | "distanceWalkingRunning" | "distanceCycling" | "flightsClimbed" | "exerciseMinutes"
  | "standHours" | "restingHeartRate" | "heartRateVariability";
export type CalendarField = "time" | "title" | "calendarColor";
export type CapabilityWindow =
  | { kind: "fragment" }
  | { kind: "day" }
  | { kind: "lastDays"; max: number };

export type CapabilityScope = {
  "timeslice.context": Record<string, never>;
  "health.hourly": { metrics: HealthMetric[]; window: Exclude<CapabilityWindow, { kind: "day" }> };
  "location.segments": { precision: "place" | "path"; window: Exclude<CapabilityWindow, { kind: "day" }> };
  "calendar.events": { fields: CalendarField[]; window: CapabilityWindow };
  "storage.kv": { quotaKb: number };
};

export interface CapabilityRequest<C extends CapabilityId = CapabilityId> {
  id: C;
  scope: CapabilityScope[C];
  /** <= 120 chars, shown verbatim on the consent screen. */
  reason: string;
  optional?: boolean;
}

export interface CapabilityQuery {
  capability: CapabilityId;
  /** Narrowing only; the engine clamps to the granted scope. */
  params?: Record<string, unknown>;
}
export type CapabilityResults = Partial<Record<CapabilityId, unknown>>;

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
export type IssueCode = "data-unexpected" | "render-failed" | "unsupported-size";

/** Implemented natively by the engine; faked by `testing/fakeHost`. */
export interface SdkUi {
  Card: ComponentType<{ children?: unknown; accessibilityLabel?: string }>;
  Stack: ComponentType<{ children?: unknown; direction?: "row" | "column"; gap?: 0 | 4 | 8 | 12 | 16 }>;
  Text: ComponentType<{ children?: unknown; role?: TextRole; color?: ColorToken }>;
  Stat: ComponentType<{ label: string; value: string; color?: ColorToken }>;
  StatRange: ComponentType<{ label: string; min: string; mean: string; max: string }>;
  Row: ComponentType<{ title: string; detail?: string; color?: ColorToken }>;
  List: ComponentType<{ children?: unknown; limit?: number }>;
  Section: ComponentType<{ children?: unknown; title: string }>;
  Badge: ComponentType<{ label: string; color?: ColorToken }>;
  /** Calls an engine action only; never extension code. */
  Button: ComponentType<{ label: string; action: "openSystemSettings" | "close" }>;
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
  setParams: (next: P) => void;
  mode: "live" | "sample";
  ui: SdkUi;
  format: SdkFormat;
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
  dependsOn?: string;
}

/** PRD extension-packages.md §2, unchanged. v1: every item is device-only. */
export interface CollectedItem {
  key: string;
  plain: string;
  fields: string[];
  store: "device-sqlite" | "device-memory" | "device-keychain" | "supabase" | "supabase-vault";
  encrypted: "file-protection" | "cdv2" | "vault" | "none";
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
  /** #1653 Tier 1; shape only in X0, legality rules arrive with the gate (B2). */
  timesliceMetrics?: Record<string, unknown>[];
  data: DataDeclaration;
  locales: { en: Record<string, string> };
}

export interface ExtensionDefinition {
  manifest: ExtensionManifest;
  widgets: ExtensionWidget<any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  detailSheet?: ExtensionDetailSheet<any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
