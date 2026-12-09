import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import links from "../fixtures/links-peek/src/index";
import strava from "../fixtures/strava-peek/src/index";
import { createFakeHost, type FakeHostOptions } from "../src/index";

const H = 3_600_000;
const START = Date.UTC(2026, 2, 10, 9);
const NOW = START + 5 * H;
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const url = `https://www.example.com/activities/${START / 1000}`;
const host = (o: FakeHostOptions = {}) => createFakeHost(links, { now: NOW, sources: {}, ...o });

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const buttonPress = (n: Node | null) => (n?.type === "sdk-Button" ? (n.props as { onPress: unknown }).onPress : undefined);

describe("openLink on the fake host (SDK 1.5.0)", () => {
  it("opens the widget's link and records it", async () => {
    const h = host();
    const action = buttonPress(await render(h.renderWidget("link", { ctx })));
    expect(action).toEqual({ action: "openLink", params: { url } });
    expect(h.pressWidget("link", ctx, action).outcome).toEqual({ kind: "openLink", url });
    expect(h.linkOpens).toEqual([{ surface: "widget", url }]);
    expect(h.issues).toEqual([]);
  });

  it("opens the detail sheet's link, and the sheet stays open", async () => {
    const h = host();
    const d = h.openDetail({ context: ctx });
    const action = buttonPress(await render(d.element()));
    expect(d.press(action)).toEqual({ kind: "openLink", url });
    expect(h.linkOpens).toEqual([{ surface: "detail", url }]);
    expect(d.closed).toBe(false);
  });

  it("ignores a link outside the grant: nothing opens, nothing is reported", () => {
    const h = host();
    for (const bad of [`${url}?steps=12000`, `${url}#x`, "http://www.example.com/activities/1", "https://www.example.com/athletes/1", "https://evil.example.org/activities/1"]) {
      expect(h.pressWidget("link", ctx, { action: "openLink", params: { url: bad } }).outcome).toEqual({ kind: "ignored" });
    }
    expect(h.linkOpens).toEqual([]);
    expect(h.issues).toEqual([]);
  });

  it("ignores every link when links.open is optional and not granted, and in sample mode", () => {
    const optional = defineExtension({
      ...links,
      manifest: { ...links.manifest, capabilities: links.manifest.capabilities.map((c) => (c.id === "links.open" ? { ...c, optional: true } : c)) } as ExtensionManifest,
    });
    const h = createFakeHost(optional, { now: NOW, sources: {} });
    expect(h.pressWidget("link", ctx, { action: "openLink", params: { url } }).outcome).toEqual({ kind: "ignored" });
    const g = host();
    expect(g.pressWidget("link", ctx, { action: "openLink", params: { url } }, "sample").outcome).toEqual({ kind: "ignored" });
    expect([...h.linkOpens, ...g.linkOpens]).toEqual([]);
  });

  it("an extension without links.open opens nothing", () => {
    const h = createFakeHost(strava, { now: NOW });
    expect(h.pressWidget("activities", ctx, { action: "openLink", params: { url: "https://www.strava.com/activities/1" } }).outcome).toEqual({ kind: "ignored" });
    expect(h.linkOpens).toEqual([]);
  });

  it("links.open is never queried", () => {
    expect(host().resolve([{ capability: "links.open" }])).toEqual({});
  });
});

describe("what the gallery reads from the manifest (SDK 1.5.0)", () => {
  it("shows the author, the email and the reference; never a certification", () => {
    expect(host().about).toEqual({
      id: "links-peek",
      name: "Links peek",
      summary: "A link back to an activity, opened by the app",
      author: { name: "Example Developer", kind: "community", email: "dev@example.com" },
      reference: "https://developers.example.com/docs",
    });
    expect(Object.keys(host().about)).not.toContain("certified");
    expect(createFakeHost(strava, { now: NOW }).about.reference).toBeNull();
  });

  it("the reference grants no network: a request to its host is refused before anything is sent", () => {
    const withReference = defineExtension({ ...strava, manifest: { ...strava.manifest, reference: "https://developers.strava.com" } });
    const h = createFakeHost(withReference, { now: NOW, provider: { respond: () => ({ status: 200, json: [] }) } });
    const out = h.resolve([{ capability: "network.fetch", key: "docs", params: { host: "developers.strava.com", path: "/api/v3/x", method: "GET" } }]);
    expect(out).toEqual({});
    expect(h.provider.requests).toEqual([]);
  });
});
