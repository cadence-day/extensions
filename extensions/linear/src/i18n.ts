/**
 * Strings come from the engine's `t` prop (SDK 1.1.0), which reads the
 * manifest's `locales` tables. The one key the extension builds itself is an
 * `Empty` reason, which the engine resolves under `ext.linear.*`.
 */
import type { SdkTranslate } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";
import type { Issue } from "./issues.js";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.linear.${key}`;

/**
 * What a not-ready state draws. Not connected (`unavailable.permission`) is
 * the extension's own quiet line pointing to Settings, never a sign-in
 * prompt. Every other engine reason (`unavailable.reconnect`,
 * `unavailable.disabled`, `no-data` for offline or a timeout) is passed
 * through: the engine owns those words.
 */
export function emptyReason(reason: string | undefined, fallback: MessageKey): string {
  if (reason === "unavailable.permission") return reasonKey("empty.notConnected");
  return reason ?? reasonKey(fallback);
}

export const issueTitle = (i: Issue, t: SdkTranslate): string => i.title ?? t("issue.untitled");

/** "CAD-123, Fix the sync. Opens in Linear": what VoiceOver reads for a pressable row. */
export const issueLabel = (i: Issue, t: SdkTranslate): string => t("issue.label", { identifier: i.identifier, title: issueTitle(i, t) });
