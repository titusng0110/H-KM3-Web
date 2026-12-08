import { describe, expect, it } from "vitest";
import { Atom, Elective, Joint, Negate, type JuralRelation } from "hkm3-engine";
import { formatRelation, formatRelationParts } from "../src/results";

const power = (action: JuralRelation["action"]): JuralRelation => ({
  relationType: "Power",
  action,
  holder: "buyer",
  counterparty: "seller",
  jurisdiction: "sale-contract",
});

describe("query result descriptions", () => {
  it("names the holder, counterparty and explicit action actor", () => {
    expect(formatRelation(power(Atom("reject-goods", "buyer")))).toBe(
      "Power of buyer against seller to let buyer reject-goods",
    );
    expect(formatRelation(power(Atom("inspect-goods", "inspector")))).toBe(
      "Power of buyer against seller to let inspector inspect-goods",
    );
  });
  it("shows anyone for an action with no specified actor", () => {
    expect(formatRelation(power(Atom("inspect", null)))).toBe(
      "Power of buyer against seller to let anyone inspect",
    );
  });
  it("marks each relation type, agent and action without confusing repeated names", () => {
    const parts = formatRelationParts(
      power(Joint(Atom("deliver", "seller"), Atom("inspect", "buyer"))),
    );
    expect(
      parts.filter((part) => part.kind === "type").map((part) => part.text),
    ).toEqual(["Power"]);
    expect(
      parts.filter((part) => part.kind === "agent").map((part) => part.text),
    ).toEqual(["buyer", "seller", "seller", "buyer"]);
    expect(
      parts.filter((part) => part.kind === "action").map((part) => part.text),
    ).toEqual(["deliver", "inspect"]);
    expect(parts.map((part) => part.text).join("")).toBe(
      "Power of buyer against seller to let (seller deliver and buyer inspect)",
    );
    expect(
      formatRelationParts(power(Atom("inspect", null)))
        .filter((part) => part.kind === "agent")
        .map((part) => part.text),
    ).toEqual(["buyer", "seller", "anyone"]);
  });
  it("preserves distinct actors and logical structure in compound actions", () => {
    expect(
      formatRelation(
        power(Joint(Atom("deliver", "seller"), Atom("inspect", "buyer"))),
      ),
    ).toBe(
      "Power of buyer against seller to let (seller deliver and buyer inspect)",
    );
    expect(
      formatRelation(
        power(
          Elective(Atom("deliver", null), Negate(Atom("inspect", "buyer"))),
        ),
      ),
    ).toBe(
      "Power of buyer against seller to let (anyone deliver or not buyer inspect)",
    );
  });
  it("uses neutral wording for duties, privileges and immunities", () => {
    for (const relationType of ["Duty", "Privilege", "Immunity"] as const) {
      expect(
        formatRelation({ ...power(Atom("pay", "buyer")), relationType }),
      ).toBe(
        `${relationType} of buyer against seller in relation to buyer pay`,
      );
    }
  });
});
