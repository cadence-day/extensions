import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { SDK_VERSION } from "@cadence-day/extensions-sdk";
import calendar from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe("calendar manifest and package", () => {
  it("passes cadence-ext-check: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION)).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("asks for calendar.events exactly as PRD section 8 gives it, behind the deviceCalendar flag", () => {
    expect(manifest.capabilities).toHaveLength(1);
    expect(manifest.capabilities[0]).toMatchObject({
      id: "calendar.events",
      scope: { fields: ["time", "title", "calendarColor"], window: { kind: "fragment" }, detailWindow: { kind: "day" } },
    });
    expect(manifest.flag).toBe("deviceCalendar");
    expect(manifest.widgets).toEqual([expect.objectContaining({ key: "calendar", sizes: ["flow"], defaultSize: "flow", hasDetail: true })]);
    expect(manifest.detailSheet).toEqual({ key: "agenda" });
    expect(manifest.data.items.every((i) => i.sync === "device-only" && i.appPrivacy.length === 0)).toBe(true);
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
  });

  it("defines the widget and detail sheet the manifest declares", () => {
    expect(calendar.widgets.map((w) => w.key)).toEqual(["calendar"]);
    expect(calendar.detailSheet?.key).toBe("agenda");
  });
});
