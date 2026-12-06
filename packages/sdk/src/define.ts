import type { ExtensionDefinition } from "./types.js";

/**
 * Declares an extension. Returns the definition frozen, after checking that
 * the code and the manifest agree on widget keys and the detail sheet, so a
 * mismatch fails at import time in the extension's own tests.
 */
export function defineExtension(def: ExtensionDefinition): Readonly<ExtensionDefinition> {
  const declared = def.manifest.widgets.map((w) => w.key).sort().join(",");
  const provided = def.widgets.map((w) => w.key).sort().join(",");
  if (declared !== provided) {
    throw new Error(`defineExtension(${def.manifest.id}): manifest widgets [${declared}] != code widgets [${provided}]`);
  }
  if (def.manifest.detailSheet?.key !== def.detailSheet?.key) {
    throw new Error(`defineExtension(${def.manifest.id}): manifest detailSheet and code detailSheet disagree`);
  }
  return Object.freeze(def);
}
