/** The public vocabulary of one HMC snapshot. */
export type Agent = string;
export type JurisdictionId = string;
export type Priority = bigint;
export type RuleId = readonly [JurisdictionId, Priority];

export const world = 'World';
export const anyone = 'Anyone';

export function matchesAgent(pattern: Agent, actual: Agent): boolean {
  if (pattern === anyone && actual !== world) return true;
  return pattern === actual;
}

export interface AtomicAction {
  readonly tag: 'Atom';
  readonly name: string;
  readonly actor: Agent;
  readonly grounding: JurisdictionId;
}

export type Action =
  | AtomicAction
  | { readonly tag: 'Joint'; readonly left: Action; readonly right: Action }
  | { readonly tag: 'Elective'; readonly left: Action; readonly right: Action }
  | { readonly tag: 'Negate'; readonly action: Action };

export const Atom = (name: string, actor: Agent, grounding: JurisdictionId): AtomicAction =>
  ({ tag: 'Atom', name, actor, grounding });
export const Joint = (left: Action, right: Action): Action => ({ tag: 'Joint', left, right });
export const Elective = (left: Action, right: Action): Action => ({ tag: 'Elective', left, right });
export const Negate = (action: Action): Action => ({ tag: 'Negate', action });

export type HohfeldianType = 'Duty' | 'Privilege' | 'Power' | 'Immunity';
export const Duty = 'Duty', Privilege = 'Privilege', Power = 'Power', Immunity = 'Immunity';

export interface JuralRelation {
  readonly relationType: HohfeldianType;
  readonly action: Action;
  readonly holder: Agent;
  readonly counterparty: Agent;
  readonly jurisdiction: JurisdictionId;
}

export type Element =
  | { readonly tag: 'Always' }
  | { readonly tag: 'Never' }
  | { readonly tag: 'RequireAction'; readonly action: Action }
  | { readonly tag: 'RequireRelation'; readonly relation: JuralRelation }
  | { readonly tag: 'And'; readonly left: Element; readonly right: Element }
  | { readonly tag: 'Or'; readonly left: Element; readonly right: Element }
  | { readonly tag: 'Not'; readonly condition: Element };

export const Always: Element = { tag: 'Always' };
export const Never: Element = { tag: 'Never' };
export const RequireAction = (action: Action): Element => ({ tag: 'RequireAction', action });
export const RequireRelation = (relation: JuralRelation): Element => ({ tag: 'RequireRelation', relation });
export const And = (left: Element, right: Element): Element => ({ tag: 'And', left, right });
export const Or = (left: Element, right: Element): Element => ({ tag: 'Or', left, right });
export const Not = (condition: Element): Element => ({ tag: 'Not', condition });

export type Conclusion =
  | { readonly tag: 'Rel'; readonly relation: JuralRelation }
  | { readonly tag: 'Act'; readonly action: Action };

export const Rel = (relation: JuralRelation): Conclusion => ({ tag: 'Rel', relation });
export const Act = (action: Action): Conclusion => ({ tag: 'Act', action });

export interface Rule {
  readonly rulePriority: Priority;
  readonly condition: Element;
  readonly conclusion: Conclusion;
}

/** Exact duplicate rules are treated as one rule. */
export interface Jurisdiction {
  readonly jurisdictionId: JurisdictionId;
  readonly jurisdictionPriority: Priority;
  readonly rules: readonly Rule[] | ReadonlySet<Rule>;
}

/** Map lookups compare value keys structurally, including across freshly constructed objects. */
export class StructuralMap<K, V> implements Iterable<readonly [K, V]> {
  private readonly entriesByKey = new Map<string, readonly [K, V]>();

  constructor(
    private readonly keyOf: (key: K) => string,
    entries: Iterable<readonly [K, V]> = [],
  ) {
    for (const entry of entries) this.entriesByKey.set(keyOf(entry[0]), entry);
  }

  get size(): number { return this.entriesByKey.size; }
  has(key: K): boolean { return this.entriesByKey.has(this.keyOf(key)); }
  get(key: K): V | undefined { return this.entriesByKey.get(this.keyOf(key))?.[1]; }
  entries(): IterableIterator<readonly [K, V]> { return this.entriesByKey.values(); }
  [Symbol.iterator](): IterableIterator<readonly [K, V]> { return this.entries(); }
  *keys(): IterableIterator<K> {
    for (const [key] of this) yield key;
  }
  *values(): IterableIterator<V> {
    for (const [, value] of this) yield value;
  }
}

export interface Context {
  readonly jurisdictionRegistry: ReadonlyMap<JurisdictionId, Jurisdiction>;
  readonly observations: ReadonlyMap<Action, boolean> | StructuralMap<Action, boolean>;
}

export const emptyContext: Context = { jurisdictionRegistry: new Map(), observations: new Map() };

export function addJurisdiction(jurisdiction: Jurisdiction, context: Context): Context {
  const jurisdictionRegistry = new Map(context.jurisdictionRegistry);
  jurisdictionRegistry.set(jurisdiction.jurisdictionId, jurisdiction);
  return { ...context, jurisdictionRegistry };
}

export type TDNU = 'T' | 'D' | 'N' | 'U';
export const T = 'T', D = 'D', N = 'N', U = 'U';

export function andTDNU(left: TDNU, right: TDNU): TDNU {
  if (left === U || right === U) return U;
  if (left === N || right === N) return N;
  if (left === D || right === D) return D;
  return T;
}

export type DefinedTDNU = Exclude<TDNU, 'U'>;

export interface LegalState extends StructuralMap<JuralRelation, DefinedTDNU> {
  readonly emittedActions: readonly AtomicAction[];
}

export type ValidationError =
  | { readonly tag: 'UnknownJurisdiction'; readonly jurisdictionId: JurisdictionId }
  | { readonly tag: 'NonConcreteRelationParty'; readonly relation: JuralRelation }
  | { readonly tag: 'MissingObservations'; readonly actions: readonly Action[] }
  | { readonly tag: 'RequiringUndefinedRelation'; readonly ruleId: RuleId; readonly relation: JuralRelation }
  | { readonly tag: 'NonAtomicObservation'; readonly action: Action }
  | { readonly tag: 'NonConcreteObservation'; readonly action: Action }
  | { readonly tag: 'ContentiousObservation'; readonly ruleId: RuleId; readonly action: Action }
  | { readonly tag: 'DuplicateJurisdictionPriority'; readonly priority: Priority }
  | { readonly tag: 'DuplicateRulePriority'; readonly jurisdictionId: JurisdictionId; readonly priority: Priority }
  | { readonly tag: 'CyclicDependencies'; readonly ruleIds: readonly RuleId[] }
  | { readonly tag: 'InconsistentDuties'; readonly ruleId: RuleId }
  | { readonly tag: 'NonAtomicInstitutionalAction'; readonly ruleId: RuleId; readonly action: Action }
  | { readonly tag: 'UnauthorizedInstitutionalAction'; readonly ruleId: RuleId; readonly action: Action }
  | { readonly tag: 'NonAtomicQuery'; readonly relation: JuralRelation };

export type Result<T, E = ValidationError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });
