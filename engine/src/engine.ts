import { actionKey, compareAction, compareRelation, relationComponents, relationKey } from './algebra.js';
import { prepare, validateRelationScope, type EvaluationPlan, type PlannedRule } from './invariants.js';
import {
  andTDNU, D, err, N, ok, StructuralMap, T, U,
  type Action, type AtomicAction, type Context, type DefinedTDNU, type Element, type JuralRelation,
  type LegalState, type Result, type TDNU,
} from './syntax.js';

interface Evaluation {
  readonly positions: Map<string, readonly [JuralRelation, DefinedTDNU]>;
  readonly emittedActions: Map<string, AtomicAction>;
  readonly effectivePositions: Map<string, Set<string>>;
}

function componentStatus(evaluation: Evaluation, component: JuralRelation): TDNU {
  return evaluation.positions.get(relationKey(component))?.[1] ?? U;
}

function relationStatus(evaluation: Evaluation, relation: JuralRelation): TDNU {
  let status: TDNU = T;
  for (const component of relationComponents(relation)) {
    status = andTDNU(status, componentStatus(evaluation, component));
  }
  return status;
}

function actionOccurred(action: Action, atomOccurred: (atom: Action) => boolean): boolean {
  switch (action.tag) {
    case 'Atom': return atomOccurred(action);
    case 'Joint': return actionOccurred(action.left, atomOccurred) && actionOccurred(action.right, atomOccurred);
    case 'Elective': return actionOccurred(action.left, atomOccurred) || actionOccurred(action.right, atomOccurred);
    case 'Negate': return !actionOccurred(action.action, atomOccurred);
  }
}

function evaluateCondition(
  condition: Element, atomOccurred: (atom: Action) => boolean, evaluation: Evaluation,
): boolean {
  switch (condition.tag) {
    case 'Always': return true;
    case 'Never': return false;
    case 'RequireAction': return actionOccurred(condition.action, atomOccurred);
    case 'RequireRelation': return relationStatus(evaluation, condition.relation) === T;
    case 'And':
      return evaluateCondition(condition.left, atomOccurred, evaluation)
        && evaluateCondition(condition.right, atomOccurred, evaluation);
    case 'Or':
      return evaluateCondition(condition.left, atomOccurred, evaluation)
        || evaluateCondition(condition.right, atomOccurred, evaluation);
    case 'Not': return !evaluateCondition(condition.condition, atomOccurred, evaluation);
  }
}

function defeatedComponents(evaluation: Evaluation, plan: PlannedRule): ReadonlySet<string> {
  const owned = new Set(plan.components.map(relationKey));
  const singleDefeats = new Set<string>();
  const tiedDefeats: string[][] = [];

  for (const group of plan.defeats) {
    const remaining = group.filter(member => !member.higherRules.some(rule =>
      evaluation.effectivePositions.get(rule)?.has(member.positionKey)));
    if (!remaining.every(member => owned.has(member.positionKey))) continue;

    if (remaining.length === 1) singleDefeats.add(remaining[0]!.positionKey);
    if (remaining.length > 1) tiedDefeats.push(remaining.map(member => member.positionKey));
  }

  const defeated = new Set(singleDefeats);
  for (const tie of tiedDefeats) {
    if (tie.some(component => singleDefeats.has(component))) continue;
    for (const component of tie) defeated.add(component);
  }
  return defeated;
}

function combineSupportStatuses(previous: TDNU, incoming: DefinedTDNU): DefinedTDNU {
  if (previous === T || incoming === T) return T;
  if (previous === D || incoming === D) return D;
  return N;
}

function evaluatePlan(plan: EvaluationPlan): Evaluation {
  const evaluation: Evaluation = { positions: new Map(), emittedActions: new Map(), effectivePositions: new Map() };
  const atomOccurred = (action: Action): boolean => {
    const matches = plan.matchingInputs.get(actionKey(action)) ?? [];
    return matches.some(fact => plan.observations.get(fact) === true
      || evaluation.emittedActions.has(actionKey(fact)));
  };

  for (const planned of plan.orderedRules) {
    const { condition, conclusion } = planned.rule;
    const triggered = evaluateCondition(condition, atomOccurred, evaluation);
    if (conclusion.tag === 'Act') {
      if (triggered && conclusion.action.tag === 'Atom') {
        evaluation.emittedActions.set(actionKey(conclusion.action), conclusion.action);
      }
      continue;
    }

    const defeated = triggered ? defeatedComponents(evaluation, planned) : undefined;
    const effective = new Set<string>();
    for (const component of planned.components) {
      const key = relationKey(component);
      const previous = evaluation.positions.get(key)?.[1] ?? U;
      let contribution: DefinedTDNU = N;
      if (triggered) contribution = defeated?.has(key) ? D : T;
      evaluation.positions.set(key, [component, combineSupportStatuses(previous, contribution)]);
      if (contribution === T) effective.add(key);
    }
    if (effective.size > 0) evaluation.effectivePositions.set(planned.key, effective);
  }
  return evaluation;
}

class Snapshot extends StructuralMap<JuralRelation, DefinedTDNU> implements LegalState {
  constructor(
    entries: Iterable<readonly [JuralRelation, DefinedTDNU]>,
    readonly emittedActions: readonly AtomicAction[],
  ) {
    super(relationKey, entries);
  }
}

/** Return every defined canonical relation and the institutional actions emitted this tick. */
export function queryAll(context: Context): Result<LegalState> {
  const plan = prepare(context);
  if (!plan.ok) return plan;
  const evaluated = evaluatePlan(plan.value);
  const positions = [...evaluated.positions.values()];
  positions.sort(([left], [right]) => compareRelation(left, right));
  const emittedActions = [...evaluated.emittedActions.values()].sort(compareAction);
  return ok(new Snapshot(positions, emittedActions));
}

/** Return the TDNU status of one canonical relation component. */
export function query(context: Context, relation: JuralRelation): Result<TDNU> {
  const plan = prepare(context);
  if (!plan.ok) return plan;
  const scope = validateRelationScope(context, relation);
  if (!scope.ok) return scope;
  const components = relationComponents(relation);
  if (components.length !== 1) return err({ tag: 'NonAtomicQuery', relation });
  return ok(componentStatus(evaluatePlan(plan.value), components[0]!));
}
