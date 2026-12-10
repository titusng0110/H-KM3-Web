import {
  actionKey, atoms, compareAction, comparePriority, compareRelation, compareRule, compareString,
  dual, relationComponents, relationKey, ruleIdKey, sortedUnique,
} from './algebra.js';
import { dependencyOrder, type DependencyNode } from './graph.js';
import {
  anyone, err, matchesAgent, ok, StructuralMap, world,
  type Action, type AtomicAction, type Context, type Element, type HohfeldianType,
  type JuralRelation, type Jurisdiction, type Priority, type Result, type Rule, type RuleId,
  type ValidationError,
} from './syntax.js';

interface SourcedRule {
  readonly id: RuleId;
  readonly key: string;
  readonly sourcePriority: Priority;
  readonly rule: Rule;
  readonly requiredAtoms: readonly AtomicAction[];
  readonly requiredRelations: readonly JuralRelation[];
  readonly components: readonly JuralRelation[];
}

export interface DefeatPosition {
  readonly positionKey: string;
  readonly higherRules: readonly string[];
}

export interface PlannedRule {
  readonly key: string;
  readonly rule: Rule;
  readonly components: readonly JuralRelation[];
  readonly defeats: readonly (readonly DefeatPosition[])[];
}

export interface EvaluationPlan {
  readonly orderedRules: readonly PlannedRule[];
  readonly matchingInputs: ReadonlyMap<string, readonly AtomicAction[]>;
  readonly observations: StructuralMap<Action, boolean>;
}

type Producers = ReadonlyMap<string, readonly SourcedRule[]>;
type Conflicts = ReadonlyMap<string, readonly (readonly JuralRelation[])[]>;

function validateActionScope(context: Context, action: Action): Result<void> {
  for (const atom of atoms(action)) {
    const jurisdictionId = atom.grounding;
    if (jurisdictionId !== world && !context.jurisdictionRegistry.has(jurisdictionId)) {
      return err({ tag: 'UnknownJurisdiction', jurisdictionId });
    }
  }
  return ok(undefined);
}

export function validateRelationScope(context: Context, relation: JuralRelation): Result<void> {
  if (!context.jurisdictionRegistry.has(relation.jurisdiction)) {
    return err({ tag: 'UnknownJurisdiction', jurisdictionId: relation.jurisdiction });
  }
  const scope = validateActionScope(context, relation.action);
  if (!scope.ok) return scope;
  if (relation.holder === anyone || relation.counterparty === anyone) {
    return err({ tag: 'NonConcreteRelationParty', relation });
  }
  return ok(undefined);
}

function validateObservationShape(action: Action): Result<void> {
  if (action.tag !== 'Atom') return err({ tag: 'NonAtomicObservation', action });
  if (action.actor === anyone) return err({ tag: 'NonConcreteObservation', action });
  return ok(undefined);
}

/** Record a concrete fact without changing the original context. */
export function observe(action: Action, occurred: boolean, context: Context): Result<Context> {
  const scope = validateActionScope(context, action);
  if (!scope.ok) return scope;
  const shape = validateObservationShape(action);
  if (!shape.ok) return shape;
  return ok({
    ...context,
    observations: new StructuralMap(actionKey, [...context.observations, [action, occurred]]),
  });
}

function collectRequirements(
  condition: Element,
  requiredAtoms: AtomicAction[],
  requiredRelations: JuralRelation[],
): void {
  switch (condition.tag) {
    case 'Always':
    case 'Never': return;
    case 'RequireAction':
      for (const atom of atoms(condition.action)) requiredAtoms.push(atom);
      return;
    case 'RequireRelation':
      requiredRelations.push(condition.relation);
      return;
    case 'Not':
      collectRequirements(condition.condition, requiredAtoms, requiredRelations);
      return;
    case 'And':
    case 'Or':
      collectRequirements(condition.left, requiredAtoms, requiredRelations);
      collectRequirements(condition.right, requiredAtoms, requiredRelations);
  }
}

function sourceRules(registry: readonly (readonly [string, Jurisdiction])[]): SourcedRule[] {
  const sources: SourcedRule[] = [];
  for (const [, authority] of registry) {
    for (const rule of sortedUnique(authority.rules, compareRule)) {
      const id: RuleId = [authority.jurisdictionId, rule.rulePriority];
      const requiredAtoms: AtomicAction[] = [];
      const requiredRelations: JuralRelation[] = [];
      collectRequirements(rule.condition, requiredAtoms, requiredRelations);
      sources.push({
        id, key: ruleIdKey(id), sourcePriority: authority.jurisdictionPriority, rule,
        requiredAtoms, requiredRelations,
        components: rule.conclusion.tag === 'Rel' ? relationComponents(rule.conclusion.relation) : [],
      });
    }
  }
  return sources;
}

function checkRuleScope(context: Context, source: SourcedRule): Result<void> {
  const { conclusion } = source.rule;
  const scope = conclusion.tag === 'Rel'
    ? validateRelationScope(context, conclusion.relation)
    : validateActionScope(context, conclusion.action);
  if (!scope.ok) return scope;

  for (const action of source.requiredAtoms) {
    const result = validateActionScope(context, action);
    if (!result.ok) return result;
  }
  for (const relation of source.requiredRelations) {
    const result = validateRelationScope(context, relation);
    if (!result.ok) return result;
  }
  return ok(undefined);
}

function appendToIndex<K, V>(index: Map<K, V[]>, key: K, value: V): void {
  const values = index.get(key);
  if (values === undefined) index.set(key, [value]);
  else values.push(value);
}

function collectProducers(sources: readonly SourcedRule[]): {
  actionProducers: Producers;
  relationProducers: Producers;
  emittedCandidates: Action[];
} {
  const actionProducers = new Map<string, SourcedRule[]>();
  const relationProducers = new Map<string, SourcedRule[]>();
  const emittedCandidates: Action[] = [];
  for (const source of sources) {
    if (source.rule.conclusion.tag === 'Act') {
      const deed = source.rule.conclusion.action;
      appendToIndex(actionProducers, actionKey(deed), source);
      emittedCandidates.push(deed);
    }
    for (const position of source.components) appendToIndex(relationProducers, relationKey(position), source);
  }
  return { actionProducers, relationProducers, emittedCandidates };
}

function factInputs(
  sources: readonly SourcedRule[],
  observed: StructuralMap<Action, boolean>,
  emittedCandidates: readonly Action[],
): Result<ReadonlyMap<string, readonly AtomicAction[]>> {
  const facts = new Map<string, Action>();
  const deeds = new Map<string, AtomicAction[]>();
  const deedKey = (atom: AtomicAction): string => JSON.stringify([atom.name, atom.grounding]);
  for (const action of [...observed.keys(), ...emittedCandidates]) facts.set(actionKey(action), action);
  for (const action of facts.values()) {
    if (action.tag === 'Atom') appendToIndex(deeds, deedKey(action), action);
  }

  const missing: AtomicAction[] = [];
  const inputs = new Map<string, readonly AtomicAction[]>();
  const required = sortedUnique(sources.flatMap(source => source.requiredAtoms), compareAction);
  for (const pattern of required) {
    const key = actionKey(pattern);
    const fact = facts.get(key);
    if (pattern.actor === anyone) {
      const feed = deeds.get(deedKey(pattern));
      if (feed === undefined) missing.push(pattern);
      else inputs.set(key, feed.filter(deed => deed.actor !== anyone && matchesAgent(pattern.actor, deed.actor)));
    } else if (fact?.tag === 'Atom') {
      inputs.set(key, [fact]);
    } else {
      missing.push(pattern);
    }
  }
  return missing.length > 0 ? err({ tag: 'MissingObservations', actions: missing }) : ok(inputs);
}

function duplicatePriority(priorities: readonly Priority[]): Priority | undefined {
  const sorted = [...priorities].sort(comparePriority);
  return sorted.find((priority, index) => index > 0 && priority === sorted[index - 1]);
}

function incompatibilities(position: JuralRelation): JuralRelation[][] {
  const asDual = (relationType: HohfeldianType): JuralRelation =>
    ({ ...position, relationType, action: dual(position.action) });
  const swapParties = (relationType: HohfeldianType): JuralRelation =>
    ({ ...position, relationType, holder: position.counterparty, counterparty: position.holder });
  const opposes = (opposite: JuralRelation): JuralRelation[] =>
    sortedUnique([position, ...relationComponents(opposite)], compareRelation);

  switch (position.relationType) {
    case 'Duty': return [opposes(asDual('Duty')), opposes(asDual('Privilege'))];
    case 'Privilege': return [opposes(asDual('Duty'))];
    case 'Power': return [opposes(swapParties('Immunity'))];
    case 'Immunity': return [opposes(swapParties('Power'))];
  }
}

function groupKey(group: readonly JuralRelation[]): string {
  return JSON.stringify(group.map(relationKey));
}

function conflictIndex(sources: readonly SourcedRule[]): Conflicts {
  const groups = new Map<string, JuralRelation[]>();
  for (const position of sortedUnique(sources.flatMap(source => source.components), compareRelation)) {
    for (const group of incompatibilities(position)) groups.set(groupKey(group), group);
  }
  const byMember = new Map<string, JuralRelation[][]>();
  for (const group of groups.values()) {
    for (const member of group) appendToIndex(byMember, relationKey(member), group);
  }
  return byMember;
}

function outranks(higher: SourcedRule, lower: SourcedRule): boolean {
  if (higher.sourcePriority !== lower.sourcePriority) return higher.sourcePriority > lower.sourcePriority;
  return higher.rule.rulePriority > lower.rule.rulePriority;
}

function possibleDefeats(
  source: SourcedRule, producers: Producers, conflicts: Conflicts,
): DefeatPosition[][] {
  const owned = new Set(source.components.map(relationKey));
  const candidates = new Map<string, readonly JuralRelation[]>();
  for (const position of owned) {
    for (const group of conflicts.get(position) ?? []) candidates.set(groupKey(group), group);
  }
  const defeats: DefeatPosition[][] = [];
  for (const group of candidates.values()) {
    const keys = group.map(relationKey);
    const ownedMembers = keys.filter(key => owned.has(key));
    const singleOwnedMember = ownedMembers.length === 1 ? ownedMembers[0] : undefined;
    const higherSupport = keys.map(positionKey => ({
      positionKey,
      higherRules: positionKey === singleOwnedMember ? [] : (producers.get(positionKey) ?? [])
        .filter(other => outranks(other, source)).map(other => other.key),
    }));
    if (higherSupport.every(member => owned.has(member.positionKey) || member.higherRules.length > 0)) {
      defeats.push(higherSupport);
    }
  }
  return defeats;
}

function checkIntegrity(source: SourcedRule): Result<void> {
  const { conclusion } = source.rule;
  if (conclusion.tag === 'Act' && conclusion.action.tag !== 'Atom') {
    return err({ tag: 'NonAtomicInstitutionalAction', ruleId: source.id, action: conclusion.action });
  }
  if (conclusion.tag === 'Rel' && conclusion.relation.relationType === 'Duty') {
    const owned = new Set(source.components.map(relationKey));
    for (const position of source.components) {
      if (incompatibilities(position).some(group => group.every(member => owned.has(relationKey(member))))) {
        return err({ tag: 'InconsistentDuties', ruleId: source.id });
      }
    }
  }
  return ok(undefined);
}

function checkAuthority(context: Context, source: SourcedRule): Result<void> {
  const { conclusion } = source.rule;
  if (conclusion.tag !== 'Act' || conclusion.action.tag !== 'Atom') return ok(undefined);
  const action = conclusion.action;
  const outsideAuthority = (name: string): boolean => {
    if (name === world) return true;
    const other = context.jurisdictionRegistry.get(name);
    return other !== undefined && other.jurisdictionPriority > source.sourcePriority;
  };
  if (action.actor === anyone || outsideAuthority(action.actor) || outsideAuthority(action.grounding)) {
    return err({ tag: 'UnauthorizedInstitutionalAction', ruleId: source.id, action });
  }
  return ok(undefined);
}

export function prepare(context: Context): Result<EvaluationPlan> {
  const registry = [...context.jurisdictionRegistry].sort(([a], [b]) => compareString(a, b));
  const observations = new StructuralMap(actionKey, context.observations);
  const observed = [...observations].sort(([a], [b]) => compareAction(a, b));
  const sources = sourceRules(registry);

  // A. Scope and referential integrity.
  for (const [key, authority] of registry) {
    if (key !== authority.jurisdictionId) {
      return err({ tag: 'UnknownJurisdiction', jurisdictionId: authority.jurisdictionId });
    }
  }
  for (const source of sources) {
    const scope = checkRuleScope(context, source);
    if (!scope.ok) return scope;
  }
  for (const [action] of observed) {
    const scope = validateActionScope(context, action);
    if (!scope.ok) return scope;
  }
  const { actionProducers, relationProducers, emittedCandidates } = collectProducers(sources);
  const inputs = factInputs(sources, observations, emittedCandidates);
  if (!inputs.ok) return inputs;
  for (const source of sources) {
    for (const relation of source.requiredRelations) {
      if (!relationComponents(relation).every(part => relationProducers.has(relationKey(part)))) {
        return err({ tag: 'RequiringUndefinedRelation', ruleId: source.id, relation });
      }
    }
  }

  // B. Observation boundary.
  for (const [action] of observed) {
    const shape = validateObservationShape(action);
    if (!shape.ok) return shape;
  }
  for (const source of sources) {
    const { conclusion } = source.rule;
    if (conclusion.tag === 'Act' && observations.has(conclusion.action)) {
      return err({ tag: 'ContentiousObservation', ruleId: source.id, action: conclusion.action });
    }
  }

  // C. Priority and graph invariants.
  const duplicateSource = duplicatePriority(registry.map(([, authority]) => authority.jurisdictionPriority));
  if (duplicateSource !== undefined) {
    return err({ tag: 'DuplicateJurisdictionPriority', priority: duplicateSource });
  }
  for (const [, authority] of registry) {
    const distinct = sortedUnique(authority.rules, compareRule);
    const duplicate = duplicatePriority(distinct.map(rule => rule.rulePriority));
    if (duplicate !== undefined) {
      return err({ tag: 'DuplicateRulePriority', jurisdictionId: authority.jurisdictionId, priority: duplicate });
    }
  }

  const conflicts = conflictIndex(sources);
  const plans = new Map<string, PlannedRule>();
  const graph = new Map<string, DependencyNode>();
  for (const source of sources) {
    const defeats = possibleDefeats(source, relationProducers, conflicts);
    plans.set(source.key, { key: source.key, rule: source.rule, components: source.components, defeats });
    const dependencies = new Set<string>();
    for (const required of source.requiredAtoms) {
      for (const fact of inputs.value.get(actionKey(required)) ?? []) {
        for (const producer of actionProducers.get(actionKey(fact)) ?? []) dependencies.add(producer.key);
      }
    }
    for (const relation of source.requiredRelations) {
      for (const part of relationComponents(relation)) {
        for (const producer of relationProducers.get(relationKey(part)) ?? []) dependencies.add(producer.key);
      }
    }
    for (const group of defeats) {
      for (const member of group) {
        for (const higher of member.higherRules) dependencies.add(higher);
      }
    }
    graph.set(source.key, { id: source.id, dependencies });
  }
  const order = dependencyOrder(graph);
  if (!order.ok) return order;

  // D. Normative and action integrity.
  for (const source of sources) {
    const integrity = checkIntegrity(source);
    if (!integrity.ok) return integrity;
  }

  // E. Institutional authority.
  for (const source of sources) {
    const authority = checkAuthority(context, source);
    if (!authority.ok) return authority;
  }

  return ok({
    orderedRules: order.value.map(key => plans.get(key)!),
    matchingInputs: inputs.value,
    observations,
  });
}

export function validate(context: Context): Result<void> {
  const result = prepare(context);
  return result.ok ? ok(undefined) : result;
}
