import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", ".claude/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    // Extension and SDK sources run inside the app's JS context: the "never"
    // list is also enforced here at lint time (packages/check enforces it at
    // scan time once R2 extracts it).
    files: ["extensions/*/src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...Object.fromEntries(Object.keys(globals.node).map((k) => [k, "off"])) } },
    rules: {
      "no-restricted-globals": [
        "error",
        ...["fetch", "XMLHttpRequest", "WebSocket", "globalThis", "window", "global", "process", "eval", "Function"].map(
          (name) => ({ name, message: "Not available to extensions (PRD section 5)." }),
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
