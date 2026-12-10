import { Atom, Elective, Joint, Negate, world, anyone, type JuralRelation } from "hmc-engine";
import { describe, expect, it } from "vitest";
import { formatAction, formatActionParts, formatRelation, formatRelationParts, statusLabels } from "../src/results";

describe("snapshot result formatting", () => {
  it("shows only the names of defined TDNU statuses", () => {
    expect(statusLabels).toEqual({ T: "Active", D: "Defeated", N: "Dormant" });
  });

  it("identifies the actor and grounding of an institutional deed", () => {
    expect(formatActionParts(Atom("record receipt", "sale", "sale"))).toEqual([
      { kind: "action", text: "record receipt" },
      { kind: "text", text: " by " },
      { kind: "agent", text: "sale" },
      { kind: "text", text: " in " },
      { kind: "grounding", text: "sale" },
    ]);
  });

  it("keeps actors and grounds distinct inside compound actions", () => {
    const delivery = Atom("deliver", anyone, world);
    const approve = Atom("approve", "council", "council");
    const stamp = Atom("stamp", "clerk", "council");
    expect(formatAction(Negate(Joint(delivery, Elective(approve, stamp)))))
      .toBe("not (deliver by Anyone in World and (approve by council in council or stamp by clerk in council))");
  });

  it("keeps the relation parties distinct from the action performer", () => {
    const relation: JuralRelation = {
      relationType: "Duty",
      action: Atom("deliver", anyone, world),
      holder: "seller",
      counterparty: "buyer",
      jurisdiction: "sale",
    };
    expect(formatRelation(relation)).toBe("Duty of seller against buyer · deliver by Anyone in World");
    expect(formatRelationParts(relation).filter(part => part.kind === "agent").map(part => part.text))
      .toEqual(["seller", "buyer", "Anyone"]);
  });
});
