import type { Action, JuralRelation } from "hkm3-engine";

export type RelationPartKind = "text" | "type" | "agent" | "action";
export interface RelationPart {
  kind: RelationPartKind;
  text: string;
}

const part = (kind: RelationPartKind, text: string): RelationPart => ({
  kind,
  text,
});
const text = (value: string): RelationPart => part("text", value);
const agent = (value: string | null): RelationPart =>
  part("agent", value ?? "anyone");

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

function actionParts(action: Action, includeAgents: boolean): RelationPart[] {
  switch (action.tag) {
    case "Atom":
      return [
        ...(includeAgents ? [agent(action.agent), text(" ")] : []),
        part("action", action.name),
      ];
    case "Negate":
      return [text("not "), ...actionParts(action.action, includeAgents)];
    case "Joint":
    case "Elective":
      return [
        text("("),
        ...actionParts(action.left, includeAgents),
        text(action.tag === "Joint" ? " and " : " or "),
        ...actionParts(action.right, includeAgents),
        text(")"),
      ];
  }
}

/** Keep each party and atomic action distinct, including in compound terms. */
export function formatRelationParts(relation: JuralRelation): RelationPart[] {
  const agents = [...new Set(actionAgents(relation.action))];
  const action =
    agents.length === 1
      ? [agent(agents[0]!), text(" "), ...actionParts(relation.action, false)]
      : actionParts(relation.action, true);
  const connection =
    relation.relationType === "Power" ? " to let " : " in relation to ";
  return [
    part("type", relation.relationType),
    text(" of "),
    agent(relation.holder),
    text(" against "),
    agent(relation.counterparty),
    text(connection),
    ...action,
  ];
}

export function formatRelation(relation: JuralRelation): string {
  return formatRelationParts(relation)
    .map((item) => item.text)
    .join("");
}
