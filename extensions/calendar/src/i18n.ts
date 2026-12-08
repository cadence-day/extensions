/**
 * Strings come from the engine's `t` prop (SDK 1.1.0), which reads the
 * manifest's `locales` tables. The one key the extension still builds itself
 * is an `Empty` reason, which the engine resolves under `ext.calendar.*`.
 */
import type en from "../locales/en.json";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.calendar.${key}`;
