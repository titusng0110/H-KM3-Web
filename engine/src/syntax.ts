/** The public vocabulary of a single H-KM3 snapshot. */
export type Agent = string;
export type JurisdictionId = string;
/** A signed 32-bit integer, checked when a jurisdiction is registered. */
export type Priority = number;

export type Action =
  | { readonly tag: 'Atom'; readonly name: string; readonly agent: Agent | null }
  | { readonly tag: 'Joint' | 'Elective'; readonly left: Action; readonly right: Action }
  | { readonly tag: 'Negate'; readonly action: Action };
export const Atom = (name: string, agent: Agent | null = null): Action => ({tag: 'Atom', name, agent});
export const Joint = (left: Action, right: Action): Action => ({tag: 'Joint', left, right});
export const Elective = (left: Action, right: Action): Action => ({tag: 'Elective', left, right});
export const Negate = (action: Action): Action => ({tag: 'Negate', action});
export type HohfeldianType = 'Duty' | 'Privilege' | 'Power' | 'Immunity';
export const Duty = 'Duty', Privilege = 'Privilege', Power = 'Power', Immunity = 'Immunity';
export interface JuralRelation {
  readonly relationType: HohfeldianType; readonly action: Action; readonly holder: Agent;
  readonly counterparty: Agent; readonly jurisdiction: JurisdictionId;
}
export type Element =
  | { readonly tag: 'Always' | 'Never' }
  | { readonly tag: 'RequireAction'; readonly action: Action }
  | { readonly tag: 'RequireRelation'; readonly relation: JuralRelation }
  | { readonly tag: 'AndK' | 'OrK'; readonly left: Element; readonly right: Element }
  | { readonly tag: 'NotM3'; readonly condition: Element };
export const Always: Element = {tag: 'Always'};
export const Never: Element = {tag: 'Never'};
export const RequireAction = (action: Action): Element => ({tag: 'RequireAction', action});
export const RequireRelation = (relation: JuralRelation): Element => ({tag: 'RequireRelation', relation});
export const AndK = (left: Element, right: Element): Element => ({tag: 'AndK', left, right});
export const OrK = (left: Element, right: Element): Element => ({tag: 'OrK', left, right});
export const NotM3 = (condition: Element): Element => ({tag: 'NotM3', condition});
export interface Rule { readonly rulePriority: Priority; readonly condition: Element; readonly conclusion: JuralRelation }
/** Rules are a finite set; exact duplicates are collapsed at registration. */
export interface Jurisdiction { readonly jurisdictionId: JurisdictionId; readonly jurisdictionPriority: Priority; readonly rules: readonly Rule[] }
export type RuleId = readonly [JurisdictionId, Priority];
export type M3 = 'T' | 'F' | 'U';
export const T: M3 = 'T', F: M3 = 'F', U: M3 = 'U';
export const notM3 = (x: M3): M3 => x === T ? F : x === F ? T : U;
export const andK = (x: M3, y: M3): M3 => x === F || y === F ? F : x === T && y === T ? T : U;
export const orK = (x: M3, y: M3): M3 => x === T || y === T ? T : x === F && y === F ? F : U;
export const condM3 = (x: M3, whenTrue: M3, whenFalse: M3): M3 => x === T ? whenTrue : x === F ? whenFalse : U;
export type Result<T, E> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly error: E};
export const ok = <T>(value: T): Result<T, never> => ({ok: true, value});
export const err = <E>(error: E): Result<never, E> => ({ok: false, error});
export type ObservationError = {readonly tag: 'NonAtomicObservation'; readonly action: Action};
export type ValidationError =
  | {readonly tag: 'DuplicatePriority'; readonly jurisdictionId: JurisdictionId; readonly priority: Priority}
  | {readonly tag: 'DuplicateJurisdictionPriority'; readonly priority: Priority}
  | {readonly tag: 'UnknownJurisdiction'; readonly jurisdictionId: JurisdictionId}
  | {readonly tag: 'CyclicDependencies'; readonly ruleIds: readonly RuleId[]}
  | {readonly tag: 'MissingObservations'; readonly actions: readonly Action[]}
  | {readonly tag: 'InconsistentDuties'; readonly duty: JuralRelation; readonly oppositeDuty: JuralRelation};

// Code-point ordering matches Haskell String ordering, including non-BMP text.
export function compareString(a: string, b: string): number {
  const x = Array.from(a, c => c.codePointAt(0)!); const y = Array.from(b, c => c.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return Math.sign(x.length - y.length);
}
const actionRank = {Atom: 0, Joint: 1, Elective: 2, Negate: 3} as const;
export function compareAction(a: Action, b: Action): number {
  const rank = actionRank[a.tag] - actionRank[b.tag]; if (rank) return rank;
  if (a.tag === 'Atom' && b.tag === 'Atom') return compareString(a.name, b.name) ||
    (a.agent === null ? b.agent === null ? 0 : -1 : b.agent === null ? 1 : compareString(a.agent, b.agent));
  if ((a.tag === 'Joint' || a.tag === 'Elective') && (b.tag === 'Joint' || b.tag === 'Elective'))
    return compareAction(a.left, b.left) || compareAction(a.right, b.right);
  if (a.tag === 'Negate' && b.tag === 'Negate') return compareAction(a.action, b.action);
  throw new Error('unreachable action comparison');
}
export const sameAction = (a: Action, b: Action): boolean => compareAction(a, b) === 0;
export function jointComponents(a: Action): Action[] { return a.tag === 'Joint' ? [...jointComponents(a.left), ...jointComponents(a.right)] : [a]; }
function electiveComponents(a: Action): Action[] { return a.tag === 'Elective' ? [...electiveComponents(a.left), ...electiveComponents(a.right)] : [a]; }
function combine(kind: 'Joint' | 'Elective', a: Action, b: Action): Action {
  const components = (kind === 'Joint' ? [...jointComponents(a), ...jointComponents(b)] : [...electiveComponents(a), ...electiveComponents(b)]).sort(compareAction);
  const unique = components.filter((value, index) => index === 0 || !sameAction(value, components[index - 1]!));
  return unique.slice(0, -1).reduceRight<Action>((right, left) => kind === 'Joint' ? Joint(left, right) : Elective(left, right), unique[unique.length - 1]!);
}
export function negateAction(action: Action): Action {
  switch (action.tag) {
    case 'Atom': return Negate(action);
    case 'Negate': return action.action;
    case 'Joint': return combine('Elective', negateAction(action.left), negateAction(action.right));
    case 'Elective': return combine('Joint', negateAction(action.left), negateAction(action.right));
  }
}
export function normalizeAction(action: Action): Action {
  switch (action.tag) {
    case 'Atom': return action;
    case 'Negate': return negateAction(normalizeAction(action.action));
    case 'Joint': case 'Elective': return combine(action.tag, normalizeAction(action.left), normalizeAction(action.right));
  }
}
export const equivalentAction = (a: Action, b: Action): boolean => sameAction(normalizeAction(a), normalizeAction(b));
/** Structural key; constructors are encoded explicitly so object property order is irrelevant. */
export function actionKey(a: Action): string {
  switch (a.tag) {
    case 'Atom': return JSON.stringify(['Atom', a.name, a.agent]);
    case 'Negate': return JSON.stringify(['Negate', actionKey(a.action)]);
    case 'Joint': case 'Elective': return JSON.stringify([a.tag, actionKey(a.left), actionKey(a.right)]);
  }
}
export function relationKey(r: JuralRelation): string { return JSON.stringify([r.relationType, actionKey(r.action), r.holder, r.counterparty, r.jurisdiction]); }
export function elementKey(e: Element): string {
  switch(e.tag) {
    case 'Always': case 'Never': return e.tag;
    case 'RequireAction': return JSON.stringify([e.tag, actionKey(e.action)]);
    case 'RequireRelation': return JSON.stringify([e.tag, relationKey(e.relation)]);
    case 'AndK': case 'OrK': return JSON.stringify([e.tag, elementKey(e.left), elementKey(e.right)]);
    case 'NotM3': return JSON.stringify([e.tag, elementKey(e.condition)]);
  }
}
export const ruleKey = (r: Rule): string => JSON.stringify([r.rulePriority, elementKey(r.condition), relationKey(r.conclusion)]);
