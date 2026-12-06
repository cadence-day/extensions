/**
 * English strings from `locales/en.json`, the same table the manifest carries
 * as `locales.en`. The SDK gives a component no translation function yet, so
 * the extension reads its own table; the engine namespaces these keys as
 * `ext.calendar.*` for everything it draws itself.
 */
import en from "../locales/en.json";

export type MessageKey = keyof typeof en;

/** `{name}` placeholders are replaced from `vars`; an unknown placeholder stays as written. */
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.calendar.${key}`;
