// The same rules as the cadence-day/extensions repository: extension sources
// run inside the app's JavaScript context, so the "never" list is enforced at
// lint time too (`npm run validate` enforces it again with the checker).
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", "dist/**", "coverage/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    files: ["src/**/*.{ts,tsx,js,jsx}"],
    languageOptions: { globals: { ...Object.fromEntries(Object.keys(globals.node).map((k) => [k, "off"])) } },
    rules: {
      "no-restricted-globals": [
        "error",
        ...["fetch", "XMLHttpRequest", "WebSocket", "globalThis", "window", "global", "process", "eval", "Function"].map(
          (name) => ({ name, message: "Not available to extensions." }),
        ),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "ImportExpression", message: "Dynamic import() is not allowed in extensions." },
        { selector: "CallExpression[callee.name='require']", message: "require() is not allowed in extensions." },
      ],
    },
  },
);
