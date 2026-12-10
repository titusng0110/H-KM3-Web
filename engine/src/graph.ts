import { compareRuleId } from './algebra.js';
import { err, ok, type Result, type RuleId } from './syntax.js';

export interface DependencyNode {
  readonly id: RuleId;
  readonly dependencies: ReadonlySet<string>;
}

/** Kahn's algorithm with the least ready rule ID as the deterministic tie-break. */
export function dependencyOrder(graph: ReadonlyMap<string, DependencyNode>): Result<string[]> {
  const remaining = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const ready: string[] = [];
  const reverseOrder = (left: string, right: string): number =>
    compareRuleId(graph.get(right)!.id, graph.get(left)!.id);

  for (const [key, rule] of graph) {
    remaining.set(key, rule.dependencies.size);
    if (rule.dependencies.size === 0) ready.push(key);
    for (const prerequisite of rule.dependencies) {
      const children = dependents.get(prerequisite);
      if (children === undefined) dependents.set(prerequisite, [key]);
      else children.push(key);
    }
  }
  ready.sort(reverseOrder);

  const ordered: string[] = [];
  while (ready.length > 0) {
    const current = ready.pop()!;
    remaining.delete(current);
    ordered.push(current);
    for (const dependent of dependents.get(current) ?? []) {
      const count = remaining.get(dependent);
      if (count === undefined) continue;
      remaining.set(dependent, count - 1);
      if (count === 1) insertReady(ready, dependent, reverseOrder);
    }
  }

  if (remaining.size > 0) {
    return err({ tag: 'CyclicDependencies', ruleIds: cycleMembers(graph, remaining, dependents) });
  }
  return ok(ordered);
}

function insertReady(ready: string[], key: string, compare: (a: string, b: string) => number): void {
  let lo = 0;
  let hi = ready.length;
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2);
    if (compare(ready[middle]!, key) < 0) lo = middle + 1;
    else hi = middle;
  }
  ready.splice(lo, 0, key);
}

/** Two passes over the remaining graph isolate the actual strongly connected components. */
function cycleMembers(
  graph: ReadonlyMap<string, DependencyNode>,
  remaining: ReadonlyMap<string, number>,
  dependents: ReadonlyMap<string, readonly string[]>,
): RuleId[] {
  const visited = new Set<string>();
  const finished: string[] = [];

  for (const key of remaining.keys()) {
    if (visited.has(key)) continue;
    visited.add(key);
    const stack = [{ key, edges: graph.get(key)!.dependencies.values() }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const edge = frame.edges.next();
      if (edge.done) {
        finished.push(frame.key);
        stack.pop();
      } else if (remaining.has(edge.value) && !visited.has(edge.value)) {
        visited.add(edge.value);
        stack.push({ key: edge.value, edges: graph.get(edge.value)!.dependencies.values() });
      }
    }
  }

  const cyclic: RuleId[] = [];
  visited.clear();
  for (let i = finished.length - 1; i >= 0; i--) {
    const key = finished[i]!;
    if (visited.has(key)) continue;
    const members: string[] = [];
    const stack = [key];
    visited.add(key);
    while (stack.length > 0) {
      const current = stack.pop()!;
      members.push(current);
      for (const dependent of dependents.get(current) ?? []) {
        if (!remaining.has(dependent) || visited.has(dependent)) continue;
        visited.add(dependent);
        stack.push(dependent);
      }
    }
    if (members.length > 1 || graph.get(key)!.dependencies.has(key)) {
      for (const member of members) cyclic.push(graph.get(member)!.id);
    }
  }
  return cyclic.sort(compareRuleId);
}
