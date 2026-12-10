import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import {
  Act, addJurisdiction, Always, And, andTDNU, anyone, Atom, D, Duty, Elective, emptyContext,
  equivalentAction, Immunity, Joint, N, Negate, Never, normalizeAction, observe, Power,
  Privilege, query, queryAll, Rel, RequireAction, RequireRelation, T, U, validate, world,
} from '../dist/index.js';

const forum = 'contract';
const court = 'court';
const a = Atom('deliver', 'seller', world);
const b = Atom('pack', 'seller', world);
const c = Atom('certify', 'seller', world);
const notice = Atom('notice', forum, forum);
const storm = Atom('storm', world, world);

const relation = (relationType, action, holder = 'seller', counterparty = 'buyer', jurisdiction = forum) =>
  ({ relationType, action, holder, counterparty, jurisdiction });
const duty = action => relation(Duty, action);
const privilege = action => relation(Privilege, action);
const power = action => relation(Power, action);
const immunity = action => relation(Immunity, action, 'buyer', 'seller');
const rule = (rulePriority, conclusion, condition = Always) => ({ rulePriority, condition, conclusion });
const norm = (priority, position, condition = Always) => rule(priority, Rel(position), condition);
const authority = (jurisdictionId, jurisdictionPriority, rules) => ({ jurisdictionId, jurisdictionPriority, rules });
const context = (rules = [], observations = []) => ({
  jurisdictionRegistry: new Map([[forum, authority(forum, 10n, rules)]]),
  observations: new Map(observations),
});

function value(result) {
  assert.equal(result.ok, true, inspect(result));
  return result.value;
}

function checkError(result, error) {
  assert.deepEqual(result, { ok: false, error });
}

test('Boolean observations are explicit, structural, and persistent', () => {
  const position = duty(c);
  const initial = context([norm(1n, position, RequireAction(Joint(a, b)))]);
  const partial = value(observe(a, true, initial));
  checkError(query(partial, position), { tag: 'MissingObservations', actions: [b] });
  const both = value(observe(b, true, partial));
  const updated = value(observe({ ...b }, false, both));
  assert.equal(updated.observations.size, 2);
  assert.equal(updated.observations.get(b), false);
  assert.equal(value(query(updated, position)), N);
  assert.equal(value(query(both, position)), T);
  assert.equal(value(query(both, duty(a))), U);
});

test('World supplies factual nature and Anyone matches only a concrete performer', () => {
  const wildcard = Atom('deliver', anyone, world);
  const position = duty(c);
  const initial = context([norm(1n, position, RequireAction(wildcard))]);
  const natureOnly = value(observe(Atom('deliver', world, world), true, initial));
  assert.equal(value(query(natureOnly, position)), N);
  const carrier = value(observe(Atom('deliver', 'FedEx', world), true, natureOnly));
  assert.equal(value(query(carrier, position)), T);
  checkError(observe(wildcard, true, initial), { tag: 'NonConcreteObservation', action: wildcard });
  checkError(observe(Joint(a, b), true, initial), { tag: 'NonAtomicObservation', action: Joint(a, b) });
  checkError(observe(Atom('stamp', 'seller', 'unknown'), true, initial), {
    tag: 'UnknownJurisdiction', jurisdictionId: 'unknown',
  });
});

test('canonical action algebra and Unicode relation ordering match Haskell', () => {
  assert.equal(equivalentAction(Joint(a, Joint(b, a)), Joint(b, a)), true);
  assert.deepEqual(normalizeAction(Negate(Joint(a, b))), Elective(Negate(a), Negate(b)));
  assert.deepEqual(normalizeAction(Negate(Negate(a))), a);
  assert.equal(andTDNU(D, N), N);
  assert.equal(andTDNU(T, U), U);

  const low = duty(Atom('\uE000', 'seller', world));
  const high = duty(Atom('𐀀', 'seller', world));
  const legal = value(queryAll(context([norm(1n, high), norm(2n, low)])));
  assert.deepEqual([...legal], [[low, T], [high, T]]);
  assert.equal(legal.get({ ...low, action: { ...low.action } }), T);
});

test('queryAll materializes severable components and query accepts one canonical position', () => {
  const bundle = duty(Joint(a, b));
  const legalContext = context([
    norm(1n, bundle), norm(2n, power(Joint(b, c)), Never), norm(3n, privilege(Negate(b))),
  ]);
  assert.deepEqual([...value(queryAll(legalContext))], [
    [duty(a), T], [duty(b), D], [privilege(Negate(b)), T], [power(c), N], [power(b), N],
  ]);
  assert.equal(value(query(legalContext, duty(Joint(a, a)))), T);
  checkError(query(legalContext, bundle), { tag: 'NonAtomicQuery', relation: bundle });
  checkError(query(legalContext, power(Joint(b, c))), { tag: 'NonAtomicQuery', relation: power(Joint(b, c)) });

  const alternatives = context([norm(1n, duty(a)), norm(2n, privilege(Joint(b, a)))]);
  assert.equal(value(query(alternatives, duty(Elective(a, b)))), U);
  assert.equal(value(query(alternatives, privilege(Joint(a, b)))), T);
  assert.equal(value(query(alternatives, privilege(a))), U);
});

test('joint exclusion defeats the weakest or tied support, with independent revival', () => {
  const exception = norm(20n, privilege(Negate(Joint(a, b))));
  const separated = context([norm(10n, duty(a)), exception, norm(30n, duty(b))]);
  assert.equal(value(query(separated, duty(a))), D);
  assert.equal(value(query(separated, duty(b))), T);

  const bundle = norm(10n, duty(Joint(a, b)));
  const tied = context([exception, bundle]);
  assert.equal(value(query(tied, duty(a))), D);
  assert.equal(value(query(tied, duty(b))), D);
  const independent = context([exception, bundle, norm(5n, duty(a))]);
  assert.equal(value(query(independent, duty(a))), T);
  assert.equal(value(query(independent, duty(b))), D);
});

test('higher source priority decides conflicts even with unbounded bigint priorities', () => {
  const base = addJurisdiction(authority(forum, 1n, [
    norm(10n ** 35n, duty(a)), norm(10n ** 35n + 1n, duty(b)),
  ]), emptyContext);
  const superior = addJurisdiction(authority(court, 2n, [
    norm(-(10n ** 35n), privilege(Negate(a))),
  ]), base);
  assert.equal(value(query(superior, duty(a))), D);
  assert.equal(value(query(superior, duty(b))), T);
  assert.equal(value(query(base, duty(a))), T);

  const duplicate = norm(3n, duty(a));
  assert.equal(value(query(context([duplicate, structuredClone(duplicate)]), duty(a))), T);
  checkError(validate(context([duplicate, norm(3n, duty(b))])), {
    tag: 'DuplicateRulePriority', jurisdictionId: forum, priority: 3n,
  });
});

test('a defeated exception cannot act as a defeater and immunity reverses the parties', () => {
  const revived = context([
    norm(1n, duty(a)), norm(2n, duty(Negate(a))), norm(3n, privilege(a)),
    norm(4n, power(b)), norm(5n, immunity(b)),
  ]);
  assert.equal(value(query(revived, duty(a))), T);
  assert.equal(value(query(revived, duty(Negate(a)))), D);
  assert.equal(value(query(revived, power(b))), D);
  assert.equal(value(query(revived, immunity(b))), T);
});

test('Act produces concrete institutional facts during the query and contends with observations', () => {
  const rules = [
    norm(1n, duty(a), RequireAction(Atom('notice', anyone, forum))),
    rule(2n, Act(notice), RequireAction(storm)),
    norm(3n, power(b), RequireRelation(duty(a))),
  ];
  const inactive = context(rules, [[storm, false]]);
  assert.equal(value(query(inactive, power(b))), N);
  assert.deepEqual(value(queryAll(inactive)).emittedActions, []);

  const active = value(observe(storm, true, inactive));
  assert.equal(value(query(active, power(b))), T);
  assert.deepEqual(value(queryAll(active)).emittedActions, [notice]);
  assert.equal(active.observations.has(notice), false);

  const contention = value(observe(notice, false, inactive));
  checkError(queryAll(contention), { tag: 'ContentiousObservation', ruleId: [forum, 2n], action: notice });
  const external = context([norm(1n, duty(a), RequireAction(notice))], [[notice, true]]);
  assert.equal(value(query(external, duty(a))), T);
  assert.deepEqual(value(queryAll(external)).emittedActions, []);
});

test('validation enforces category order, authority, integrity, and grounded scope', () => {
  const missingBeforeShape = context([norm(1n, duty(b), RequireAction(a))], [[Joint(a, b), true]]);
  checkError(validate(missingBeforeShape), { tag: 'MissingObservations', actions: [a] });

  const phantom = context([norm(1n, duty(a), RequireRelation(duty(b)))]);
  checkError(validate(phantom), { tag: 'RequiringUndefinedRelation', ruleId: [forum, 1n], relation: duty(b) });

  const deed = Atom('order', court, forum);
  const overreach = addJurisdiction(authority(court, 20n, []), context([rule(1n, Act(deed))]));
  checkError(validate(overreach), { tag: 'UnauthorizedInstitutionalAction', ruleId: [forum, 1n], action: deed });

  const compound = Joint(notice, notice);
  checkError(validate(context([rule(1n, Act(compound))])), {
    tag: 'NonAtomicInstitutionalAction', ruleId: [forum, 1n], action: compound,
  });
  checkError(validate(context([norm(1n, duty(Joint(a, Negate(a))))])), {
    tag: 'InconsistentDuties', ruleId: [forum, 1n],
  });
});

test('cycles identify only participating rule IDs, including defeat and producer edges', () => {
  const mixed = context([
    norm(3n, power(b), RequireRelation(duty(a))),
    norm(2n, duty(a), RequireAction(notice)),
    rule(1n, Act(notice), RequireRelation(duty(a))),
  ]);
  checkError(validate(mixed), { tag: 'CyclicDependencies', ruleIds: [[forum, 1n], [forum, 2n]] });

  const defeatCycle = context([norm(1n, duty(a)), norm(2n, duty(Negate(a)), RequireRelation(duty(a)))]);
  checkError(validate(defeatCycle), { tag: 'CyclicDependencies', ruleIds: [[forum, 1n], [forum, 2n]] });
});

test('a termination power requires active delivery duty and positive factual prerequisites', () => {
  const pastGrace = Atom('grace missed', forum, forum);
  const unexcused = Atom('delay unexcused', forum, forum);
  const suspended = Atom('delivery suspended', forum, forum);
  const termination = relation(Power, Atom('terminate', 'buyer', forum), 'buyer', 'seller');
  const rules = [
    norm(10n, duty(a)),
    norm(20n, termination, And(RequireRelation(duty(a)), And(RequireAction(pastGrace), RequireAction(unexcused)))),
    norm(30n, privilege(Negate(a)), RequireAction(suspended)),
  ];

  const excused = context(rules, [[pastGrace, true], [unexcused, false], [suspended, true]]);
  assert.equal(value(query(excused, duty(a))), D);
  assert.equal(value(query(excused, termination)), N);
  const resumed = value(observe(suspended, false, excused));
  assert.equal(value(query(resumed, duty(a))), T);
  assert.equal(value(query(resumed, termination)), N);
  const qualifies = value(observe(unexcused, true, resumed));
  assert.equal(value(query(qualifies, termination)), T);
});

test('the snapshot exposes only emitted deeds, sorted and deduplicated', () => {
  const archive = Atom('archive', forum, forum);
  const dormant = Atom('ignored', forum, forum);
  const snapshot = value(queryAll(context([
    rule(1n, Act(notice)), rule(2n, Act(archive)), rule(3n, Act(notice)),
    rule(4n, Act(dormant), Never),
  ])));
  assert.equal(snapshot.size, 0);
  assert.deepEqual(snapshot.emittedActions, [archive, notice]);
});
