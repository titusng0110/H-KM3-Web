import {
  Act,
  addJurisdiction,
  Always,
  And,
  anyone,
  Atom,
  Elective,
  emptyContext,
  Joint,
  Negate,
  Never,
  Not,
  Or,
  Rel,
  RequireAction,
  RequireRelation,
  world,
  type Action,
  type AtomicAction,
  type Conclusion,
  type Context,
  type Element,
  type JuralRelation,
  type Jurisdiction,
  type Result,
  type Rule,
  type ValidationError,
} from "hmc-engine";

export interface Diagnostic {
  message: string;
  code?: ValidationError["tag"];
  line?: number;
  column?: number;
}

type TokenKind = "name" | "string" | "number" | "symbol" | "eof";
interface Token {
  kind: TokenKind;
  text: string;
  line: number;
  column: number;
}
class LanguageError extends Error {
  constructor(
    message: string,
    readonly token: Token,
  ) {
    super(message);
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0,
    line = 1,
    column = 1;
  const advance = () => {
    const c = source[index++]!;
    if (c === "\n") {
      line++;
      column = 1;
    } else column++;
    return c;
  };
  while (index < source.length) {
    const c = source[index]!;
    if (/\s/.test(c)) {
      advance();
      continue;
    }
    if (
      (c === "-" && source[index + 1] === "-") ||
      (c === "/" && source[index + 1] === "/")
    ) {
      while (index < source.length && source[index] !== "\n") advance();
      continue;
    }
    const start = index,
      startLine = line,
      startColumn = column;
    if (c === '"') {
      advance();
      let closed = false;
      while (index < source.length) {
        const ch = advance();
        if (ch === "\\" && index < source.length) {
          advance();
          continue;
        }
        if (ch === '"') {
          closed = true;
          break;
        }
        if (ch === "\n") break;
      }
      if (!closed)
        throw new LanguageError("Unterminated string.", {
          kind: "string",
          text: "",
          line: startLine,
          column: startColumn,
        });
      const text = source.slice(start, index);
      try {
        JSON.parse(text);
      } catch {
        throw new LanguageError("Invalid string escape.", {
          kind: "string",
          text,
          line: startLine,
          column: startColumn,
        });
      }
      tokens.push({
        kind: "string",
        text,
        line: startLine,
        column: startColumn,
      });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      advance();
      while (index < source.length && /[A-Za-z0-9_]/.test(source[index]!))
        advance();
      tokens.push({
        kind: "name",
        text: source.slice(start, index),
        line: startLine,
        column: startColumn,
      });
      continue;
    }
    if (/\d/.test(c) || (c === "-" && /\d/.test(source[index + 1] ?? ""))) {
      advance();
      while (index < source.length && /\d/.test(source[index]!)) advance();
      tokens.push({
        kind: "number",
        text: source.slice(start, index),
        line: startLine,
        column: startColumn,
      });
      continue;
    }
    if ("{}(),=:;".includes(c)) {
      advance();
      tokens.push({
        kind: "symbol",
        text: c,
        line: startLine,
        column: startColumn,
      });
      continue;
    }
    throw new LanguageError(`Unexpected character ${JSON.stringify(c)}.`, {
      kind: "symbol",
      text: c,
      line: startLine,
      column: startColumn,
    });
  }
  tokens.push({ kind: "eof", text: "", line, column });
  return tokens;
}

type FieldMap = Record<string, unknown>;
const actionTags = new Set(["Atom", "Joint", "Elective", "Negate"]);
const elementTags = new Set([
  "Always",
  "Never",
  "RequireAction",
  "RequireRelation",
  "And",
  "Or",
  "Not",
]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isAction = (value: unknown): value is Action =>
  isObject(value) && typeof value.tag === "string" && actionTags.has(value.tag);
const isElement = (value: unknown): value is Element =>
  isObject(value) &&
  typeof value.tag === "string" &&
  elementTags.has(value.tag);
const isRelation = (value: unknown): value is JuralRelation =>
  isObject(value) &&
  "relationType" in value &&
  "counterparty" in value &&
  "jurisdiction" in value &&
  "action" in value;
const isConclusion = (value: unknown): value is Conclusion =>
  isObject(value) && (value.tag === "Rel" || value.tag === "Act");
const isRule = (value: unknown): value is Rule =>
  isObject(value) &&
  "rulePriority" in value &&
  "condition" in value &&
  "conclusion" in value;
const isJurisdiction = (value: unknown): value is Jurisdiction =>
  isObject(value) &&
  "jurisdictionId" in value &&
  "jurisdictionPriority" in value &&
  "rules" in value;

class Parser {
  readonly concreteActors = new Set<string>();
  private tokens: Token[];
  private index = 0;
  constructor(
    source: string,
    private readonly environment: Map<string, unknown>,
    private context: Context,
  ) {
    this.tokens = tokenize(source);
  }
  private get current(): Token {
    return this.tokens[this.index]!;
  }
  private next(): Token {
    return this.tokens[this.index++]!;
  }
  private at(text: string): boolean {
    return this.current.text === text;
  }
  private take(text: string): boolean {
    if (this.at(text)) {
      this.next();
      return true;
    }
    return false;
  }
  private expect(text: string): void {
    if (!this.take(text)) this.fail(`Expected '${text}'.`);
  }
  private fail(message: string): never {
    throw new LanguageError(message, this.current);
  }
  private require(condition: unknown, message: string): asserts condition {
    if (!condition) this.fail(message);
  }
  private expectName(): Token {
    if (this.current.kind !== "name") this.fail("Expected a name.");
    return this.next();
  }
  private separator(): void {
    while (this.take(",") || this.take(";")) {
      /* optional separators */
    }
  }
  private record(): FieldMap {
    this.expect("{");
    const fields: FieldMap = Object.create(null) as FieldMap;
    while (!this.at("}")) {
      if (this.current.kind === "eof") this.fail("Expected '}'.");
      const key = this.expectName().text;
      this.expect("=");
      if (Object.hasOwn(fields, key)) this.fail(`Field '${key}' is repeated.`);
      fields[key] = this.expression();
      this.separator();
    }
    this.expect("}");
    return fields;
  }
  private collection(): unknown[] {
    this.expect("{");
    const values: unknown[] = [];
    while (!this.at("}")) {
      if (this.current.kind === "eof") this.fail("Expected '}'.");
      values.push(this.expression());
      this.separator();
    }
    this.expect("}");
    return values;
  }
  private field(fields: FieldMap, ...names: string[]): unknown {
    for (const name of names)
      if (Object.hasOwn(fields, name)) return fields[name];
    this.fail(`Missing '${names[0]}' field.`);
  }
  private rejectExtra(fields: FieldMap, allowed: string[]): void {
    for (const key of Object.keys(fields))
      if (!allowed.includes(key)) this.fail(`Unknown field '${key}'.`);
  }
  private registerActor(actor: string): void {
    if (actor !== "" && actor !== anyone && actor !== world) this.concreteActors.add(actor);
  }
  private relation(fields: FieldMap): JuralRelation {
    this.rejectExtra(fields, [
      "type",
      "relationType",
      "action",
      "holder",
      "counterparty",
      "jurisdiction",
    ]);
    const type = this.field(fields, "type", "relationType"),
      action = this.field(fields, "action");
    const holder = this.field(fields, "holder"),
      counterparty = this.field(fields, "counterparty"),
      jurisdiction = this.field(fields, "jurisdiction");
    this.require(
      type === "Duty" ||
        type === "Privilege" ||
        type === "Power" ||
        type === "Immunity",
      "Relation type must be Duty, Privilege, Power, or Immunity.",
    );
    this.require(isAction(action), "Relation action must be an action.");
    this.require(
      typeof holder === "string" &&
        typeof counterparty === "string" &&
        typeof jurisdiction === "string",
      "Relation holder, counterparty, and jurisdiction must be names or strings.",
    );
    this.registerActor(holder);
    this.registerActor(counterparty);
    return { relationType: type, action, holder, counterparty, jurisdiction };
  }
  private rule(fields: FieldMap): Rule {
    this.rejectExtra(fields, [
      "priority",
      "rulePriority",
      "condition",
      "conclusion",
    ]);
    const priority = this.field(fields, "priority", "rulePriority"),
      condition = this.field(fields, "condition"),
      conclusion = this.field(fields, "conclusion");
    this.require(
      typeof priority === "bigint",
      "Rule priority must be an integer.",
    );
    this.require(
      isElement(condition),
      "Rule condition must be an element, such as Always or requireAction(...).",
    );
    this.require(
      isConclusion(conclusion),
      "Rule conclusion must use rel(relation) or act(action).",
    );
    return { rulePriority: priority, condition, conclusion };
  }
  private jurisdiction(fields: FieldMap): Jurisdiction {
    this.rejectExtra(fields, [
      "id",
      "jurisdictionId",
      "priority",
      "jurisdictionPriority",
      "rules",
    ]);
    const id = this.field(fields, "id", "jurisdictionId"),
      priority = this.field(fields, "priority", "jurisdictionPriority"),
      rules = this.field(fields, "rules");
    this.require(typeof id === "string", "Jurisdiction id must be a string.");
    this.require(
      typeof priority === "bigint",
      "Jurisdiction priority must be an integer.",
    );
    this.require(
      Array.isArray(rules) && rules.every(isRule),
      "Jurisdiction rules must be a set of Rule records.",
    );
    return { jurisdictionId: id, jurisdictionPriority: priority, rules };
  }
  private call(name: string, args: unknown[]): unknown {
    const one = () => {
      this.require(args.length === 1, `${name} expects one argument.`);
      return args[0];
    };
    const two = () => {
      this.require(args.length === 2, `${name} expects two arguments.`);
      return args;
    };
    switch (name.toLowerCase()) {
      case "atom": {
        this.require(args.length === 3, "atom expects a name, an actor, and a grounding.");
        const [name, actor, grounding] = args;
        this.require(
          typeof name === "string" && typeof actor === "string" && typeof grounding === "string",
          "atom expects a name, an actor, and a grounding.",
        );
        this.registerActor(actor);
        return Atom(name, actor, grounding);
      }
      case "rel": {
        const relation = one();
        this.require(isRelation(relation), "rel expects a JuralRelation.");
        return Rel(relation);
      }
      case "act": {
        const action = one();
        this.require(isAction(action), "act expects an action.");
        return Act(action);
      }
      case "joint":
      case "elective": {
        const [a, b] = two();
        this.require(
          isAction(a) && isAction(b),
          `${name} expects two actions.`,
        );
        return name.toLowerCase() === "joint" ? Joint(a, b) : Elective(a, b);
      }
      case "negate": {
        const a = one();
        this.require(isAction(a), "negate expects an action.");
        return Negate(a);
      }
      case "requireaction": {
        const a = one();
        this.require(isAction(a), "requireAction expects an action.");
        return RequireAction(a);
      }
      case "requirerelation": {
        const r = one();
        this.require(isRelation(r), "requireRelation expects a JuralRelation.");
        return RequireRelation(r);
      }
      case "and":
      case "or": {
        const [a, b] = two();
        this.require(
          isElement(a) && isElement(b),
          `${name} expects two conditions.`,
        );
        return name.toLowerCase() === "and" ? And(a, b) : Or(a, b);
      }
      case "not": {
        const condition = one();
        this.require(isElement(condition), "not expects a condition.");
        return Not(condition);
      }
      default:
        this.fail(`Unknown constructor '${name}'.`);
    }
  }
  private expression(): unknown {
    if (this.current.kind === "string")
      return JSON.parse(this.next().text) as string;
    if (this.current.kind === "number") return BigInt(this.next().text);
    if (this.at("{")) return this.collection();
    if (this.current.kind !== "name") this.fail("Expected a value.");
    const name = this.next().text;
    if (this.at("{")) {
      const fields = this.record();
      if (name === "JuralRelation") return this.relation(fields);
      if (name === "Rule") return this.rule(fields);
      if (name === "Jurisdiction") return this.jurisdiction(fields);
      this.fail(`Unknown record '${name}'.`);
    }
    if (this.take("(")) {
      const args: unknown[] = [];
      while (!this.at(")")) {
        args.push(this.expression());
        if (!this.take(",")) break;
      }
      this.expect(")");
      return this.call(name, args);
    }
    if (name === "World") return world;
    if (name === "Anyone") return anyone;
    if (name === "Always") return Always;
    if (name === "Never") return Never;
    if (
      name === "Duty" ||
      name === "Privilege" ||
      name === "Power" ||
      name === "Immunity"
    )
      return name;
    if (this.environment.has(name)) return this.environment.get(name);
    this.fail(`Unknown name '${name}'. Define it before using it.`);
  }
  definitions(): Context {
    while (true) {
      this.separator();
      if (this.current.kind === "eof") break;
      const name = this.expectName();
      if (name.text === world || name.text === anyone)
        throw new LanguageError(`'${name.text}' is a reserved actor keyword.`, name);
      if (this.take(":")) {
        const type = this.expectName().text;
        if (type !== "Agent")
          this.fail("Only Agent type annotations are supported.");
        if (this.environment.has(name.text))
          this.fail(`Name '${name.text}' is already defined.`);
        const actor = this.take("=") ? this.expression() : name.text;
        this.require(typeof actor === "string", "An Agent must be a name or a string.");
        this.environment.set(name.text, actor);
        this.registerActor(actor);
      } else {
        this.expect("=");
        if (this.environment.has(name.text))
          this.fail(`Name '${name.text}' is already defined.`);
        const value = this.expression();
        this.environment.set(name.text, value);
        if (isJurisdiction(value))
          this.context = addJurisdiction(value, this.context);
      }
      this.separator();
    }
    return this.context;
  }
}

export interface ParsedDefinitions {
  context: Context;
  namedAtoms: readonly AtomicAction[];
  concreteActors: readonly string[];
}

export function parseDefinitions(source: string): Result<ParsedDefinitions, Diagnostic> {
  try {
    const bindings = new Map<string, unknown>();
    const parser = new Parser(source, bindings, emptyContext);
    const context = parser.definitions();
    const namedAtoms = [...bindings.values()].filter((value): value is AtomicAction =>
      isAction(value) && value.tag === "Atom");
    const concreteActors = [...parser.concreteActors].filter(actor =>
      !context.jurisdictionRegistry.has(actor));
    return { ok: true, value: { context, namedAtoms, concreteActors } };
  } catch (error) {
    if (error instanceof LanguageError) {
      return {
        ok: false,
        error: { message: error.message, line: error.token.line, column: error.token.column },
      };
    }
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : "Could not parse the rules." },
    };
  }
}
