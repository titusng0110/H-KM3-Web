import { createInterface } from 'node:readline';
import { inspect, isDeepStrictEqual } from 'node:util';
import * as engine from '../../dist/index.js';
import { compareAction } from '../../dist/algebra.js';

const kinds = [engine.Duty, engine.Privilege, engine.Power, engine.Immunity];
const statuses = [engine.T, engine.D, engine.N, engine.U];

function decodeAction([tag, a, b, c]) {
  switch (tag) {
    case 0: return engine.Atom(a, b, c);
    case 1: return engine.Joint(decodeAction(a), decodeAction(b));
    case 2: return engine.Elective(decodeAction(a), decodeAction(b));
    case 3: return engine.Negate(decodeAction(a));
    default: throw new Error('Unknown action tag ' + tag);
  }
}

function encodeAction(action) {
  switch (action.tag) {
    case 'Atom': return [0, action.name, action.actor, action.grounding];
    case 'Joint': return [1, encodeAction(action.left), encodeAction(action.right)];
    case 'Elective': return [2, encodeAction(action.left), encodeAction(action.right)];
    case 'Negate': return [3, encodeAction(action.action)];
    default: throw new Error('Unknown action ' + action.tag);
  }
}

function decodeRelation([kind, deed, holder, counterparty, jurisdiction]) {
  return { relationType: kinds[kind], action: decodeAction(deed), holder, counterparty, jurisdiction };
}

function encodeRelation(relation) {
  return [
    kinds.indexOf(relation.relationType), encodeAction(relation.action),
    relation.holder, relation.counterparty, relation.jurisdiction,
  ];
}

function decodeElement([tag, a, b]) {
  switch (tag) {
    case 0: return engine.Always;
    case 1: return engine.Never;
    case 2: return engine.RequireAction(decodeAction(a));
    case 3: return engine.RequireRelation(decodeRelation(a));
    case 4: return engine.And(decodeElement(a), decodeElement(b));
    case 5: return engine.Or(decodeElement(a), decodeElement(b));
    case 6: return engine.Not(decodeElement(a));
    default: throw new Error('Unknown condition tag ' + tag);
  }
}

function decodeRule([priority, condition, [tag, payload]]) {
  let conclusion;
  if (tag === 0) conclusion = engine.Rel(decodeRelation(payload));
  else if (tag === 1) conclusion = engine.Act(decodeAction(payload));
  else throw new Error('Unknown conclusion tag ' + tag);
  return { rulePriority: BigInt(priority), condition: decodeElement(condition), conclusion };
}

function decodeObservation([deed, occurred]) {
  return [decodeAction(deed), occurred];
}

function decodeContext([authorities, observed]) {
  return {
    jurisdictionRegistry: new Map(authorities.map(([key, jurisdictionId, priority, rules]) => [key, {
      jurisdictionId, jurisdictionPriority: BigInt(priority), rules: rules.map(decodeRule),
    }])),
    observations: new Map(observed.map(decodeObservation)),
  };
}

function encodeObservation([deed, occurred]) {
  return [encodeAction(deed), occurred];
}

function wireInteger(value) {
  const asNumber = Number(value);
  return Number.isSafeInteger(asNumber) ? asNumber : value;
}

function encodeRuleId([jurisdictionId, priority]) {
  return [jurisdictionId, wireInteger(priority)];
}

function encodeError(error) {
  switch (error.tag) {
    case 'UnknownJurisdiction': return [0, error.jurisdictionId];
    case 'NonConcreteRelationParty': return [1, encodeRelation(error.relation)];
    case 'MissingObservations': return [2, error.actions.map(encodeAction)];
    case 'RequiringUndefinedRelation': return [3, encodeRuleId(error.ruleId), encodeRelation(error.relation)];
    case 'NonAtomicObservation': return [4, encodeAction(error.action)];
    case 'NonConcreteObservation': return [5, encodeAction(error.action)];
    case 'ContentiousObservation': return [6, encodeRuleId(error.ruleId), encodeAction(error.action)];
    case 'DuplicateJurisdictionPriority': return [7, wireInteger(error.priority)];
    case 'DuplicateRulePriority': return [8, error.jurisdictionId, wireInteger(error.priority)];
    case 'CyclicDependencies': return [9, error.ruleIds.map(encodeRuleId)];
    case 'InconsistentDuties': return [10, encodeRuleId(error.ruleId)];
    case 'NonAtomicInstitutionalAction': return [11, encodeRuleId(error.ruleId), encodeAction(error.action)];
    case 'UnauthorizedInstitutionalAction': return [12, encodeRuleId(error.ruleId), encodeAction(error.action)];
    case 'NonAtomicQuery': return [13, encodeRelation(error.relation)];
    default: throw new Error('Unknown validation error ' + error.tag);
  }
}

function encodeResult(result, encode) {
  return result.ok ? [1, encode(result.value)] : [0, encodeError(result.error)];
}

function encodeLegalState(state) {
  return Array.from(state, ([position, status]) => [encodeRelation(position), statuses.indexOf(status)]);
}

function simulate(encodedContext, updates, targets) {
  let context = decodeContext(encodedContext);

  for (const update of updates) {
    const [deed, occurred] = decodeObservation(update);
    const result = engine.observe(deed, occurred, context);
    if (!result.ok) return { actual: [0, encodeError(result.error)], accepted: false };
    context = result.value;
  }

  const legal = engine.queryAll(context);
  const facts = [...context.observations].sort(([left], [right]) => compareAction(left, right));
  return {
    actual: [
      1,
      facts.map(encodeObservation),
      encodeResult(legal, encodeLegalState),
      targets.map(target => encodeResult(engine.query(context, decodeRelation(target)), status => statuses.indexOf(status))),
    ],
    accepted: legal.ok,
  };
}

// The Haskell wire format uses arrays, strings, booleans and integers.
// Preserve large integer tokens before JSON.parse can round them, while
// consuming quoted tokens whole so names containing digits stay strings.
function parseFixture(line) {
  const safelyTagged = line.replace(/"(?:[^"\\]|\\.)*"|-?\d+/g, token => {
    if (token.startsWith('"') || Number.isSafeInteger(Number(token))) return token;
    return '{"$integer":"' + token + '"}';
  });
  return JSON.parse(safelyTagged, (_key, value) => {
    if (typeof value === 'object' && value !== null && typeof value.$integer === 'string') {
      return BigInt(value.$integer);
    }
    return value;
  });
}

const requiredCount = Number(process.argv[2]);
if (!Number.isSafeInteger(requiredCount) || requiredCount < 1) throw new Error('Supply a positive case count');

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const families = new Set();
let count = 0;
let successful = 0;
let randomCount = 0;
let randomSuccessful = 0;
for await (const line of lines) {
  const [index, family, context, updates, targets, expected] = parseFixture(line);
  if (index !== count) throw new Error('Expected case ' + count + ', got ' + index);
  const { actual, accepted } = simulate(context, updates, targets);
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(
      'Case ' + index + ' (' + family + ') disagreed\n' +
      'Haskell:    ' + inspect(expected, { depth: null, compact: true }) + '\n' +
      'TypeScript: ' + inspect(actual, { depth: null, compact: true }),
    );
  }

  count++;
  families.add(family);
  if (accepted) successful++;
  if (family.startsWith('random-')) {
    randomCount++;
    if (accepted) randomSuccessful++;
  }
}
if (count !== requiredCount) throw new Error('Expected ' + requiredCount + ' cases, checked ' + count);
console.log('Matched ' + count + ' Haskell and TypeScript snapshots across ' + families.size + ' simulation families.');
console.log('Compared ' + successful + ' successful snapshots, including ' + randomSuccessful +
  ' of ' + randomCount + ' randomized inputs.');
