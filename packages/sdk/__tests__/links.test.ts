import { describe, expect, it } from "vitest";
import {
  AUTHOR_EMAIL_MAX_CHARS, LINK_URL_MAX_CHARS, SDK_VERSION, checkLinkUrl, checkPress, isPlainEmail, referenceProblem, resolvePress,
  type LinkHostGrant, type PressSite,
} from "../src/index";

const STRAVA: LinkHostGrant[] = [{ host: "www.strava.com", pathPrefix: "/activities/" }];
const LINEAR: LinkHostGrant = { host: "linear.app", pathPrefix: "/cadence/issue" };
const widget: PressSite = { surface: "widget", mode: "live", hasDetail: true, links: STRAVA };
const detail: PressSite = { surface: "detail", mode: "live", hasDetail: false, links: STRAVA };
const press = (url: unknown) => ({ action: "openLink", params: { url } });

describe("SDK 1.5.0", () => {
  it("is the contract version", () => {
    expect(SDK_VERSION).toBe("1.5.0");
  });
});

describe("checkLinkUrl (openLink, SDK 1.5.0)", () => {
  it.each([
    "https://www.strava.com/activities/123",
    "https://www.strava.com/activities/",
    "https://www.strava.com/activities/123/segments",
    "https://www.strava.com/activities/a%20b",
  ])("opens %s, unchanged", (url) => {
    expect(checkLinkUrl(url, STRAVA)).toBe(url);
  });

  it("matches the prefix at a segment boundary only", () => {
    expect(checkLinkUrl("https://linear.app/cadence/issue/CAD-1", [LINEAR])).toBe("https://linear.app/cadence/issue/CAD-1");
    expect(checkLinkUrl("https://linear.app/cadence/issue", [LINEAR])).toBe("https://linear.app/cadence/issue");
    expect(checkLinkUrl("https://linear.app/cadence/issues", [LINEAR])).toBeNull();
    expect(checkLinkUrl("https://linear.app/cadence/issueX/1", [LINEAR])).toBeNull();
  });

  it.each<[string, unknown]>([
    ["http", "http://www.strava.com/activities/123"],
    ["upper-case scheme", "HTTPS://www.strava.com/activities/123"],
    ["another scheme", "javascript://www.strava.com/activities/123"],
    ["no scheme", "www.strava.com/activities/123"],
    ["scheme-relative", "//www.strava.com/activities/123"],
    ["one slash", "https:/www.strava.com/activities/123"],
    ["user info", "https://me@www.strava.com/activities/123"],
    ["user info and password", "https://me:pw@www.strava.com/activities/123"],
    ["a port", "https://www.strava.com:443/activities/123"],
    ["a query string", "https://www.strava.com/activities/123?ref=cadence"],
    ["an empty query string", "https://www.strava.com/activities/123?"],
    ["data in a query", "https://www.strava.com/activities/?steps=12000"],
    ["a fragment", "https://www.strava.com/activities/123#kudos"],
    ["an empty fragment", "https://www.strava.com/activities/123#"],
    ["another host", "https://evil.example.com/activities/123"],
    ["a subdomain of the host", "https://x.www.strava.com/activities/123"],
    ["a parent of the host", "https://strava.com/activities/123"],
    ["a lookalike suffix", "https://www.strava.com.evil.example/activities/123"],
    ["an upper-case host", "https://WWW.strava.com/activities/123"],
    ["a trailing dot", "https://www.strava.com./activities/123"],
    ["an IP host", "https://192.168.0.1/activities/123"],
    ["an IPv6 host", "https://[::1]/activities/123"],
    ["no path", "https://www.strava.com"],
    ["outside the prefix", "https://www.strava.com/athletes/1"],
    ["the prefix without its slash", "https://www.strava.com/activities"],
    ["a dot-dot segment", "https://www.strava.com/activities/../athletes/1"],
    ["a dot segment", "https://www.strava.com/activities/./1"],
    ["an encoded slash", "https://www.strava.com/activities/1%2F..%2Fathletes"],
    ["an encoded dot", "https://www.strava.com/activities/%2e%2e/athletes"],
    ["a double slash", "https://www.strava.com/activities//1"],
    ["a backslash", "https://www.strava.com/activities/1\\..\\athletes"],
    ["a space", "https://www.strava.com/activities/1 2"],
    ["a newline", "https://www.strava.com/activities/1\n"],
    ["too long", `https://www.strava.com/activities/${"1".repeat(LINK_URL_MAX_CHARS)}`],
    ["not a string", 123],
    ["null", null],
    ["an object", { href: "https://www.strava.com/activities/1" }],
  ])("refuses %s", (_why, url) => {
    expect(checkLinkUrl(url, STRAVA)).toBeNull();
  });

  it("accepts a URL of exactly the limit, not one character more", () => {
    const base = "https://www.strava.com/activities/";
    const exact = base + "1".repeat(LINK_URL_MAX_CHARS - base.length);
    expect(exact).toHaveLength(LINK_URL_MAX_CHARS);
    expect(checkLinkUrl(exact, STRAVA)).toBe(exact);
    expect(checkLinkUrl(`${exact}1`, STRAVA)).toBeNull();
  });

  it("opens nothing without a grant", () => {
    expect(checkLinkUrl("https://www.strava.com/activities/1", undefined)).toBeNull();
    expect(checkLinkUrl("https://www.strava.com/activities/1", [])).toBeNull();
  });
});

describe("the openLink press (SDK 1.5.0)", () => {
  const url = "https://www.strava.com/activities/123";

  it("opens on the widget and on the detail sheet", () => {
    expect(resolvePress(press(url), widget)).toEqual({ kind: "openLink", url });
    expect(resolvePress(press(url), detail)).toEqual({ kind: "openLink", url });
  });

  it("is ignored, never invalid, outside the grant: nothing opens and nothing is recorded", () => {
    for (const bad of ["http://www.strava.com/activities/1", `${url}?x=1`, `${url}#x`, "https://evil.example.com/activities/1", "https://me@www.strava.com/activities/1"]) {
      expect(resolvePress(press(bad), widget)).toEqual({ kind: "ignored" });
      expect(resolvePress(press(bad), detail)).toEqual({ kind: "ignored" });
    }
  });

  it("is ignored when malformed", () => {
    for (const v of [
      { action: "openLink" },
      { action: "openLink", params: url },
      { action: "openLink", params: [url] },
      { action: "openLink", params: {} },
      { action: "openLink", params: { url: 1 } },
      { action: "openLink", params: { url, target: "_blank" } },
      { action: "openLink", params: { url }, extra: true },
      { action: "openLink", params: Object.assign(Object.create({ inherited: 1 }), { url }) },
    ]) {
      expect(resolvePress(v, widget)).toEqual({ kind: "ignored" });
    }
  });

  it("is ignored without a links.open grant, and in sample mode", () => {
    expect(resolvePress(press(url), { ...widget, links: undefined })).toEqual({ kind: "ignored" });
    expect(resolvePress(press(url), { ...widget, links: [] })).toEqual({ kind: "ignored" });
    expect(resolvePress(press(url), { ...widget, mode: "sample" })).toEqual({ kind: "ignored" });
  });

  it("checkPress keeps only the url, frozen; the grant is checked by resolvePress", () => {
    const p = checkPress(press(url));
    expect(p).toEqual({ action: "openLink", params: { url } });
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen((p as { params: object }).params)).toBe(true);
    expect(checkPress(press(1))).toBeNull();
  });

  it("leaves the other presses as they were", () => {
    expect(resolvePress({ action: "openDetail" }, widget)).toEqual({ kind: "openDetail", params: undefined });
    expect(resolvePress({ action: "setParams", params: { dayOffset: -1 } }, detail)).toEqual({ kind: "setParams", params: { dayOffset: -1 } });
    expect(resolvePress({ action: "openUrl", params: { url } }, widget)).toEqual({ kind: "invalid" });
  });
});

describe("isPlainEmail (author.email, SDK 1.5.0)", () => {
  it.each(["bruno@cadence.day", "dev@example.com", "a.b+c@sub.Example.org"])("accepts %s", (e) => {
    expect(isPlainEmail(e)).toBe(true);
  });
  it.each([
    "", "dev", "Dev <dev@example.com>", "mailto:dev@example.com", "dev@example", "dev@10.0.0.1", "dev@[10.0.0.1]", "\"d\"@example.com",
    "a@b@example.com", "dev@example.com ", "dev..x@example.com", `${"a".repeat(AUTHOR_EMAIL_MAX_CHARS)}@example.com`, 1, null,
  ])("refuses %j", (e) => {
    expect(isPlainEmail(e)).toBe(false);
  });
});

describe("referenceProblem (reference, SDK 1.5.0)", () => {
  it.each(["https://developers.strava.com", "https://developers.strava.com/docs/reference/", "https://example.com/a?b#c"])("accepts %s", (u) => {
    expect(referenceProblem(u)).toBeNull();
  });
  it.each([
    "http://developers.strava.com", "ftp://example.com", "javascript:alert(1)", "developers.strava.com", "https://me@example.com",
    "https://example.com:8443", "https://EXAMPLE.com", "https://localhost", "https://example.com/a b", "", 1,
  ])("refuses %j", (u) => {
    expect(referenceProblem(u)).not.toBeNull();
  });
});
