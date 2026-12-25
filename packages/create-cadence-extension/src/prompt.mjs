/**
 * A small prompter on node:readline, no dependency. Lines are queued as they
 * arrive, so answers piped on stdin (scripts, tests) are never lost between
 * questions. When input ends before the wizard does, `ask` rejects with
 * `InputClosed` and nothing is written.
 */
import { createInterface } from "node:readline";

export class InputClosed extends Error {
  constructor() {
    super("input closed before the wizard finished; nothing was written (use --yes for non-interactive runs)");
    this.name = "InputClosed";
  }
}

/**
 * @typedef {{ value: string, label: string, hint?: string }} Choice
 * @typedef {{
 *   text(q: string, o?: { initial?: string, validate?: (v: string) => string | null }): Promise<string>,
 *   confirm(q: string, initial: boolean): Promise<boolean>,
 *   select(q: string, choices: Choice[], initial: string): Promise<string>,
 *   multiselect(q: string, choices: Choice[], o?: { validate?: (v: string[]) => string | null }): Promise<string[]>,
 *   close(): void,
 * }} Prompter
 */

/**
 * @param {NodeJS.ReadableStream} input @param {NodeJS.WritableStream} output
 * @returns {Prompter}
 */
export function createPrompter(input, output) {
  const rl = createInterface({ input, terminal: false });
  /** @type {string[]} */
  const lines = [];
  /** @type {((line: string | null) => void)[]} */
  const waiting = [];
  let closed = false;
  rl.on("line", (line) => {
    const next = waiting.shift();
    if (next) next(line);
    else lines.push(line);
  });
  rl.on("close", () => {
    closed = true;
    for (const w of waiting.splice(0)) w(null);
  });
  const say = (/** @type {string} */ s) => void output.write(s);

  /** @param {string} prompt @returns {Promise<string>} */
  const ask = (prompt) => {
    say(prompt);
    const queued = lines.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    if (closed) return Promise.reject(new InputClosed());
    return new Promise((res, rej) => waiting.push((l) => (l === null ? rej(new InputClosed()) : res(l))));
  };

  /** @param {Choice[]} choices */
  const list = (choices) =>
    choices.map((c, i) => `  ${String(i + 1).padStart(2)}. ${c.label}${c.hint ? `  (${c.hint})` : ""}\n`).join("");
  /** @param {string} raw @param {Choice[]} choices */
  const pick = (raw, choices) => {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= choices.length) return choices[n - 1]?.value;
    return choices.find((c) => c.value === raw)?.value;
  };

  return {
    async text(q, o = {}) {
      for (;;) {
        const raw = (await ask(`? ${q}${o.initial ? ` (${o.initial})` : ""}: `)).trim();
        const v = raw === "" ? (o.initial ?? "") : raw;
        const problem = o.validate ? o.validate(v) : null;
        if (!problem) return v;
        say(`  ${problem}\n`);
      }
    },
    async confirm(q, initial) {
      for (;;) {
        const raw = (await ask(`? ${q} ${initial ? "(Y/n)" : "(y/N)"}: `)).trim().toLowerCase();
        if (raw === "") return initial;
        if (["y", "yes"].includes(raw)) return true;
        if (["n", "no"].includes(raw)) return false;
        say("  answer y or n\n");
      }
    },
    async select(q, choices, initial) {
      say(`? ${q}\n${list(choices)}`);
      for (;;) {
        const raw = (await ask(`  number or name (${initial}): `)).trim();
        const v = raw === "" ? initial : pick(raw, choices);
        if (v) return v;
        say(`  choose 1-${choices.length}\n`);
      }
    },
    async multiselect(q, choices, o = {}) {
      say(`? ${q}\n${list(choices)}`);
      for (;;) {
        const raw = (await ask("  numbers or names, comma-separated, empty for none: ")).trim();
        const parts = raw === "" || raw === "none" ? [] : raw.split(",").map((s) => s.trim()).filter(Boolean);
        const values = parts.map((p) => pick(p, choices));
        const bad = parts.filter((_, i) => values[i] === undefined);
        if (bad.length) {
          say(`  not in the list: ${bad.join(", ")}\n`);
          continue;
        }
        const chosen = [...new Set(/** @type {string[]} */ (values))];
        const problem = o.validate ? o.validate(chosen) : null;
        if (!problem) return chosen;
        say(`  ${problem}\n`);
      }
    },
    close() {
      rl.close();
    },
  };
}
