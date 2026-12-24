/**
 * Enough GraphQL to run this extension's own documents: a parser for
 * operations, aliases, arguments, variables and fragments, and an executor
 * over plain resolvers. So a test runs what is really sent, and can list
 * every field a document names.
 */
export type Args = Record<string, unknown>;
interface Field { kind: "field"; alias: string; name: string; args: [string, unknown][]; set: Selection[] | null }
type Selection = Field | { kind: "spread"; name: string } | { kind: "inline"; on: string; set: Selection[] };
class Var { constructor(readonly name: string) {} }
class Enum { constructor(readonly name: string) {} }
export interface Doc { set: Selection[]; fragments: Map<string, { on: string; set: Selection[] }> }

export function parse(source: string): Doc {
  const tokens = source.match(/\.\.\.|"[^"]*"|[A-Za-z_]\w*|-?\d+|[{}()[\]:!$=]/g) ?? [];
  let i = 0;
  const next = () => tokens[i++]!;
  const take = (t: string) => { const got = next(); if (got !== t) throw new Error(`expected ${t}, got ${got}`); };
  const value = (): unknown => {
    const t = next();
    if (t === "$") return new Var(next());
    if (t === "[") { const xs = []; while (tokens[i] !== "]") xs.push(value()); i++; return xs; }
    if (t === "{") return Object.fromEntries(pairs("}"));
    if (t[0] === '"') return t.slice(1, -1);
    return /^-?\d/.test(t) ? Number(t) : new Enum(t);
  };
  const pairs = (end: string): [string, unknown][] => {
    const out: [string, unknown][] = [];
    while (tokens[i] !== end) { const k = next(); take(":"); out.push([k, value()]); }
    i++;
    return out;
  };
  const set = (): Selection[] => {
    take("{");
    const out: Selection[] = [];
    while (tokens[i] !== "}") {
      const t = next();
      if (t === "...") {
        if (tokens[i] === "on") { i++; const on = next(); out.push({ kind: "inline", on, set: set() }); }
        else out.push({ kind: "spread", name: next() });
        continue;
      }
      let name = t;
      if (tokens[i] === ":") { i++; name = next(); }
      const args = tokens[i] === "(" ? (i++, pairs(")")) : [];
      out.push({ kind: "field", alias: t, name, args, set: tokens[i] === "{" ? set() : null });
    }
    i++;
    return out;
  };
  const doc: Doc = { set: [], fragments: new Map() };
  while (i < tokens.length) {
    if (next() === "fragment") { const name = next(); take("on"); const on = next(); doc.fragments.set(name, { on, set: set() }); }
    else { while (tokens[i] !== "{") i++; doc.set = set(); }
  }
  return doc;
}

/** Every field name a document asks for. */
export function fieldsOf(source: string): Set<string> {
  const out = new Set<string>();
  const doc = parse(source);
  const walk = (set: Selection[] | null) => set?.forEach((s) => {
    if (s.kind === "field") out.add(s.name);
    if (s.kind !== "spread") walk(s.set);
  });
  walk(doc.set);
  doc.fragments.forEach((f) => walk(f.set));
  return out;
}

/** An object of the fake: `__typename`, and values or functions of the arguments. */
export type Obj = { __typename: string } & Record<string, unknown>;
const IS: Record<string, string[]> = { GitObject: ["Commit"] };

export function run(source: string, variables: Args, root: Obj): unknown {
  const doc = parse(source);
  const bind = (v: unknown): unknown => {
    if (v instanceof Var) { if (!(v.name in variables)) throw new Error(`no variable ${v.name}`); return variables[v.name]; }
    if (v instanceof Enum) return v.name;
    if (Array.isArray(v)) return v.map(bind);
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x)])) : v;
  };
  const complete = (v: unknown, set: Selection[] | null): unknown => {
    if (v === null || v === undefined) return null;
    if (Array.isArray(v)) return v.map((x) => complete(x, set));
    if (typeof v !== "object") return v;
    if (!set) throw new Error("an object needs a selection");
    const out: Record<string, unknown> = {};
    select(v as Obj, set, out);
    return out;
  };
  const select = (obj: Obj, set: Selection[], out: Record<string, unknown>) => {
    const matches = (on: string) => on === obj.__typename || (IS[on] ?? []).includes(obj.__typename);
    for (const s of set) {
      if (s.kind !== "field") {
        const f = s.kind === "spread" ? doc.fragments.get(s.name)! : s;
        if (matches(f.on)) select(obj, f.set, out);
        continue;
      }
      if (!(s.name in obj)) throw new Error(`${obj.__typename} has no ${s.name}`);
      const v = obj[s.name];
      const value = complete(typeof v === "function" ? (v as (a: Args) => unknown)(bind(Object.fromEntries(s.args)) as Args) : v, s.set);
      const known = out[s.alias];
      out[s.alias] = known && value && typeof known === "object" && !Array.isArray(known) ? { ...known, ...value } : value;
    }
  };
  return complete(root, doc.set);
}
