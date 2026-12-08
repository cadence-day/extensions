/**
 * Strings come from the engine's `t` prop (SDK 1.1.0), which reads the
 * manifest's `locales` tables. The extension builds two kinds of key itself:
 * an `Empty` reason, which the engine resolves under `ext.location.*`, and
 * the per-kind segment titles.
 */
import type { SdkTranslate } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.location.${key}`;

export const segmentTitle = (kind: "stay" | "journey", t: SdkTranslate): string => t(`segment.${kind}`);
