// Changesets bumps each extension's package.json; the manifest carries the
// same version (the app pins it in approved-extensions.json), so the Version
// packages PR copies it across. Run by `npm run version-packages`.
//   node scripts/release/sync-manifest-versions.mjs [repo-root]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** @param {string} root @returns {string[]} the extension dirs whose manifest changed */
export function syncManifestVersions(root) {
  const extRoot = join(root, "extensions");
  if (!existsSync(extRoot)) return [];
  /** @type {string[]} */
  const changed = [];
  for (const e of readdirSync(extRoot, { withFileTypes: true })) {
    const pkgPath = join(extRoot, e.name, "package.json");
    const manPath = join(extRoot, e.name, "manifest.json");
    if (!e.isDirectory() || !existsSync(pkgPath) || !existsSync(manPath)) continue;
    const { version } = JSON.parse(readFileSync(pkgPath, "utf8"));
    const text = readFileSync(manPath, "utf8");
    if (JSON.parse(text).version === version) continue;
    // Replace the top-level value in place so the file keeps its layout.
    const next = text.replace(/^(\s*"version"\s*:\s*)"[^"]*"/m, `$1"${version}"`);
    if (JSON.parse(next).version !== version) throw new Error(`${manPath}: could not set version to ${version}`);
    writeFileSync(manPath, next);
    changed.push(e.name);
  }
  return changed;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const changed = syncManifestVersions(resolve(process.argv[2] ?? process.cwd()));
  console.log(changed.length ? `manifest versions synced: ${changed.join(", ")}` : "manifest versions already match");
}
