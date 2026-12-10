import {
  Elective, Joint, Negate,
  type Action, type AtomicAction, type Conclusion, type Element, type JuralRelation,
  type Priority, type Rule, type RuleId,
} from './syntax.js';

const actionOrder = { Atom: 0, Joint: 1, Elective: 2, Negate: 3 };
const relationOrder = { Duty: 0, Privilege: 1, Power: 2, Immunity: 3 };
const elementOrder = { Always: 0, Never: 1, RequireAction: 2, RequireRelation: 3, And: 4, Or: 5, Not: 6 };

/** Haskell orders strings by code point, including characters outside the BMP. */
export function compareString(left: string, right: string): number {
  if (left === right) return 0;
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    const first = left.codePointAt(i)!;
    const second = right.codePointAt(j)!;
    if (first !== second) return first < second ? -1 : 1;
    i += first > 0xffff ? 2 : 1;
    j += second > 0xffff ? 2 : 1;
  }
  return i === left.length ? -1 : 1;
}

export function comparePriority(left: Priority, right: Priority): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function compareRuleId(left: RuleId, right: RuleId): number {
  return compareString(left[0], right[0]) || comparePriority(left[1], right[1]);
}

export function compareAction(left: Action, right: Action): number {
  const order = actionOrder[left.tag] - actionOrder[right.tag];
  if (order !== 0) return order;

  if (left.tag === 'Atom' && right.tag === 'Atom') {
    return compareString(left.name, right.name)
      || compareString(left.actor, right.actor)
      || compareString(left.grounding, right.grounding);
  }
  if (left.tag === 'Negate' && right.tag === 'Negate') {
    return compareAction(left.action, right.action);
  }
  if ((left.tag === 'Joint' || left.tag === 'Elective') &&
      (right.tag === 'Joint' || right.tag === 'Elective')) {
    return compareAction(left.left, right.left) || compareAction(left.right, right.right);
  }
  throw new Error('Unreachable action comparison');
}

export function compareRelation(left: JuralRelation, right: JuralRelation): number {
  return relationOrder[left.relationType] - relationOrder[right.relationType]
    || compareAction(left.action, right.action)
    || compareString(left.holder, right.holder)
    || compareString(left.counterparty, right.counterparty)
    || compareString(left.jurisdiction, right.jurisdiction);
}

function compareElement(left: Element, right: Element): number {
  const order = elementOrder[left.tag] - elementOrder[right.tag];
  if (order !== 0) return order;
  if (left.tag === 'Always' || left.tag === 'Never') return 0;
  if (left.tag === 'RequireAction' && right.tag === 'RequireAction') {
    return compareAction(left.action, right.action);
  }
  if (left.tag === 'RequireRelation' && right.tag === 'RequireRelation') {
    return compareRelation(left.relation, right.relation);
  }
  if (left.tag === 'Not' && right.tag === 'Not') {
    return compareElement(left.condition, right.condition);
  }
  if ((left.tag === 'And' || left.tag === 'Or') && (right.tag === 'And' || right.tag === 'Or')) {
    return compareElement(left.left, right.left) || compareElement(left.right, right.right);
  }
  throw new Error('Unreachable condition comparison');
}

function compareConclusion(left: Conclusion, right: Conclusion): number {
  if (left.tag === 'Rel') return right.tag === 'Rel' ? compareRelation(left.relation, right.relation) : -1;
  return right.tag === 'Act' ? compareAction(left.action, right.action) : 1;
}

export function compareRule(left: Rule, right: Rule): number {
  return comparePriority(left.rulePriority, right.rulePriority)
    || compareElement(left.condition, right.condition)
    || compareConclusion(left.conclusion, right.conclusion);
}

export function sortedUnique<T>(items: Iterable<T>, compare: (left: T, right: T) => number): T[] {
  const sorted = [...items].sort(compare);
  return sorted.filter((item, index) => index === 0 || compare(sorted[index - 1]!, item) !== 0);
}

function actionShape(action: Action): unknown {
  switch (action.tag) {
    case 'Atom': return [action.tag, action.name, action.actor, action.grounding];
    case 'Negate': return [action.tag, actionShape(action.action)];
    case 'Joint':
    case 'Elective': return [action.tag, actionShape(action.left), actionShape(action.right)];
  }
}

export function actionKey(action: Action): string {
  return JSON.stringify(actionShape(action));
}

export function relationKey(relation: JuralRelation): string {
  return JSON.stringify([
    relation.relationType, actionShape(relation.action),
    relation.holder, relation.counterparty, relation.jurisdiction,
  ]);
}

export function ruleIdKey(id: RuleId): string {
  return JSON.stringify([id[0], id[1].toString()]);
}

function parts(kind: 'Joint' | 'Elective', action: Action): Action[] {
  if (action.tag !== kind) return [action];
  return [...parts(kind, action.left), ...parts(kind, action.right)];
}

function combine(kind: 'Joint' | 'Elective', left: Action, right: Action): Action {
  const components = sortedUnique([...parts(kind, left), ...parts(kind, right)], compareAction);
  const makeAction = kind === 'Joint' ? Joint : Elective;
  // Each operand supplies at least one term.
  let action = components[components.length - 1]!;
  for (let i = components.length - 2; i >= 0; i--) {
    action = makeAction(components[i]!, action);
  }
  return action;
}

/** The dual of a normalized action. */
export function dual(action: Action): Action {
  switch (action.tag) {
    case 'Atom': return Negate(action);
    case 'Negate': return action.action;
    case 'Joint': return combine('Elective', dual(action.left), dual(action.right));
    case 'Elective': return combine('Joint', dual(action.left), dual(action.right));
  }
}

export function normalizeAction(action: Action): Action {
  switch (action.tag) {
    case 'Atom': return action;
    case 'Negate': return dual(normalizeAction(action.action));
    case 'Joint':
    case 'Elective': return combine(action.tag, normalizeAction(action.left), normalizeAction(action.right));
  }
}

export function equivalentAction(left: Action, right: Action): boolean {
  return compareAction(normalizeAction(left), normalizeAction(right)) === 0;
}

export function normalizeRelation(relation: JuralRelation): JuralRelation {
  return { ...relation, action: normalizeAction(relation.action) };
}

export function relationComponents(relation: JuralRelation): JuralRelation[] {
  const canonical = normalizeRelation(relation);
  if (canonical.relationType === 'Duty' || canonical.relationType === 'Power') {
    return parts('Joint', canonical.action).map(action => ({ ...canonical, action }));
  }
  return [canonical];
}

export function atoms(action: Action): AtomicAction[] {
  switch (action.tag) {
    case 'Atom': return [action];
    case 'Negate': return atoms(action.action);
    case 'Joint':
    case 'Elective': return [...atoms(action.left), ...atoms(action.right)];
  }
}
