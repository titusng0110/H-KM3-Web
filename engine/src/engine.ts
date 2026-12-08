import {Action, Agent, Element, JuralRelation, Jurisdiction, JurisdictionId, M3, ObservationError, Priority, Result, Rule, RuleId, ValidationError,
  T, F, U, andK, orK, notM3, ok, err, actionKey, ruleKey, compareAction, compareString, jointComponents, negateAction, normalizeAction, sameAction} from './syntax.js';

/** Contexts are immutable snapshots: updates return a fresh context. */
export interface Context { readonly jurisdictionRegistry: ReadonlyMap<JurisdictionId, Jurisdiction>; readonly observations: ReadonlyMap<string, {readonly action: Action; readonly value: boolean}> }
export const emptyContext: Context = {jurisdictionRegistry: new Map(), observations: new Map()};
function assertPriority(p: Priority): void {
  if (!Number.isInteger(p) || p < -2147483648 || p > 2147483647) throw new RangeError('Priority must be a signed 32-bit integer');
}
export function addJurisdiction(authority: Jurisdiction, context: Context): Context {
  assertPriority(authority.jurisdictionPriority);
  for (const rule of authority.rules) assertPriority(rule.rulePriority);
  const copy = structuredClone(authority);
  const deduplicated = [...new Map(copy.rules.map(rule => [ruleKey(rule), rule])).values()];
  const registry = new Map(context.jurisdictionRegistry);
  registry.set(copy.jurisdictionId, {...copy, rules: deduplicated});
  return {jurisdictionRegistry: registry, observations: context.observations};
}
export function observe(action: Action, value: boolean, context: Context): Result<Context, ObservationError> {
  if (typeof value !== 'boolean') throw new TypeError('An observation must be a boolean');
  if (action.tag !== 'Atom') return err({tag: 'NonAtomicObservation', action});
  const copy = structuredClone(action);
  const observations = new Map(context.observations); observations.set(actionKey(copy), {action: copy, value});
  return ok({jurisdictionRegistry: context.jurisdictionRegistry, observations});
}
type Kind = 'Conduct' | 'Competence';
interface Key {kind: Kind; action: Action; actor: Agent; affected: Agent; jurisdiction: JurisdictionId}
interface Position {relation: Key; affirmative: boolean}
interface IndexedRule {id: RuleId; authorityPriority: Priority; rule: Rule; position: Position}
interface RuleIndex {rules: IndexedRule[]; buckets: Map<string, IndexedRule[]>; prerequisites: Map<string, RuleId[]>}
const bucket = (key: Key): string => JSON.stringify([key.kind, key.actor, key.affected, key.jurisdiction]);
const prereqKey = (key: Key, action: Action): string => JSON.stringify([key.kind, key.jurisdiction, actionKey(action)]);
const idKey = (id: RuleId): string => JSON.stringify(id);
const withAction = (key: Key, action: Action): Key => ({...key, action});
function normalizeRelation(r: JuralRelation): Position {
  const action = normalizeAction(r.action);
  const kind = r.relationType === 'Duty' || r.relationType === 'Privilege' ? 'Conduct' : 'Competence';
  const immunity = r.relationType === 'Immunity';
  return {relation: {kind, action: r.relationType === 'Privilege' ? negateAction(action) : action,
    actor: immunity ? r.counterparty : r.holder, affected: immunity ? r.holder : r.counterparty, jurisdiction: r.jurisdiction},
    affirmative: r.relationType === 'Duty' || r.relationType === 'Power'};
}
const coveredActions = (p: Position): Action[] => p.affirmative ? jointComponents(p.relation.action) : [p.relation.action];
const queryActions = (a: Action): Action[] => a.tag === 'Joint' ? [a, ...jointComponents(a)] : [a];
const sameKeyScope = (a: Key, b: Key): boolean => bucket(a) === bucket(b);
function covers(request: Key, position: Position): boolean {
  return sameKeyScope(request, position.relation) && (position.affirmative ? jointComponents(position.relation.action).some(a => sameAction(a, request.action)) : sameAction(request.action, position.relation.action));
}
const higher = (a: IndexedRule, b: IndexedRule): boolean => a.authorityPriority > b.authorityPriority || (a.authorityPriority === b.authorityPriority && a.id[1] > b.id[1]);
function append<K,V>(map: Map<K,V[]>, key: K, value: V): void { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); }
function indexRules(context: Context): RuleIndex {
  const rules: IndexedRule[] = [];
  const jurisdictions = [...context.jurisdictionRegistry.values()].sort((a,b) => compareString(a.jurisdictionId,b.jurisdictionId));
  for (const authority of jurisdictions) for (const rule of [...authority.rules].sort((a,b) => a.rulePriority-b.rulePriority)) {
    rules.push({id: [authority.jurisdictionId, rule.rulePriority], authorityPriority: authority.jurisdictionPriority, rule, position: normalizeRelation(rule.conclusion)});
  }
  const buckets = new Map<string, IndexedRule[]>(), prerequisites = new Map<string, RuleId[]>();
  for (const rule of rules) {
    append(buckets, bucket(rule.position.relation), rule);
    for (const action of coveredActions(rule.position)) append(prerequisites, prereqKey(rule.position.relation, action), rule.id);
  }
  return {rules, buckets, prerequisites};
}
const bucketRules = (index: RuleIndex, key: Key): IndexedRule[] => index.buckets.get(bucket(key)) ?? [];
function referencedRelations(condition: Element): JuralRelation[] {
  switch(condition.tag) {
    case 'RequireRelation': return [condition.relation];
    case 'AndK': case 'OrK': return [...referencedRelations(condition.left), ...referencedRelations(condition.right)];
    case 'NotM3': return referencedRelations(condition.condition);
    default: return [];
  }
}
function atoms(action: Action): Action[] {
  switch(action.tag) {
    case 'Atom': return [action];
    case 'Negate': return atoms(action.action);
    case 'Joint': case 'Elective': return [...atoms(action.left), ...atoms(action.right)];
  }
}
function conditionAtoms(condition: Element): Action[] {
  switch(condition.tag) {
    case 'RequireAction': return atoms(condition.action);
    case 'AndK': case 'OrK': return [...conditionAtoms(condition.left), ...conditionAtoms(condition.right)];
    case 'NotM3': return conditionAtoms(condition.condition);
    default: return [];
  }
}
function missingObservations(context: Context, actions: Action[]): ValidationError | undefined {
  const unique = [...new Map(actions.map(a => [actionKey(a), a])).values()].filter(a => !context.observations.has(actionKey(a))).sort(compareAction);
  return unique.length ? {tag: 'MissingObservations', actions: unique} : undefined;
}
function conflictScope(action: Action, lower: Position, upper: Position): Action | undefined {
  const requested = withAction(lower.relation, action);
  if (!covers(requested, lower)) return undefined;
  if (lower.affirmative !== upper.affirmative && covers(requested, upper)) return action;
  const opposite = negateAction(action);
  if (requested.kind === 'Conduct' && lower.affirmative && upper.affirmative && covers(withAction(requested, opposite), upper)) return opposite;
  return undefined;
}
const rulesConflict = (a: IndexedRule, b: IndexedRule): boolean => coveredActions(a.position).some(action => conflictScope(action, a.position, b.position) !== undefined);
type Exclusion = {relation: Key; components: Action[]};
function jointExclusions(rule: IndexedRule): Exclusion[] {
  const p = rule.position, relation = p.relation;
  if (!p.affirmative) return relation.action.tag === 'Joint' ? [{relation, components: jointComponents(relation.action)}] : [];
  if (relation.kind !== 'Conduct') return [];
  return coveredActions(p).flatMap(component => { const excluded = negateAction(component); return excluded.tag === 'Joint' ? [{relation: withAction(relation, component), components: jointComponents(excluded)}] : []; });
}
const supports = (key: Key, action: Action, rule: IndexedRule): boolean => rule.position.affirmative && covers(withAction(key, action), rule.position);
const allSupported = (key: Key, components: Action[], rules: IndexedRule[]): boolean => components.every(action => rules.some(rule => supports(key, action, rule)));
function possibleJointDefeaters(rules: IndexedRule[], exclusion: IndexedRule): IndexedRule[] {
  const higherRules = rules.filter(rule => higher(rule, exclusion));
  return jointExclusions(exclusion).flatMap(({relation, components}) => allSupported(relation, components, higherRules) ? higherRules.filter(rule => components.some(action => supports(relation, action, rule))) : []);
}
type ComponentDefeater = {exclusion: IndexedRule; action: Action; supporters: {action: Action; rules: IndexedRule[]}[]};
function potentialComponentDefeaters(index: RuleIndex, dependent: IndexedRule, requestedAction: Action): ComponentDefeater[] {
  if (!dependent.position.affirmative) return [];
  const higherRules = bucketRules(index, dependent.position.relation).filter(r => higher(r, dependent));
  return higherRules.flatMap(exclusion => jointExclusions(exclusion).flatMap(({relation, components}) => {
    if (!components.some(c => sameAction(c, requestedAction))) return [];
    const supporters = components.filter(c => !sameAction(c, requestedAction)).map(action => ({action, rules: higherRules.filter(r => supports(relation, action, r))}));
    return supporters.every(group => group.rules.length > 0) ? [{exclusion, action: relation.action, supporters}] : [];
  }));
}
function dependencyTargets(index: RuleIndex, dependent: IndexedRule): RuleId[] {
  const dependencies = new Map<string, RuleId>();
  const add = (id: RuleId): void => {dependencies.set(idKey(id), id);};
  for (const relation of referencedRelations(dependent.rule.condition)) {
    const key = normalizeRelation(relation).relation;
    for (const action of queryActions(key.action)) for (const id of index.prerequisites.get(prereqKey(key, action)) ?? []) add(id);
  }
  const group = bucketRules(index, dependent.position.relation);
  for (const candidate of group) if (higher(candidate, dependent) && rulesConflict(dependent, candidate)) add(candidate.id);
  for (const candidate of possibleJointDefeaters(group, dependent)) add(candidate.id);
  if (dependent.position.affirmative) for (const action of coveredActions(dependent.position)) for (const candidate of potentialComponentDefeaters(index, dependent, action)) {
    add(candidate.exclusion.id); for (const supporters of candidate.supporters) for (const rule of supporters.rules) add(rule.id);
  }
  return [...dependencies.values()].sort(compareRuleId);
}
const compareRuleId = (a: RuleId,b: RuleId): number => compareString(a[0], b[0]) || a[1]-b[1];
/** Return the first cyclic strongly connected component in dependency order. */
function cyclicDependencies(index: RuleIndex): RuleId[] | undefined {
  const byId = new Map(index.rules.map(r => [idKey(r.id), r]));
  const indices = new Map<string, number>(), low = new Map<string, number>();
  const active = new Set<string>(), stack: string[] = [];
  let next = 0; const cycles: RuleId[][] = [];
  function visit(rule: IndexedRule): void {
    const key = idKey(rule.id); indices.set(key, next); low.set(key, next++); stack.push(key); active.add(key);
    const targets = dependencyTargets(index, rule);
    for (const target of targets) {
      const targetKey = idKey(target), targetRule = byId.get(targetKey);
      if (!targetRule) continue;
      if (!indices.has(targetKey)) { visit(targetRule); low.set(key, Math.min(low.get(key)!, low.get(targetKey)!)); }
      else if (active.has(targetKey)) low.set(key, Math.min(low.get(key)!, indices.get(targetKey)!));
    }
    if (low.get(key) === indices.get(key)) {
      const members: RuleId[] = []; let member: string;
      do { member = stack.pop()!; active.delete(member); members.push(byId.get(member)!.id); } while (member !== key);
      if (members.length > 1 || targets.some(id => idKey(id) === key)) cycles.push(members.sort(compareRuleId));
    }
  }
  for (const rule of index.rules) if (!indices.has(idKey(rule.id))) visit(rule);
  return cycles[0];
}
function compareKey(a: Key, b: Key): number {
  return (a.kind === b.kind ? 0 : a.kind === 'Conduct' ? -1 : 1) || compareAction(a.action, b.action) || compareString(a.actor,b.actor) || compareString(a.affected,b.affected) || compareString(a.jurisdiction,b.jurisdiction);
}
const keyIdentity = (key: Key): string => JSON.stringify([key.kind, actionKey(key.action), key.actor, key.affected, key.jurisdiction]);
const dutyFromKey = (key: Key): JuralRelation => ({relationType:'Duty', action:key.action, holder:key.actor, counterparty:key.affected, jurisdiction:key.jurisdiction});
function validateWithIndex(context: Context, index: RuleIndex): Result<void, ValidationError> {
  const registry = context.jurisdictionRegistry;
  const jurisdictions = [...registry.values()].sort((a,b) => compareString(a.jurisdictionId,b.jurisdictionId));
  const ranks = jurisdictions.map(j => j.jurisdictionPriority).sort((a,b) => a-b);
  for (let i=1;i<ranks.length;i++) if (ranks[i] === ranks[i-1]) return err({tag:'DuplicateJurisdictionPriority',priority:ranks[i]!});
  for (const jurisdiction of jurisdictions) {
    const local = jurisdiction.rules.map(r => r.rulePriority).sort((a,b) => a-b);
    for (let i=1;i<local.length;i++) if (local[i] === local[i-1]) return err({tag:'DuplicatePriority',jurisdictionId:jurisdiction.jurisdictionId,priority:local[i]!});
  }
  for (const rule of index.rules) for (const relation of [rule.rule.conclusion, ...referencedRelations(rule.rule.condition)])
    if (!registry.has(relation.jurisdiction)) return err({tag:'UnknownJurisdiction',jurisdictionId:relation.jurisdiction});
  const cycle = cyclicDependencies(index); if (cycle) return err({tag:'CyclicDependencies',ruleIds:cycle});
  const missing = missingObservations(context, index.rules.flatMap(r => conditionAtoms(r.rule.condition))); if (missing) return err(missing);
  const candidates = new Map<string, Key>();
  for (const rule of index.rules) if (rule.position.affirmative && rule.position.relation.kind === 'Conduct')
    for (const action of coveredActions(rule.position)) {const key = withAction(rule.position.relation,action); candidates.set(keyIdentity(key),key);}
  for (const key of [...candidates.values()].sort(compareKey)) {
    const opposite = withAction(key,negateAction(key.action));
    if (detachedValue(context,index,key) === T && detachedValue(context,index,opposite) === T)
      return err({tag:'InconsistentDuties',duty:dutyFromKey(key),oppositeDuty:dutyFromKey(opposite)});
  }
  return ok(undefined);
}
export function validate(context: Context): Result<void, ValidationError> { return validateWithIndex(context,indexRules(context)); }
export function query(context: Context, relation: JuralRelation): Result<boolean, ValidationError> {
  const index = indexRules(context), validation = validateWithIndex(context,index);
  if (!validation.ok) return validation;
  if (!context.jurisdictionRegistry.has(relation.jurisdiction)) return err({tag:'UnknownJurisdiction',jurisdictionId:relation.jurisdiction});
  return ok(relationHolds(context,index,relation));
}
export function evalElement(context: Context, condition: Element): Result<M3, ValidationError> {
  const index = indexRules(context), validation = validateWithIndex(context,index);
  if (!validation.ok) return validation;
  for (const relation of referencedRelations(condition)) if (!context.jurisdictionRegistry.has(relation.jurisdiction)) return err({tag:'UnknownJurisdiction',jurisdictionId:relation.jurisdiction});
  const missing = missingObservations(context,conditionAtoms(condition)); if (missing) return err(missing);
  return ok(evaluateCondition(context,index,condition));
}
function relationHolds(context: Context, index: RuleIndex, relation: JuralRelation): boolean {
  const position = normalizeRelation(relation);
  return detachedValue(context,index,position.relation) === (position.affirmative ? T : F);
}
function detachedValue(context: Context, index: RuleIndex, requested: Key): M3 {
  const candidates = bucketRules(index,requested).filter(r => covers(requested,r.position)).sort((a,b) => higher(a,b) ? -1 : higher(b,a) ? 1 : 0);
  const winner = candidates.find(r => ruleEffectiveForAction(context,index,requested.action,r));
  if (winner) return winner.position.affirmative ? T : F;
  if (requested.action.tag === 'Joint') return jointComponents(requested.action).reduce<M3>((value,action) => andK(value,detachedValue(context,index,withAction(requested,action))),T);
  return U;
}
function ruleEffectiveForAction(context: Context, index: RuleIndex, requestedAction: Action, rule: IndexedRule): boolean {
  if (evaluateCondition(context,index,rule.rule.condition) !== T) return false;
  const higherRules = bucketRules(index,rule.position.relation).filter(candidate => higher(candidate,rule));
  for (const candidate of higherRules) {
    const conflict = conflictScope(requestedAction,rule.position,candidate.position);
    if (conflict !== undefined && ruleEffectiveForAction(context,index,conflict,candidate)) return false;
  }
  for (const {relation,components} of jointExclusions(rule)) {
    if (sameAction(requestedAction,relation.action) && allSupported(relation,components,higherRules) &&
      components.every(component => higherRules.some(candidate => supports(relation,component,candidate) && ruleEffectiveForAction(context,index,component,candidate)))) return false;
  }
  for (const {exclusion,action,supporters} of potentialComponentDefeaters(index,rule,requestedAction)) {
    if (ruleEffectiveForAction(context,index,action,exclusion) && supporters.every(group => group.rules.some(candidate => ruleEffectiveForAction(context,index,group.action,candidate)))) return false;
  }
  return true;
}
function actionOccurred(context: Context, action: Action): boolean {
  switch(action.tag) {
    case 'Atom': return context.observations.get(actionKey(action))!.value;
    case 'Joint': return actionOccurred(context,action.left) && actionOccurred(context,action.right);
    case 'Elective': return actionOccurred(context,action.left) || actionOccurred(context,action.right);
    case 'Negate': return !actionOccurred(context,action.action);
  }
}
function evaluateCondition(context: Context, index: RuleIndex, condition: Element): M3 {
  switch(condition.tag) {
    case 'Always': return T;
    case 'Never': return F;
    case 'RequireAction': return actionOccurred(context,condition.action) ? T : F;
    case 'RequireRelation': return relationHolds(context,index,condition.relation) ? T : F;
    case 'AndK': return andK(evaluateCondition(context,index,condition.left),evaluateCondition(context,index,condition.right));
    case 'OrK': return orK(evaluateCondition(context,index,condition.left),evaluateCondition(context,index,condition.right));
    case 'NotM3': return notM3(evaluateCondition(context,index,condition.condition));
  }
}
