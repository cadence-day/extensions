import { describe, expect, it } from "vitest";
import {
  CAPABILITY_MAX_DAYS, CONTRACT_VERSION, PRESS_PARAMS_MAX_CHARS, PRESS_PARAMS_MAX_DEPTH, SDK_VERSION, checkPress, clampDayOffset, clampWindow,
  createTranslator, interpolate, localeChain, normalizeSwatchColor, resolvePress, startOfLocalDay, windowFor, windowWidth,
} from "../src/index";

const H = 3_600_000;
const START = new Date(2026, 2, 10, 9, 0).getTime();
const FRAG = { startMs: START, endMs: START + H };
const NOW = new Date(2026, 2, 12, 15, 0).getTime();

describe("contract version", () => {
  it("is 1.5.0: additive over 1.4.0, so ^1.0.0 to ^1.4.0 extensions still resolve; contractVersion stays 1", () => {
    expect(SDK_VERSION).toBe("1.5.0");
    expect(CONTRACT_VERSION).toBe(1);
  });
});

describe("windows", () => {
  it("orders widths fragment < day < lastDays by max", () => {
    expect([windowWidth({ kind: "fragment" }), windowWidth({ kind: "day" }), windowWidth({ kind: "lastDays", max: 7 })]).toEqual([0, 1, 7]);
  });

  it("picks detailWindow on the detail surface only, and window when it is absent", () => {
    const scope = { window: { kind: "fragment" as const }, detailWindow: { kind: "day" as const } };
    expect(windowFor(scope, "widget")).toEqual({ kind: "fragment" });
    expect(windowFor(scope, "detail")).toEqual({ kind: "day" });
    expect(windowFor({ window: { kind: "fragment" } }, "detail")).toEqual({ kind: "fragment" });
  });

  it("clamps dayOffset to [-(maxDays - 1), 0], integers only", () => {
    const cases: [unknown, number][] = [[-1, -1], [-6, -6], [-7, -6], [-50, -6], [3, 0], [0.9, 0], [-2.7, -2], [Number.NaN, 0], [Infinity, 0], ["-1", 0], [undefined, 0], [-0, 0]];
    for (const [v, want] of cases) expect(Object.is(clampDayOffset(v, CAPABILITY_MAX_DAYS["calendar.events"]), want)).toBe(true);
    expect(clampDayOffset(-50, 30)).toBe(-29);
    expect(clampDayOffset(-3, 1)).toBe(0);
  });

  it("a day window is the anchor's local day, moved by dayOffset on the detail surface only", () => {
    const day = { kind: "day" as const };
    expect(clampWindow(day, FRAG, NOW, 7, {}, "detail")).toEqual({ startMs: new Date(2026, 2, 10).getTime(), endMs: new Date(2026, 2, 11).getTime() });
    expect(clampWindow(day, FRAG, NOW, 7, { dayOffset: -2 }, "detail")).toEqual({ startMs: new Date(2026, 2, 8).getTime(), endMs: new Date(2026, 2, 9).getTime() });
    expect(clampWindow(day, FRAG, NOW, 7, { dayOffset: -2 }, "widget")).toEqual(clampWindow(day, FRAG, NOW, 7, {}, "widget"));
    expect(clampWindow(day, FRAG, NOW, 7, { dayOffset: 5 }, "detail")).toEqual(clampWindow(day, FRAG, NOW, 7, {}, "detail"));
  });

  it("never reaches past now: today's day window ends at now", () => {
    const today = { startMs: NOW - H, endMs: NOW };
    expect(clampWindow({ kind: "day" }, today, NOW, 7, {}, "detail")).toEqual({ startMs: new Date(2026, 2, 12).getTime(), endMs: NOW });
    expect(clampWindow({ kind: "fragment" }, { startMs: NOW - H, endMs: NOW + H }, NOW, 7)).toEqual({ startMs: NOW - H, endMs: NOW });
    expect(clampWindow({ kind: "fragment" }, { startMs: NOW + H, endMs: NOW + 2 * H }, NOW, 7)).toBeNull();
  });

  it("lastDays is the last max days to now, narrowed by days, never widened", () => {
    const w = { kind: "lastDays" as const, max: 7 };
    expect(clampWindow(w, FRAG, NOW, 7)).toEqual({ startMs: startOfLocalDay(NOW, -6), endMs: NOW });
    expect(clampWindow(w, FRAG, NOW, 7, { days: 2 })).toEqual({ startMs: startOfLocalDay(NOW, -1), endMs: NOW });
    expect(clampWindow(w, FRAG, NOW, 7, { days: 30 })).toEqual(clampWindow(w, FRAG, NOW, 7));
    expect(clampWindow({ kind: "lastDays", max: 99 }, FRAG, NOW, 7)).toEqual(clampWindow(w, FRAG, NOW, 7));
  });

  describe("lastDays on the detail surface ends on the detail day (1.3.0)", () => {
    const w = { kind: "lastDays" as const, max: 7 };
    it("from a past fragment: the 7 local days ending on the fragment's day, nothing after it", () => {
      // FRAG is 10 March, NOW 12 March: 4 to 10 March, not 6 to 12 March.
      expect(clampWindow(w, FRAG, NOW, 7, {}, "detail")).toEqual({ startMs: new Date(2026, 2, 4).getTime(), endMs: new Date(2026, 2, 11).getTime() });
      expect(clampWindow(w, FRAG, NOW, 7, { days: 2 }, "detail")).toEqual({ startMs: new Date(2026, 2, 9).getTime(), endMs: new Date(2026, 2, 11).getTime() });
      expect(clampWindow({ kind: "lastDays", max: 99 }, FRAG, NOW, 7, {}, "detail")).toEqual(clampWindow(w, FRAG, NOW, 7, {}, "detail"));
    });
    it("from today's fragment: unchanged, still cut at now", () => {
      const today = { startMs: NOW - H, endMs: NOW };
      expect(clampWindow(w, today, NOW, 7, {}, "detail")).toEqual(clampWindow(w, today, NOW, 7, {}, "widget"));
      expect(clampWindow(w, today, NOW, 7, {}, "detail")).toEqual({ startMs: startOfLocalDay(NOW, -6), endMs: NOW });
    });
    it("is never wider than the widget surface's window, and never reaches past now", () => {
      for (const anchor of [FRAG, { startMs: NOW - H, endMs: NOW }, { startMs: START - 20 * 24 * H, endMs: START - 20 * 24 * H + H }]) {
        const s = clampWindow(w, anchor, NOW, 7, {}, "detail")!;
        expect(s.endMs).toBeLessThanOrEqual(NOW);
        expect(s.endMs - s.startMs).toBeLessThanOrEqual(7 * 24 * H + H); // a DST day is 25 h
      }
      // An anchor after now (a clock skew) still answers nothing past now.
      expect(clampWindow(w, { startMs: NOW + 26 * H, endMs: NOW + 27 * H }, NOW, 7, {}, "detail")!.endMs).toBe(NOW);
    });
    it("the widget surface still counts back from now, whatever the anchor", () => {
      expect(clampWindow(w, FRAG, NOW, 7, {}, "widget")).toEqual({ startMs: startOfLocalDay(NOW, -6), endMs: NOW });
    });
  });
});

describe("presses", () => {
  it("accepts openDetail with or without params, and setParams with params", () => {
    expect(checkPress({ action: "openDetail" })).toEqual({ action: "openDetail" });
    expect(checkPress({ action: "openDetail", params: { dayOffset: -1 } })).toEqual({ action: "openDetail", params: { dayOffset: -1 } });
    expect(checkPress({ action: "setParams", params: [1, "a", true, null, { b: [] }] })).toEqual({ action: "setParams", params: [1, "a", true, null, { b: [] }] });
  });

  it("copies and freezes params, so later mutation cannot reach the engine", () => {
    const params = { list: [1] };
    const p = checkPress({ action: "setParams", params })!;
    params.list.push(2);
    expect(p).toEqual({ action: "setParams", params: { list: [1] } });
    expect(Object.isFrozen(p) && Object.isFrozen((p as { params: { list: unknown[] } }).params.list)).toBe(true);
  });

  it("refuses anything that is not plain JSON data, or too big", () => {
    const deep = (n: number): unknown => (n === 0 ? 1 : { a: deep(n - 1) });
    const bad: unknown[] = [
      null, "openDetail", [], { action: "close" }, { action: "setParams" }, { action: "openDetail", extra: 1 },
      { action: "setParams", params: () => 1 }, { action: "setParams", params: { f: () => 1 } },
      { action: "setParams", params: new Date(0) }, { action: "setParams", params: { u: undefined } },
      { action: "setParams", params: Number.NaN }, { action: "setParams", params: { s: Symbol("x") } },
      { action: "setParams", params: deep(PRESS_PARAMS_MAX_DEPTH + 1) },
      { action: "setParams", params: "x".repeat(PRESS_PARAMS_MAX_CHARS) },
    ];
    for (const v of bad) expect(checkPress(v)).toBeNull();
    expect(checkPress({ action: "setParams", params: deep(PRESS_PARAMS_MAX_DEPTH) })).not.toBeNull();
  });

  it("allows openDetail on a widget with a detail sheet and setParams on the detail sheet, nothing else", () => {
    const open = { action: "openDetail", params: { dayOffset: 0 } };
    const step = { action: "setParams", params: { dayOffset: -1 } };
    expect(resolvePress(open, { surface: "widget", mode: "live", hasDetail: true })).toEqual({ kind: "openDetail", params: { dayOffset: 0 } });
    expect(resolvePress(open, { surface: "widget", mode: "live", hasDetail: false })).toEqual({ kind: "invalid" });
    expect(resolvePress(open, { surface: "detail", mode: "live", hasDetail: true })).toEqual({ kind: "invalid" });
    expect(resolvePress(step, { surface: "detail", mode: "live", hasDetail: false })).toEqual({ kind: "setParams", params: { dayOffset: -1 } });
    expect(resolvePress(step, { surface: "widget", mode: "live", hasDetail: true })).toEqual({ kind: "invalid" });
    expect(resolvePress(step, { surface: "detail", mode: "sample", hasDetail: false })).toEqual({ kind: "ignored" });
    expect(resolvePress(() => {}, { surface: "detail", mode: "sample", hasDetail: false })).toEqual({ kind: "invalid" });
  });
});

describe("swatch", () => {
  it("draws tokens and opaque hex only", () => {
    expect(["accent", "activity", "#ABC", "#4C8BF5", "#4c8bf580"].map(normalizeSwatchColor)).toEqual(["accent", "activity", "#aabbcc", "#4c8bf5", "#4c8bf5"]);
  });

  it("refuses CSS and anything else", () => {
    const bad = ["red", "rgb(1,2,3)", "var(--x)", "url(x)", "linear-gradient(red, blue)", "#12345", "#ggg", " #abc", "#abc;", "", null, undefined, 3, {}];
    for (const v of bad) expect(normalizeSwatchColor(v)).toBeNull();
  });
});

describe("t", () => {
  const locales = { en: { hi: "Hello {name}", only: "English only", n: "{count} more" }, fr: { hi: "Bonjour {name}" }, "pt-BR": { hi: "Olá {name}" } };

  it("falls back from the exact locale to its language to en to the key", () => {
    expect(localeChain("pt_BR")).toEqual(["pt-br", "pt", "en"]);
    expect(createTranslator(locales, "pt-BR")("hi", { name: "Ana" })).toBe("Olá Ana");
    expect(createTranslator(locales, "fr-CA")("hi", { name: "Luc" })).toBe("Bonjour Luc");
    expect(createTranslator(locales, "fr")("only")).toBe("English only");
    expect(createTranslator(locales, undefined)("hi", { name: "x" })).toBe("Hello x");
    expect(createTranslator(locales, "de")("nope")).toBe("nope");
    expect(createTranslator(locales, "en")("toString")).toBe("toString");
  });

  it("fills placeholders and leaves unknown ones as written", () => {
    expect(interpolate("{count} more, {x}", { count: 3 })).toBe("3 more, {x}");
    expect(interpolate("{constructor}", {})).toBe("{constructor}");
  });
});
