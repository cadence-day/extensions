/** Reading GitHub's answers: unknown JSON in, typed values or null out. */
import type { CapabilityResults } from "@cadence-day/extensions-sdk";

export type Rec = Record<string, unknown>;
export const rec = (v: unknown): Rec | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
export const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const time = (v: unknown): number | null => {
  const ms = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isFinite(ms) ? ms : null;
};
/** The value at a path of keys. */
export const at = (v: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => rec(o)?.[k], v);
/** The entries of a list that are objects. */
export const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter((x): x is Rec => rec(x) !== null) : []);
export const nodes = (connection: unknown): Rec[] => list(at(connection, "nodes"));
export const hasNext = (connection: unknown): boolean => at(connection, "pageInfo", "hasNextPage") === true;

export type Answer =
  /** `partial`: GitHub also sent `errors`, so some of it is missing. */
  | { kind: "data"; data: Rec; partial: boolean }
  /** GitHub said no: a permission is missing. */
  | { kind: "refused" }
  /** Not read: offline, a rate limit, over a size limit, not sent. */
  | { kind: "unread" };

/** GitHub answers a refused permission with a 403, or with a 200 whose `errors` say so. A rate limit is not one. */
export function answerOf(results: CapabilityResults, key: string): Answer {
  const res = results["network.fetch"]?.[key];
  const json = rec(res?.json);
  if (!res || !json) return { kind: "unread" };
  if (res.status === 403) return { kind: /rate limit/i.test(str(json.message) ?? "") ? "unread" : "refused" };
  if (res.status !== 200) return { kind: "unread" };
  const data = rec(json.data);
  if (data && Object.values(data).some((v) => v !== null)) return { kind: "data", data, partial: json.errors !== undefined };
  return { kind: list(json.errors).some((e) => e.type === "FORBIDDEN" || e.type === "INSUFFICIENT_SCOPES") ? "refused" : "unread" };
}
