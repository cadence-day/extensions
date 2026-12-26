/**
 * What the wizard can offer: the templates and the capabilities, taken from
 * what the SDK actually supports (packages/sdk/src/types.ts). A test keeps
 * this list inside the SDK's capability catalogue, so nothing here can offer
 * a capability the SDK does not define.
 */

/**
 * @typedef {"blank" | "widget" | "metric-card" | "preferences"} TemplateId
 * @typedef {{ id: TemplateId, title: string, hint: string, minSdk: string, needs?: string[] }} Template
 */

/** @type {Template[]} */
export const TEMPLATES = [
  {
    id: "blank",
    title: "Blank widget",
    hint: "one Tier 2 widget in the hour sheet, drawn with SDK primitives",
    minSdk: "1.1.0",
  },
  {
    id: "widget",
    title: "Widget with a detail sheet",
    hint: "an hour-sheet widget that opens its own detail sheet on a tap (like Calendar)",
    minSdk: "1.1.0",
  },
  {
    id: "metric-card",
    title: "Metric card (Tier 1, no code)",
    hint: "a card the app draws from Apple Health hourly totals; needs health.hourly",
    minSdk: "1.3.0",
    needs: ["health.hourly"],
  },
  {
    id: "preferences",
    title: "Widget with preferences",
    hint: "a widget plus switches the app's own settings screen draws for you",
    minSdk: "1.3.0",
  },
];
export const TEMPLATE_IDS = TEMPLATES.map((t) => t.id);

/**
 * @typedef {{
 *   id: string,
 *   hint: string,
 *   reason: string,
 *   scope: Record<string, unknown>,
 *   detailWindow?: Record<string, unknown>,
 *   query: boolean,
 *   data?: Record<string, unknown>,
 *   minSdk?: string,
 * }} Capability
 */

/** @param {string} key @param {string} plain @param {string[]} fields */
const notStored = (key, plain, fields) => ({
  key,
  plain,
  fields,
  store: "device-memory",
  encrypted: "none",
  sync: "device-only",
  backup: "n/a",
  retention: { kind: "not-stored" },
  deletable: false,
  exportable: false,
  appPrivacy: [],
});

/**
 * Always declared: every template reads the hour it is shown for. Not a
 * choice in the wizard.
 * @type {Capability}
 */
export const BASE_CAPABILITY = {
  id: "timeslice.context",
  hint: "the hour the widget is shown for: start, end, whether it is the current hour (never an activity name or a note)",
  reason: "Shows the start and end of the hour you open.",
  scope: {},
  query: true,
};

/**
 * The capabilities a user may pick. `auth.oauth` and `network.fetch` are
 * left out on purpose: a provider extension names a provider Cadence has
 * registered (OAUTH_PROVIDERS), with a keychain data item and fixed hosts, so
 * a starter cannot fill it in. See CONTRIBUTING.md, "Provider extensions".
 * @type {Capability[]}
 */
export const CAPABILITIES = [
  {
    id: "health.hourly",
    hint: "Apple Health totals per hour (steps here; 13 metrics exist), iOS, read on the phone only",
    reason: "Shows your step count for the hour you open. Read on this phone only, never stored.",
    scope: { metrics: ["steps"], window: { kind: "fragment" } },
    detailWindow: { kind: "lastDays", max: 7 },
    query: true,
    data: notStored("health.hourly", "Your Apple Health step count, read live from your phone and never stored", ["steps"]),
  },
  {
    id: "calendar.events",
    hint: "events from the phone's calendar that overlap the hour (start and end time only here)",
    reason: "Shows how many calendar events overlap the hour you open. Read live from your phone, never stored.",
    scope: { fields: ["time"], window: { kind: "fragment" } },
    detailWindow: { kind: "day" },
    query: true,
    data: notStored("calendar.events", "Your calendar events' times, read live from your phone and never stored", ["time"]),
  },
  {
    id: "location.segments",
    hint: "places and journeys Cadence recorded in the hour, at place precision (no path)",
    reason: "Shows how many places and journeys Cadence recorded in the hour you open. Read on this phone only.",
    scope: { precision: "place", window: { kind: "fragment" } },
    detailWindow: { kind: "lastDays", max: 7 },
    query: true,
    data: notStored("location.segments", "Places and journeys Cadence recorded, read on your phone and never stored", ["kind", "time", "centroid"]),
  },
  {
    id: "storage.kv",
    hint: "a small key-value store on this phone for the extension's own state (16 KB here)",
    reason: "Keeps a few small values of this extension on this phone.",
    scope: { quotaKb: 16 },
    query: false,
    data: {
      key: "storage.kv",
      plain: "A few small values this extension keeps on your phone",
      fields: ["value"],
      store: "device-sqlite",
      encrypted: "file-protection",
      sync: "device-only",
      backup: "excluded",
      retention: { kind: "until-deleted" },
      deletable: true,
      exportable: false,
      appPrivacy: [],
    },
  },
  {
    id: "links.open",
    hint: "open links the user taps, in the app's browser, only to hosts you declare (never beside health, calendar or location)",
    reason: "Opens the extension's help page when you tap it.",
    scope: { hosts: [{ host: "example.com", pathPrefix: "/" }] },
    query: false,
    minSdk: "1.5.0",
  },
];
export const CAPABILITY_IDS = CAPABILITIES.map((c) => c.id);

/** The capabilities `links.open` may never sit beside (packages/check: links-with-sensor-data). */
export const SENSOR_CAPABILITIES = ["health.hourly", "location.segments", "calendar.events"];

/**
 * The problems with a template and capability choice, as sentences. Empty
 * when the pair is valid.
 * @param {TemplateId} template @param {string[]} capabilities
 * @returns {string[]}
 */
export function choiceProblems(template, capabilities) {
  /** @type {string[]} */
  const out = [];
  const tpl = TEMPLATES.find((t) => t.id === template);
  if (!tpl) out.push(`unknown template "${template}" (choose ${TEMPLATE_IDS.join(", ")})`);
  for (const c of capabilities) {
    if (c === BASE_CAPABILITY.id) continue;
    if (c === "auth.oauth" || c === "network.fetch") {
      out.push(`${c} is for provider extensions, which name a provider Cadence registers; start from extensions/strava or extensions/github instead`);
    } else if (!CAPABILITY_IDS.includes(c)) out.push(`unknown capability "${c}" (choose from ${CAPABILITY_IDS.join(", ")})`);
  }
  if (new Set(capabilities).size !== capabilities.length) out.push("a capability is listed twice");
  const all = withRequired(template, capabilities);
  if (all.includes("links.open")) {
    const sensors = all.filter((c) => SENSOR_CAPABILITIES.includes(c));
    if (sensors.length) out.push(`links.open may not be combined with ${sensors.join(", ")}: a tapped link could carry their data out`);
  }
  return out;
}

/**
 * The chosen capabilities plus the ones the template needs, in catalogue order.
 * @param {TemplateId} template @param {string[]} capabilities
 * @returns {string[]}
 */
export function withRequired(template, capabilities) {
  const needs = TEMPLATES.find((t) => t.id === template)?.needs ?? [];
  const set = new Set([...capabilities, ...needs]);
  return CAPABILITY_IDS.filter((id) => set.has(id));
}

/** @param {string} a @param {string} b */
const newer = (a, b) => {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/**
 * The lowest SDK contract the generated manifest needs (`engine.sdk`), so an
 * older app refuses it instead of crashing, and a newer one is not demanded
 * for nothing.
 * @param {TemplateId} template @param {string[]} capabilities
 */
export function engineFloor(template, capabilities) {
  let floor = TEMPLATES.find((t) => t.id === template)?.minSdk ?? "1.1.0";
  for (const id of capabilities) {
    const min = CAPABILITIES.find((c) => c.id === id)?.minSdk;
    if (min && newer(min, floor)) floor = min;
  }
  return floor;
}
