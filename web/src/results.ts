import type { Action, JuralRelation } from "hkm3-engine";

function actionAgents(action: Action): (string | null)[] {
  switch (action.tag) {
    case "Atom":
      return [action.agent];
    case "Negate":
      return actionAgents(action.action);
    case "Joint":
    case "Elective":
      return [...actionAgents(action.left), ...actionAgents(action.right)];
  }
}

function actionText(action: Action, includeAgents: boolean): string {
  switch (action.tag) {
    case "Atom":
      return includeAgents
        ? `${action.agent ?? "anyone"} ${action.name}`
        : action.name;
    case "Negate":
      return `not ${actionText(action.action, includeAgents)}`;
    case "Joint":
      return `(${actionText(action.left, includeAgents)} and ${actionText(action.right, includeAgents)})`;
    case "Elective":
      return `(${actionText(action.left, includeAgents)} or ${actionText(action.right, includeAgents)})`;
  }
}

/** Describe the parties and action without inferring an actor from the holder. */
export function formatRelation(relation: JuralRelation): string {
  const agents = [...new Set(actionAgents(relation.action))];
  const action =
    agents.length === 1
      ? `${agents[0] ?? "anyone"} ${actionText(relation.action, false)}`
      : actionText(relation.action, true);
  const connection =
    relation.relationType === "Power" ? "to let" : "in relation to";
  return `${relation.relationType} of ${relation.holder} against ${relation.counterparty} ${connection} ${action}`;
}
