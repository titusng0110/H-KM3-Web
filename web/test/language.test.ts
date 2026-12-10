import { describe, expect, it } from "vitest";
import { Act, anyone, Atom, Duty, Power, world } from "hmc-engine";
import { EXAMPLE_RULES } from "../src/example";
import { parseDefinitions } from "../src/language";
import { evaluateWorkspace, observationKey, prepareWorkspace, type ObservationSettings } from "../src/workspace";

const empty: ObservationSettings = { values: {} };
const sale = "sale";
const wheat = Atom("deliver", "seller", world);

function duty(action: ReturnType<typeof Atom>, holder = "seller", jurisdiction = sale) {
  return { action, holder, relationType: Duty, counterparty: "buyer", jurisdiction };
}

function evaluate(source: string, observations = empty) {
  return evaluateWorkspace(prepareWorkspace(source), observations);
}

function contract(rules: string, definitions = "") {
  return `${definitions}
sale = Jurisdiction {
  id = "sale", priority = -1000000000000000000000,
  rules = { ${rules} }
}`;
}

const simpleRule = `Rule {
  priority = 1000000000000000000001,
  condition = requireAction(atom("deliver", seller, World)),
  conclusion = rel(JuralRelation {
    type = Duty, action = atom("pack", seller, World),
    holder = seller, counterparty = buyer, jurisdiction = "sale"
  })
}`;

describe("HMC definitions", () => {
  it("recognizes World and Anyone and preserves arbitrarily large integer priorities", () => {
    const parsed = parseDefinitions(contract(`Rule {
      priority = 123456789012345678901,
      condition = requireAction(atom("delivery", Anyone, World)),
      conclusion = act(atom("receipt", "sale", "sale"))
    }`));
    if (!parsed.ok) throw new Error(parsed.error.message);

    const jurisdiction = parsed.value.context.jurisdictionRegistry.get(sale)!;
    expect(jurisdiction.jurisdictionPriority).toBe(-1000000000000000000000n);
    const [first] = [...jurisdiction.rules];
    expect(first.rulePriority).toBe(123456789012345678901n);
    expect(first.condition).toEqual({ tag: "RequireAction", action: Atom("delivery", anyone, world) });
    expect(first.conclusion).toEqual(Act(Atom("receipt", sale, sale)));
    expect(parseDefinitions("World : Agent")).toMatchObject({ ok: false, error: { line: 1, column: 1 } });
  });

  it("preserves diagnostics for incomplete or malformed definitions", () => {
    expect(parseDefinitions("seller : Agent\nreceipt = atom(\"receipt\", seller)"))
      .toMatchObject({ ok: false, error: { line: 2, message: "atom expects a name, an actor, and a grounding." } });
    expect(parseDefinitions("observe(delivery, true)")).toMatchObject({ ok: false, error: { line: 1 } });
  });
});

describe("automatic snapshot evaluation", () => {
  it("discovers exact missing observations and records their default false value", () => {
    const source = contract(simpleRule, "seller : Agent\nbuyer : Agent");
    const defaults = evaluate(source);
    const target = duty(Atom("pack", "seller", world));
    expect(defaults.concrete).toEqual([{
      action: wheat, key: observationKey(wheat), occurred: false,
    }]);
    expect(defaults.snapshot?.get(target)).toBe("N");

    const enabled = evaluate(source, { ...empty, values: { [observationKey(wheat)]: true } });
    expect(enabled.snapshot?.get(target)).toBe("T");
    expect(defaults.snapshot?.get(target)).toBe("N");
  });

  it("uses concrete deeds declared in code to supply a wildcard observation", () => {
    const rule = simpleRule.replace('atom("deliver", seller, World)', 'atom("deliver", Anyone, World)');
    const definitions = "seller : Agent\nbuyer : Agent";
    const undeclaredCarrier = Atom("deliver", "carrier", world);
    const waiting = evaluate(contract(rule, definitions), {
      values: { [observationKey(undeclaredCarrier)]: true },
    });

    expect(waiting.snapshot).toBeUndefined();
    expect(waiting.wildcards[0].actorChoices).toEqual(["buyer", "seller"]);
    expect(waiting.wildcards[0].observations).toEqual([]);
    expect(waiting.diagnostic?.code).toBe("MissingObservations");

    const nature = Atom("deliver", world, world);
    const naturalDelivery = '\nnatureDelivery = atom("deliver", World, World)';
    const natureResult = evaluate(contract(rule, definitions + naturalDelivery), {
      values: { [observationKey(nature)]: true },
    });
    expect(natureResult.snapshot?.get(duty(Atom("pack", "seller", world)))).toBe("N");
    expect(natureResult.wildcards[0].observations.map(input => input.action.actor)).toEqual([world]);

    const performers = '\ncarrier : Agent\ncarrierDelivery = atom("deliver", carrier, World)\ndriverDelivery = atom("deliver", "driver", World)';
    const result = evaluate(contract(rule, definitions + performers), {
      values: { [observationKey(undeclaredCarrier)]: true },
    });
    expect(result.diagnostic).toBeUndefined();
    expect(result.wildcards[0].observations.map(input => input.action.actor)).toEqual(["carrier", "driver"]);
    expect(result.snapshot?.get(duty(Atom("pack", "seller", world)))).toBe("T");
  });

  it("uses actor selections from the edited model and ignores stale selections", () => {
    const rule = simpleRule.replace('atom("deliver", seller, World)', 'atom("deliver", Anyone, World)');
    const definitions = 'seller : Agent\nbuyer : Agent\nhauler : Agent = "North Freight"';
    const pattern = Atom("deliver", anyone, world);
    const key = observationKey(pattern);
    const deed = Atom("deliver", "North Freight", world);
    const settings = { values: { [observationKey(deed)]: true }, selectedActors: { [key]: "North Freight" } };

    const selected = evaluate(contract(rule, definitions), settings);
    expect(selected.wildcards[0].actorChoices).toContain("North Freight");
    expect(selected.wildcards[0].actorChoices).not.toContain(world);
    expect(selected.wildcards[0].observations.map(input => input.action)).toEqual([deed]);
    expect(selected.snapshot?.get(duty(Atom("pack", "seller", world)))).toBe("T");

    const other = evaluate(contract(rule, definitions), { ...settings, selectedActors: { [key]: "seller" } });
    expect(other.wildcards[0].observations.map(input => input.action.actor)).toEqual(["seller"]);
    expect(other.snapshot?.get(duty(Atom("pack", "seller", world)))).toBe("N");

    const rewritten = evaluate(contract(rule, "seller : Agent\nbuyer : Agent"), settings);
    expect(rewritten.wildcards[0].actorChoices).not.toContain("North Freight");
    expect(rewritten.wildcards[0].selectedActor).toBe("");
    expect(rewritten.diagnostic?.code).toBe("MissingObservations");
  });

  it("excludes institutional actors from the concrete dropdown even when rules use them", () => {
    const wildcardRule = simpleRule.replace('atom("deliver", seller, World)', 'atom("deliver", Anyone, World)');
    const definitions = 'seller : Agent\nbuyer : Agent\noffice : Agent = "sale"\nreceipt = atom("record receipt", office, "sale")';
    const source = contract(wildcardRule + `
      Rule { priority = 1, condition = Always, conclusion = act(receipt) }`,
      definitions);
    const key = observationKey(Atom("deliver", anyone, world));
    const invalid = evaluate(source, {
      selectedActors: { [key]: sale },
      values: { [observationKey(Atom("deliver", sale, world))]: true },
    });
    expect(invalid.wildcards[0].actorChoices).toEqual(["buyer", "seller"]);
    expect(invalid.wildcards[0].selectedActor).toBe("");
    expect(invalid.wildcards[0].observations).toEqual([]);
    expect(invalid.diagnostic?.code).toBe("MissingObservations");

    const valid = evaluate(source, { selectedActors: { [key]: "seller" }, values: {} });
    expect(valid.snapshot?.emittedActions).toEqual([Atom("record receipt", sale, sale)]);
  });

  it("shares one toggle between exact and wildcard requirements for the same concrete deed", () => {
    const source = contract(simpleRule.replace(
      'requireAction(atom("deliver", seller, World))',
      'and(requireAction(atom("deliver", seller, World)), requireAction(atom("deliver", Anyone, World)))',
    ), 'seller : Agent\nbuyer : Agent\nsellerDelivery = atom("deliver", seller, World)');
    const result = evaluate(source, { values: { [observationKey(wheat)]: true } });
    expect(result.concrete).toHaveLength(0);
    expect(result.wildcards[0].observations).toHaveLength(1);
    expect(result.snapshot?.get(duty(Atom("pack", "seller", world)))).toBe("T");
  });

  it("returns validation errors when the observed inputs reveal them", () => {
    const source = contract(simpleRule + simpleRule.replace('atom("pack"', 'atom("ship"'), "seller : Agent\nbuyer : Agent");
    const result = evaluate(source);
    expect(result.concrete).toHaveLength(1);
    expect(result.snapshot).toBeUndefined();
    expect(result.diagnostic?.code).toBe("DuplicateRulePriority");
  });

  it("attributes every meat-sale observation to its concrete actor and grounding", () => {
    const sale = "meatSaleC";
    const seller = "Great Argentinian Meat Company";
    const buyer = "EatMart";
    const expected = [
      Atom("seller owned the goods at formation", seller, sale),
      Atom("deliver 1000 kg of AAA meat in one shipment to EatMart's warehouse within the delivery period", seller, world),
      Atom("payment deadline has passed", world, world),
      Atom("buyer paid the contract price to seller", buyer, world),
      Atom("buyer paid the contract price to seller before the payment deadline", buyer, world),
      Atom("buyer paid the late amount including interest to seller", buyer, world),
      Atom("the buyer's qualifying late payment occurred during suspension", buyer, sale),
      Atom("seller validly exercised the suspension power", seller, sale),
      Atom("buyer validly exercised the resumption power", buyer, sale),
      Atom("delivery grace period has passed", world, world),
      Atom("the seller's delivery delay is unexcused", seller, sale),
      Atom("buyer validly exercised the termination power", buyer, sale),
      Atom("post-termination confidentiality period has expired", world, world),
    ];
    const result = evaluate(EXAMPLE_RULES);
    const inputs = [...result.concrete, ...result.wildcards.flatMap(group => group.observations)];
    expect(new Set(inputs.map(input => input.key))).toEqual(new Set(expected.map(observationKey)));
    expect(inputs).toHaveLength(expected.length);
  });

  it("derives operative effect and records title only after delivery and full payment", () => {
    const sale = "meatSaleC";
    const seller = "Great Argentinian Meat Company";
    const buyer = "EatMart";
    const commencement = Atom("record the sale's commencement", sale, sale);
    const effect = Atom("contract in effect", sale, sale);
    const title = Atom("register title passing from seller to buyer", sale, sale);
    const deliveryRecorded = Atom("record qualifying delivery", sale, sale);
    const completion = Atom("record completion of the sale", sale, sale);
    const physicalDelivery = Atom(
      "deliver 1000 kg of AAA meat in one shipment to EatMart's warehouse within the delivery period",
      seller, world,
    );
    const sellerDelivery = {
      relationType: Duty, action: { ...physicalDelivery, actor: anyone },
      holder: seller, counterparty: buyer, jurisdiction: sale,
    };
    const buyerPayment = {
      relationType: Duty, action: Atom("pay CAD 10000 before the payment deadline", buyer, world),
      holder: buyer, counterparty: seller, jurisdiction: sale,
    };
    const fact = (name: string, actor: string) => observationKey(Atom(name, actor, sale));

    const initial = evaluate(EXAMPLE_RULES);
    expect(initial.snapshot?.size).toBe(12);
    expect(initial.snapshot?.emittedActions).toEqual([commencement]);

    const formed = { [fact("seller owned the goods at formation", seller)]: true };
    const active = evaluate(EXAMPLE_RULES, { values: formed });
    expect(active.snapshot?.emittedActions).toEqual([effect, commencement]);

    const paid = { ...formed, [observationKey(Atom("buyer paid the contract price to seller", buyer, world))]: true };
    const paidFirst = evaluate(EXAMPLE_RULES, { values: paid });
    expect(paidFirst.snapshot?.get(sellerDelivery)).toBe("T");
    expect(paidFirst.snapshot?.get(buyerPayment)).toBe("N");
    expect(paidFirst.snapshot?.emittedActions).toEqual([effect, commencement]);

    const delivered = { ...formed, [observationKey(physicalDelivery)]: true };
    const deliveredFirst = evaluate(EXAMPLE_RULES, { values: delivered });
    expect(deliveredFirst.snapshot?.get(sellerDelivery)).toBe("N");
    expect(deliveredFirst.snapshot?.get(buyerPayment)).toBe("T");
    expect(deliveredFirst.snapshot?.emittedActions).toContainEqual(deliveryRecorded);
    expect(deliveredFirst.snapshot?.emittedActions).not.toContainEqual(completion);

    const completed = evaluate(EXAMPLE_RULES, { values: { ...paid, ...delivered } });
    expect(completed.snapshot?.emittedActions).toEqual([completion, deliveryRecorded, commencement, title]);
    expect(completed.concrete.map(input => input.action)).not.toContainEqual(effect);
    expect(completed.concrete.map(input => input.action)).not.toContainEqual(title);

    const breached = { ...paid, ...delivered, [observationKey(Atom("payment deadline has passed", world, world))]: true };
    const principalOnly = evaluate(EXAMPLE_RULES, { values: breached });
    expect(principalOnly.snapshot?.emittedActions).not.toContainEqual(completion);
    expect(principalOnly.snapshot?.emittedActions).not.toContainEqual(title);
    const interest = {
      relationType: Duty,
      action: Atom("pay CAD 500 in outstanding late interest", buyer, world),
      holder: buyer, counterparty: seller, jurisdiction: sale,
    };
    const latePayment = { ...interest, action: Atom("pay CAD 10500 including late interest", buyer, world) };
    const paymentBreach = Atom("record buyer's breach of the payment obligation", sale, sale);
    expect(principalOnly.snapshot?.emittedActions).toContainEqual(paymentBreach);
    expect(principalOnly.concrete.map(input => input.action)).not.toContainEqual(paymentBreach);
    expect(principalOnly.snapshot?.get(interest)).toBe("T");
    expect(principalOnly.snapshot?.get(latePayment)).toBe("N");
    const cured = evaluate(EXAMPLE_RULES, {
      values: { ...breached, [observationKey(Atom("buyer paid the late amount including interest to seller", buyer, world))]: true },
    });
    expect(cured.snapshot?.emittedActions).toContainEqual(completion);
    expect(cured.snapshot?.emittedActions).toContainEqual(title);

    const terminable = {
      ...paid,
      [observationKey(Atom("delivery grace period has passed", world, world))]: true,
      [fact("the seller's delivery delay is unexcused", seller)]: true,
    };
    const termination = {
      relationType: Power, action: Atom("terminate the sale for delivery delay", buyer, sale),
      holder: buyer, counterparty: seller, jurisdiction: sale,
    };
    expect(evaluate(EXAMPLE_RULES, { values: terminable }).snapshot?.get(termination)).toBe("T");
    const terminated = evaluate(EXAMPLE_RULES, {
      values: { ...terminable, [fact("buyer validly exercised the termination power", buyer)]: true },
    });
    expect(terminated.snapshot?.emittedActions).toEqual([commencement]);
    expect(terminated.snapshot?.get(termination)).toBe("N");
    expect([...terminated.snapshot!.values()]).not.toContain("U");
  });

  it("keeps a timely payment from producing a breach when the deadline passes", () => {
    const sale = "meatSaleC";
    const buyer = "EatMart";
    const seller = "Great Argentinian Meat Company";
    const paymentBreach = Atom("record buyer's breach of the payment obligation", sale, sale);
    const deadline = Atom("payment deadline has passed", world, world);
    const scenario = evaluate(EXAMPLE_RULES, {
      values: {
        [observationKey(Atom("seller owned the goods at formation", seller, sale))]: true,
        [observationKey(Atom("buyer paid the contract price to seller before the payment deadline", buyer, world))]: true,
        [observationKey(deadline)]: true,
      },
    });
    expect(scenario.snapshot?.emittedActions).not.toContainEqual(paymentBreach);
    expect(scenario.snapshot?.get({
      relationType: Duty, action: Atom("pay CAD 10500 including late interest", buyer, world),
      holder: buyer, counterparty: seller, jurisdiction: sale,
    })).toBe("N");
  });

  it("returns emitted actions even when there are no jural relations", () => {
    const result = evaluate(contract(`Rule {
      priority = 1, condition = Always, conclusion = act(atom("file notice", "sale", "sale"))
    }`));
    expect(result.snapshot?.size).toBe(0);
    expect(result.snapshot?.emittedActions).toEqual([Atom("file notice", sale, sale)]);
  });

  it("enforces the meat-sale termination guard and refreshes controls for rewritten rules", () => {
    const meatSale = "meatSaleC";
    const seller = "Great Argentinian Meat Company";
    const buyer = "EatMart";
    const fact = (name: string, actor = seller) => observationKey(Atom(name, actor, meatSale));
    const delivery = {
      relationType: Duty,
      action: Atom("deliver 1000 kg of AAA meat in one shipment to EatMart's warehouse within the delivery period", anyone, world),
      holder: seller, counterparty: buyer, jurisdiction: meatSale,
    };
    const termination = {
      relationType: Power,
      action: Atom("terminate the sale for delivery delay", buyer, meatSale),
      holder: buyer, counterparty: seller, jurisdiction: meatSale,
    };
    const breach = {
      [fact("seller owned the goods at formation")]: true,
      [observationKey(Atom("delivery grace period has passed", world, world))]: true,
      [fact("the seller's delivery delay is unexcused")]: true,
    };
    const defaulted = { ...breach, [observationKey(Atom("payment deadline has passed", world, world))]: true };
    const suspension = {
      relationType: Power, action: Atom("suspend the delivery obligation", seller, meatSale),
      holder: seller, counterparty: buyer, jurisdiction: meatSale,
    };
    expect(evaluate(EXAMPLE_RULES, { values: defaulted }).snapshot?.get(suspension)).toBe("T");
    const defeated = evaluate(EXAMPLE_RULES, {
      values: { ...defaulted, [fact("seller validly exercised the suspension power")]: true },
    });
    expect(defeated.snapshot?.get(delivery)).toBe("D");
    expect(defeated.snapshot?.get(termination)).toBe("N");
    expect(defeated.snapshot?.emittedActions)
      .toContainEqual(Atom("delivery obligation suspended", meatSale, meatSale));
    expect(defeated.concrete.map(input => input.action))
      .not.toContainEqual(Atom("delivery obligation suspended", meatSale, meatSale));

    const active = evaluate(EXAMPLE_RULES, { values: breach });
    expect(active.snapshot?.get(delivery)).toBe("T");
    expect(active.snapshot?.get(termination)).toBe("T");

    const rebuilt = evaluate(contract(`Rule {
      priority = 1, condition = Always,
      conclusion = rel(JuralRelation {
        type = Power, action = atom("return", "buyer", "sale"),
        holder = "buyer", counterparty = "seller", jurisdiction = "sale"
      })
    }`), { values: breach });
    expect(rebuilt.concrete).toEqual([]);
    expect(rebuilt.wildcards).toEqual([]);
    expect([...rebuilt.snapshot!.keys()].map(relation => relation.relationType)).toEqual([Power]);
  });
});
