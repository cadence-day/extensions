import { describe, expect, it } from "vitest";
import { createFakeHost, fakeFormat } from "@cadence-day/extensions-testing";
import extension from "../src/index";

const START = new Date(2026, 2, 10, 9, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: START + 60 * 60_000, isCurrent: false, activityColor: null };

describe("steps card (Tier 1)", () => {
  it("is shown while health.hourly is granted, and absent when it is not", () => {
    expect(createFakeHost(extension).metricCards()).toEqual(["steps"]);
    expect(createFakeHost(extension, { granted: [] }).metricCards()).toEqual([]);
  });

  it("writes whole steps: no precision declared means no decimals", () => {
    const host = createFakeHost(extension);
    expect(host.formatMetric("steps", 1234.4)).toBe(fakeFormat.number(1234, { digits: 0, unit: "steps" }));
  });

  it("does nothing on a tap: it declares no detail", () => {
    expect(createFakeHost(extension).pressMetric("steps", ctx).outcome).toEqual({ kind: "ignored" });
  });
});
