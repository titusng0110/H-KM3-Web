import {
  anyone, Atom, observe, queryAll,
  type AtomicAction, type Context, type LegalState, type Result, type RuleId, type ValidationError,
} from "hmc-engine";
import { parseDefinitions, type Diagnostic } from "./language";
import { formatAction, formatRelation } from "./results";

export interface ObservationSettings {
  readonly values: Readonly<Record<string, boolean>>;
  readonly selectedActors?: Readonly<Record<string, string>>;
}

export interface ObservationControl {
  readonly key: string;
  readonly action: AtomicAction;
  readonly occurred: boolean;
}

export interface WildcardGroup {
  readonly key: string;
  readonly pattern: AtomicAction;
  readonly observations: readonly ObservationControl[];
  readonly actorChoices: readonly string[];
  readonly selectedActor: string;
}

interface WorkspacePlan {
  readonly context: Context;
  readonly required: readonly AtomicAction[];
  readonly namedAtoms: readonly AtomicAction[];
  readonly concreteActors: readonly string[];
  readonly readySnapshot?: LegalState;
}

export interface WorkspaceResult {
  readonly concrete: readonly ObservationControl[];
  readonly wildcards: readonly WildcardGroup[];
  readonly snapshot?: LegalState;
  readonly diagnostic?: Diagnostic;
}

export function observationKey(action: AtomicAction): string {
  return JSON.stringify([action.name, action.actor, action.grounding]);
}

function wildcardKey(action: AtomicAction): string {
  return observationKey(Atom(action.name, anyone, action.grounding));
}

function formatRule([jurisdiction, priority]: RuleId): string {
  return jurisdiction + " / " + priority.toString();
}

function describeError(error: ValidationError): string {
  switch (error.tag) {
    case "UnknownJurisdiction":
      return `Register the jurisdiction "${error.jurisdictionId}" before evaluating the rules.`;
    case "NonConcreteRelationParty":
      return `Use identified parties for ${formatRelation(error.relation)}.`;
    case "MissingObservations": {
      const needsActor = error.actions.some(action => action.tag === "Atom" && action.actor === anyone);
      const missing = `Missing observations for ${error.actions.map(formatAction).join(", ")}.`;
      return needsActor ? missing + " Select a concrete actor from the rules, or declare a matching concrete deed." : missing;
    }
    case "RequiringUndefinedRelation":
      return `Rule ${formatRule(error.ruleId)} requires an undefined relation: ${formatRelation(error.relation)}.`;
    case "NonAtomicObservation":
      return `Observations need atomic actions. ${formatAction(error.action)} is compound.`;
    case "NonConcreteObservation":
      return `Supply a concrete actor for ${formatAction(error.action)}.`;
    case "ContentiousObservation":
      return `Rule ${formatRule(error.ruleId)} already produces ${formatAction(error.action)}.`;
    case "DuplicateJurisdictionPriority":
      return `Jurisdiction priority ${error.priority} is repeated.`;
    case "DuplicateRulePriority":
      return `Rule priority ${error.priority} is repeated in jurisdiction "${error.jurisdictionId}".`;
    case "CyclicDependencies":
      return `Cyclic rule dependencies: ${error.ruleIds.map(formatRule).join(", ")}.`;
    case "InconsistentDuties":
      return `Rule ${formatRule(error.ruleId)} concludes a duty and its jural dual.`;
    case "NonAtomicInstitutionalAction":
      return `Rule ${formatRule(error.ruleId)} must emit an atomic action.`;
    case "UnauthorizedInstitutionalAction":
      return `Rule ${formatRule(error.ruleId)} lacks authority to emit ${formatAction(error.action)}.`;
    case "NonAtomicQuery":
      return `Query a single canonical component of ${formatRelation(error.relation)}.`;
  }
}

function evaluatorError(error: unknown): Diagnostic {
  return { message: error instanceof Error ? error.message : "Could not evaluate the snapshot." };
}

/** Ask the evaluator which external facts the current rule set needs. */
export function prepareWorkspace(source: string): Result<WorkspacePlan, Diagnostic> {
  const parsed = parseDefinitions(source);
  if (!parsed.ok) return parsed;

  try {
    const { context, namedAtoms, concreteActors } = parsed.value;
    const base = { context, namedAtoms, concreteActors };
    const discovery = queryAll(context);
    if (discovery.ok) return { ok: true, value: { ...base, required: [], readySnapshot: discovery.value } };
    if (discovery.error.tag !== "MissingObservations") {
      return { ok: false, error: { code: discovery.error.tag, message: describeError(discovery.error) } };
    }

    const required: AtomicAction[] = [];
    for (const action of discovery.error.actions) {
      if (action.tag !== "Atom") return { ok: false, error: { code: discovery.error.tag, message: describeError(discovery.error) } };
      required.push(action);
    }
    return { ok: true, value: { ...base, required } };
  } catch (error) {
    return { ok: false, error: evaluatorError(error) };
  }
}

function makeControl(action: AtomicAction, settings: ObservationSettings): ObservationControl {
  const key = observationKey(action);
  return { key, action, occurred: settings.values[key] === true };
}

function observationControls(
  required: readonly AtomicAction[],
  namedAtoms: readonly AtomicAction[],
  concreteActors: readonly string[],
  settings: ObservationSettings,
) {
  const groups = new Map<string, { pattern: AtomicAction; controls: Map<string, ObservationControl> }>();
  const concrete: ObservationControl[] = [];

  for (const action of required) {
    if (action.actor === anyone) {
      groups.set(observationKey(action), { pattern: action, controls: new Map() });
    }
  }
  for (const action of required) {
    if (action.actor === anyone) continue;
    const input = makeControl(action, settings);
    const group = groups.get(wildcardKey(action));
    if (group === undefined) concrete.push(input);
    else group.controls.set(input.key, input);
  }

  for (const action of namedAtoms) {
    if (action.actor === anyone) continue;
    const group = groups.get(wildcardKey(action));
    if (group !== undefined) {
      const input = makeControl(action, settings);
      group.controls.set(input.key, input);
    }
  }

  const wildcards: WildcardGroup[] = [];
  const actorChoices = [...concreteActors].sort((left, right) => left.localeCompare(right));
  for (const [key, { pattern, controls }] of groups) {
    const savedActor = settings.selectedActors?.[key] ?? "";
    const selectedActor = actorChoices.includes(savedActor) ? savedActor : "";
    if (selectedActor) {
      const input = makeControl(Atom(pattern.name, selectedActor, pattern.grounding), settings);
      controls.set(input.key, input);
    }
    wildcards.push({ key, pattern, actorChoices, selectedActor, observations: [...controls.values()] });
  }
  return { concrete, wildcards };
}

/** Record the controls as concrete observations, then query the whole snapshot. */
export function evaluateWorkspace(plan: Result<WorkspacePlan, Diagnostic>, settings: ObservationSettings): WorkspaceResult {
  if (!plan.ok) {
    return { concrete: [], wildcards: [], diagnostic: plan.error };
  }

  let { context } = plan.value;
  const { required, namedAtoms, concreteActors } = plan.value;
  const base = observationControls(required, namedAtoms, concreteActors, settings);
  if (plan.value.readySnapshot !== undefined) return { ...base, snapshot: plan.value.readySnapshot };

  try {
    const inputs = [...base.concrete, ...base.wildcards.flatMap(group => group.observations)];
    for (const input of inputs) {
      const next = observe(input.action, input.occurred, context);
      if (!next.ok) return { ...base, diagnostic: { code: next.error.tag, message: describeError(next.error) } };
      context = next.value;
    }

    const result = queryAll(context);
    if (result.ok) return { ...base, snapshot: result.value };
    return { ...base, diagnostic: { code: result.error.tag, message: describeError(result.error) } };
  } catch (error) {
    return { ...base, diagnostic: evaluatorError(error) };
  }
}
