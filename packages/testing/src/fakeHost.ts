/**
 * A fake engine host for extension tests (PRD §2, §3): resolves only declared
 * and granted capabilities, supplies `ui` and `format`, and builds the element
 * the real host would render. No app import and no react-native.
 */
import { createElement, type ComponentType, type ReactElement } from "react";
import type {
  CapabilityId, CapabilityResults, ExtensionDefinition, IssueCode, SdkFormat, SdkUi,
  TimesliceWidgetContext, WidgetSize, WidgetState,
} from "@cadence-day/extensions-sdk";

const UI_NAMES = ["Card", "Stack", "Text", "Stat", "StatRange", "Row", "List", "Section", "Badge", "Button", "Bars", "Sparkline", "Map", "Empty"] as const;

export const fakeFormat: SdkFormat = {
  number: (n, o) => `${n.toFixed(o?.digits ?? 0)}${o?.unit ? ` ${o.unit}` : ""}`,
  time: (ms) => new Date(ms).toISOString().slice(11, 16),
  date: (ms) => new Date(ms).toISOString().slice(0, 10),
  duration: (ms) => `${Math.round(ms / 60000)} min`,
};

export interface FakeHostOptions {
  /** Defaults to every non-optional declared capability. */
  granted?: CapabilityId[];
  /** What the engine's providers would return, per capability. */
  data?: CapabilityResults;
}

export function createFakeHost(def: ExtensionDefinition, opts: FakeHostOptions = {}) {
  const declared = def.manifest.capabilities;
  const granted = new Set<CapabilityId>(opts.granted ?? declared.filter((c) => !c.optional).map((c) => c.id));
  const issues: IssueCode[] = [];
  const ui = Object.fromEntries(
    UI_NAMES.map((n) => [n, ((props: Record<string, unknown>) => createElement(`sdk-${n}`, props)) as ComponentType<never>]),
  ) as unknown as SdkUi;
  ui.reportIssue = (code) => void issues.push(code);

  /** An undeclared or ungranted capability is simply absent, like "no data". */
  const resolve = (queries: { capability: CapabilityId }[]): CapabilityResults => {
    const out: CapabilityResults = {};
    for (const q of queries) {
      const ok = granted.has(q.capability) && declared.some((c) => c.id === q.capability);
      if (ok && opts.data && q.capability in opts.data) out[q.capability] = structuredClone(opts.data[q.capability]);
    }
    return out;
  };

  return {
    ui, issues, resolve,
    /** The element the host mounts, or null when a required capability is not granted (widget absent). */
    renderWidget(key: string, o: { ctx: TimesliceWidgetContext; size?: WidgetSize; mode?: "live" | "sample"; seed?: number }): ReactElement | null {
      const entry = def.manifest.widgets.find((w) => w.key === key);
      const widget = def.widgets.find((w) => w.key === key);
      if (!entry || !widget) throw new Error(`no widget "${key}"`);
      if (!entry.requires.every((r) => granted.has(r))) return null;
      const size = o.size ?? entry.defaultSize;
      const mode = o.mode ?? "live";
      const state: WidgetState<unknown> = mode === "sample"
        ? widget.fixtures(o.seed ?? 1, size)
        : widget.select(resolve(widget.request(o.ctx)), o.ctx);
      return createElement(widget.Component, { state, size, mode, ui, format: fakeFormat });
    },
  };
}
