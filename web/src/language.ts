import {
  Atom,
  Joint,
  Elective,
  Negate,
  Always,
  Never,
  RequireAction,
  RequireRelation,
  AndK,
  OrK,
  NotM3,
  addJurisdiction,
  emptyContext,
  observe,
  query,
  type Action,
  type Element,
  type JuralRelation,
  type Jurisdiction,
  type Rule,
  type Context,
  type ValidationError,
} from "hkm3-engine";

export interface Diagnostic {
  panel: "rules" | "snapshot";
  line: number;
  column: number;
  message: string;
}
export interface QueryResult {
  relation: JuralRelation;
  established?: boolean;
  error?: string;
  line: number;
}
export interface RunResult {
  results: QueryResult[];
  diagnostics: Diagnostic[];
  jurisdictionCount: number;
  observationCount: number;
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
  "AndK",
  "OrK",
  "NotM3",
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
      typeof priority === "number" &&
        Number.isInteger(priority) &&
        priority >= -2147483648 &&
        priority <= 2147483647,
      "Rule priority must be a signed 32-bit integer.",
    );
    this.require(
      isElement(condition),
      "Rule condition must be an element, such as Always or requireAction(...).",
    );
    this.require(
      isRelation(conclusion),
      "Rule conclusion must be a JuralRelation.",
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
      typeof priority === "number" &&
        Number.isInteger(priority) &&
        priority >= -2147483648 &&
        priority <= 2147483647,
      "Jurisdiction priority must be a signed 32-bit integer.",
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
      case "some": {
        const value = one();
        this.require(typeof value === "string", "Some expects an agent.");
        return value;
      }
      case "atom": {
        const [text, agent] = two();
        this.require(
          typeof text === "string" &&
            (typeof agent === "string" || agent === null),
          "atom expects a string and Some(agent) or None.",
        );
        return Atom(text, agent);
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
      case "and_k":
      case "andk":
      case "or_k":
      case "ork": {
        const [a, b] = two();
        this.require(
          isElement(a) && isElement(b),
          `${name} expects two conditions.`,
        );
        return name.toLowerCase().startsWith("and") ? AndK(a, b) : OrK(a, b);
      }
      case "not_m3":
      case "notm3": {
        const a = one();
        this.require(isElement(a), "not_M3 expects a condition.");
        return NotM3(a);
      }
      default:
        this.fail(`Unknown constructor '${name}'.`);
    }
  }
  private expression(): unknown {
    if (this.current.kind === "string")
      return JSON.parse(this.next().text) as string;
    if (this.current.kind === "number") return Number(this.next().text);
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
    if (name === "true") return true;
    if (name === "false") return false;
    if (name === "None") return null;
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
      if (this.take(":")) {
        const type = this.expectName().text;
        if (type !== "Agent")
          this.fail("Only Agent declarations without a value are supported.");
        if (this.environment.has(name.text))
          this.fail(`Name '${name.text}' is already defined.`);
        this.environment.set(name.text, name.text);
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
  commands(): { context: Context; results: QueryResult[] } {
    const results: QueryResult[] = [];
    while (true) {
      this.separator();
      if (this.current.kind === "eof") break;
      const command = this.expectName();
      if (command.text !== "observe" && command.text !== "query")
        this.fail(
          `Unknown command '${command.text}'. Use observe(...) or query(...).`,
        );
      this.expect("(");
      const first = this.expression();
      if (command.text === "observe") {
        this.expect(",");
        const value = this.expression();
        this.expect(")");
        this.require(
          isAction(first) && typeof value === "boolean",
          "observe expects an atomic action and true or false.",
        );
        const observed = observe(first, value, this.context);
        if (!observed.ok)
          throw new LanguageError(
            "Only atomic actions can be observed.",
            command,
          );
        this.context = observed.value;
      } else {
        this.expect(")");
        this.require(isRelation(first), "query expects a JuralRelation.");
        const answer = query(this.context, first);
        results.push(
          answer.ok
            ? { relation: first, established: answer.value, line: command.line }
            : {
                relation: first,
                error: formatError(answer.error),
                line: command.line,
              },
        );
      }
      this.separator();
    }
    return { context: this.context, results };
  }
}
function formatError(error: ValidationError): string {
  switch (error.tag) {
    case "DuplicatePriority":
      return `Rule priority ${error.priority} is repeated in jurisdiction "${error.jurisdictionId}".`;
    case "DuplicateJurisdictionPriority":
      return `Jurisdiction priority ${error.priority} is repeated.`;
    case "UnknownJurisdiction":
      return `Jurisdiction "${error.jurisdictionId}" is not registered.`;
    case "CyclicDependencies":
      return `Cyclic rule dependencies: ${error.ruleIds.map(([j, p]) => `${j} / ${p}`).join(", ")}.`;
    case "MissingObservations":
      return `Missing observations: ${error.actions.map(formatAction).join(", ")}.`;
    case "InconsistentDuties":
      return `Inconsistent duties: ${formatAction(error.duty.action)} and ${formatAction(error.oppositeDuty.action)}.`;
  }
}
export function formatAction(action: Action): string {
  switch (action.tag) {
    case "Atom":
      return action.agent === null
        ? action.name
        : `${action.name} (${action.agent})`;
    case "Negate":
      return `not ${formatAction(action.action)}`;
    case "Joint":
      return `(${formatAction(action.left)} and ${formatAction(action.right)})`;
    case "Elective":
      return `(${formatAction(action.left)} or ${formatAction(action.right)})`;
  }
}
export function runSnapshot(
  rulesSource: string,
  snapshotSource: string,
): RunResult {
  const environment = new Map<string, unknown>();
  let context = emptyContext;
  try {
    context = new Parser(rulesSource, environment, context).definitions();
  } catch (error) {
    return {
      results: [],
      diagnostics: [diagnostic(error, "rules")],
      jurisdictionCount: 0,
      observationCount: 0,
    };
  }
  try {
    const execution = new Parser(
      snapshotSource,
      environment,
      context,
    ).commands();
    context = execution.context;
    return {
      results: execution.results,
      diagnostics: [],
      jurisdictionCount: context.jurisdictionRegistry.size,
      observationCount: context.observations.size,
    };
  } catch (error) {
    return {
      results: [],
      diagnostics: [diagnostic(error, "snapshot")],
      jurisdictionCount: context.jurisdictionRegistry.size,
      observationCount: context.observations.size,
    };
  }
}
function diagnostic(error: unknown, panel: Diagnostic["panel"]): Diagnostic {
  if (error instanceof LanguageError)
    return {
      panel,
      line: error.token.line,
      column: error.token.column,
      message: error.message,
    };
  return {
    panel,
    line: 1,
    column: 1,
    message:
      error instanceof Error ? error.message : "An unexpected error occurred.",
  };
}
