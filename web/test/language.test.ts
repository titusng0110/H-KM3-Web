import { describe, expect, it } from "vitest";
import { EXAMPLE_RULES, EXAMPLE_SNAPSHOT } from "../src/example";
import { runSnapshot } from "../src/language";

const declarations = `
alice : Agent
bob : Agent
a = atom("a", Some(alice))
b = atom("b", Some(bob))
`;
const relation = (
  type: string,
  action: string,
  holder = "alice",
  counterparty = "bob",
) =>
  `JuralRelation { type = ${type}, action = ${action}, holder = ${holder}, counterparty = ${counterparty}, jurisdiction = "j" }`;
const jurisdiction = (rules: string) =>
  `${declarations}\ncontract = Jurisdiction { id = "j", priority = 1, rules = { ${rules} } }`;
const rule = (priority: number, condition: string, conclusion: string) =>
  `Rule { priority = ${priority}, condition = ${condition}, conclusion = ${conclusion} }`;

describe("H-KM3 editor language", () => {
  it("evaluates the sale example through the engine", () => {
    const result = runSnapshot(EXAMPLE_RULES, EXAMPLE_SNAPSHOT);
    expect(result.diagnostics).toEqual([]);
    expect(result.jurisdictionCount).toBe(1);
    expect(result.observationCount).toBe(3);
    expect(result.results.map((r) => r.established)).toEqual([true, false]);
    expect(result.results.map((r) => r.relation.relationType)).toEqual([
      "Power",
      "Duty",
    ]);
  });
  it("uses the observations available at each query, in command order", () => {
    const source = jurisdiction(
      rule(1, "requireAction(a)", relation("Duty", "b")),
    );
    const result = runSnapshot(
      source,
      `observe(a, false)\nquery(${relation("Duty", "b")})\nobserve(a, true)\nquery(${relation("Duty", "b")})`,
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.results.map((r) => r.established)).toEqual([false, true]);
  });
  it("preserves exact joint denial and component defeat", () => {
    const source = jurisdiction(
      [
        rule(10, "Always", relation("Duty", "a")),
        rule(15, "Always", relation("Privilege", "negate(joint(a, b))")),
        rule(20, "Always", relation("Duty", "b")),
      ].join(","),
    );
    const result = runSnapshot(
      source,
      `query(${relation("Duty", "a")})\nquery(${relation("Duty", "b")})\nquery(${relation("Duty", "joint(a,b)")})`,
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.results.map((r) => r.established)).toEqual([
      false,
      true,
      false,
    ]);
  });
  it("exposes validation errors rather than treating them as false", () => {
    const result = runSnapshot(
      jurisdiction(rule(1, "requireAction(a)", relation("Duty", "b"))),
      `query(${relation("Duty", "b")})`,
    );
    expect(result.results[0].error).toContain("Missing observations");
    expect(result.results[0].established).toBeUndefined();
  });
  it("supports named relations, relation conditions, constants, and logical constructors", () => {
    const source = `${declarations}\nright = ${relation("Duty", "a")}\ncontract = Jurisdiction { id = "j", priority = 1, rules = {
      ${rule(1, "Always", "right")},
      ${rule(2, "and_K(requireRelation(right), not_M3(Never))", relation("Power", "elective(a, b)"))}
    } }`;
    const result = runSnapshot(
      source,
      `query(right)\nquery(${relation("Power", "elective(b,a)")})`,
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.results.map((r) => r.established)).toEqual([true, true]);
  });
  it("rejects non-atomic observation and obsolete eval command", () => {
    const source = jurisdiction("");
    const observed = runSnapshot(source, "observe(joint(a, b), true)");
    expect(observed.diagnostics[0].message).toContain("Only atomic");
    const obsolete = runSnapshot(source, `eval(${relation("Duty", "a")})`);
    expect(obsolete.diagnostics[0].message).toContain("Unknown command 'eval'");
  });
  it("returns helpful diagnostics for invalid names and records", () => {
    const unknown = runSnapshot('a = atom("x", Some(missing))', "");
    expect(unknown.diagnostics[0].message).toContain("Unknown name 'missing'");
    const missing = runSnapshot(
      'x = Jurisdiction { id = "j", priority = 1 }',
      "",
    );
    expect(missing.diagnostics[0].message).toContain("Missing 'rules'");
    const extra = runSnapshot(
      'x = Jurisdiction { id = "j", priority = 1, rules = {}, typo = 3 }',
      "",
    );
    expect(extra.diagnostics[0].message).toContain("Unknown field 'typo'");
  });
  it("enforces signed 32-bit priorities and unique local ranks", () => {
    const invalid = runSnapshot(
      'x = Jurisdiction { id = "j", priority = 2147483648, rules = {} }',
      "",
    );
    expect(invalid.diagnostics[0].message).toContain("signed 32-bit");
    const duplicated = runSnapshot(
      jurisdiction(
        `${rule(1, "Always", relation("Duty", "a"))},${rule(1, "Always", relation("Duty", "b"))}`,
      ),
      `query(${relation("Duty", "a")})`,
    );
    expect(duplicated.results[0].error).toContain("priority 1 is repeated");
  });
  it("reports a structural dependency cycle", () => {
    const source = jurisdiction(
      `${rule(1, `requireRelation(${relation("Duty", "b")})`, relation("Duty", "a"))},${rule(2, `requireRelation(${relation("Duty", "a")})`, relation("Duty", "b"))}`,
    );
    expect(
      runSnapshot(source, `query(${relation("Duty", "a")})`).results[0].error,
    ).toContain("Cyclic rule dependencies");
  });
});
