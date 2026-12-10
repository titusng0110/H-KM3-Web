import type { Action, DefinedTDNU, JuralRelation } from "hmc-engine";

export const statusLabels = {
  T: "Active",
  D: "Defeated",
  N: "Dormant",
} as const satisfies Record<DefinedTDNU, string>;

export type RelationPartKind = "text" | "type" | "agent" | "action" | "grounding";

export interface RelationPart {
  kind: RelationPartKind;
  text: string;
}

const part = (kind: RelationPartKind, text: string): RelationPart => ({ kind, text });
const text = (value: string) => part("text", value);
const agent = (value: string) => part("agent", value);

export function formatActionParts(action: Action): RelationPart[] {
  switch (action.tag) {
    case "Atom":
      return [
        part("action", action.name),
        text(" by "),
        agent(action.actor),
        text(" in "),
        part("grounding", action.grounding),
      ];
    case "Negate":
      return [text("not "), ...formatActionParts(action.action)];
    case "Joint":
    case "Elective":
      return [
        text("("),
        ...formatActionParts(action.left),
        text(action.tag === "Joint" ? " and " : " or "),
        ...formatActionParts(action.right),
        text(")"),
      ];
  }
}

export function formatAction(action: Action): string {
  return formatActionParts(action).map(item => item.text).join("");
}

export function formatRelationParts(relation: JuralRelation): RelationPart[] {
  return [
    part("type", relation.relationType),
    text(" of "),
    agent(relation.holder),
    text(" against "),
    agent(relation.counterparty),
    text(" · "),
    ...formatActionParts(relation.action),
  ];
}

export function formatRelation(relation: JuralRelation): string {
  return formatRelationParts(relation).map(item => item.text).join("");
}
