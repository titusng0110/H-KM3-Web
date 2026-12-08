# H-KM3 TypeScript engine

This package implements the H-KM3 Haskell engine's public syntax, validation,
action normalization, three-valued normative logic, precedence, conflict
resolution, joint exclusions, and queries. The public names follow the Haskell
frontend. The TypeScript code is framework-independent and has no runtime
package dependencies.

The original [H-KM3 frontend specification](https://github.com/titusng0110/H-KM3-Calculus/blob/main/frontend/README.md)
describes the legal notation and mechanisms. This package uses the same
semantics with signed 32-bit priorities and TypeScript result values.

## Install and test

```sh
npm ci
npm test
```

To compare against the included Haskell reference, install GHC and run
`test/reference/check.sh`. The check compares 44,000 generated query outcomes
across ordinary and densely conflicting multi-jurisdiction contexts. It
compares successful Boolean values and validation-error categories, rather
than error payloads. It is a finite differential test, not a proof that the
implementations are equivalent. The copy of the Haskell source in
`test/reference` is used only as a reference for these tests.

`npm run build` emits ES modules and TypeScript declarations in `dist/`.
The package targets Node 18+ and modern browsers with `structuredClone`.

## Snapshot example

```ts
import {
  Atom, Always, RequireAction, addJurisdiction, emptyContext, observe, query,
  type JuralRelation,
} from 'hkm3-engine';

const delivery = Atom('deliver-goods', 'seller');
const inspection = Atom('inspect-goods', 'buyer');
const inspectionPrivilege: JuralRelation = {
  relationType: 'Privilege', action: inspection,
  holder: 'buyer', counterparty: 'seller', jurisdiction: 'sale-contract',
};

let snapshot = addJurisdiction({
  jurisdictionId: 'sale-contract', jurisdictionPriority: 1,
  rules: [{rulePriority: 20, condition: RequireAction(delivery),
    conclusion: inspectionPrivilege}],
}, emptyContext);

const observation = observe(delivery, true, snapshot);
if (!observation.ok) throw new Error(observation.error.tag);
snapshot = observation.value;
const answer = query(snapshot, inspectionPrivilege);
if (!answer.ok) throw new Error(answer.error.tag);
console.log(answer.value); // true
```

`addJurisdiction` returns a new context and replaces a jurisdiction with the
same ID. `observe` returns a new context in a `Result` and replaces any prior
observation for that exact atom. Registering a jurisdiction copies its data,
so subsequent edits to the supplied object do not change the snapshot. Treat
contexts and their members as read-only.

## Public API

- Actions: `Atom(name, agent?)`, `Joint(left, right)`,
  `Elective(left, right)`, `Negate(action)`. An omitted or `null` agent means
  no agent; an agent's name forms part of atomic identity.
- Relations: `JuralRelation` records with `relationType` (`'Duty'`,
  `'Privilege'`, `'Power'`, or `'Immunity'`), `action`, `holder`,
  `counterparty`, and target `jurisdiction`.
- Conditions: `Always`, `Never`, `RequireAction(action)`,
  `RequireRelation(relation)`, `AndK(left, right)`, `OrK(left, right)`, and
  `NotM3(condition)`.
- Rules: records with `rulePriority`, `condition`, and `conclusion`.
  Jurisdictions: records with `jurisdictionId`, `jurisdictionPriority`, and a
  finite array of `rules`. Exact duplicate rules count as one rule.
- Context and evaluation: `emptyContext`, `addJurisdiction`, `observe`,
  `validate`, `query`, and `evalElement`. `query` and `evalElement` validate
  the entire context before evaluating their argument.
- Logic and equivalence: `T`, `F`, `U`, `notM3`, `andK`, `orK`, `condM3`,
  and `equivalentAction`.

`observe`, `validate`, `query`, and `evalElement` return a discriminated
`Result`: `{ok: true, value}` or `{ok: false, error}`. `validate` succeeds with
`value: undefined`. Errors carry a `tag` and relevant data. Observation can
return `NonAtomicObservation`; validation can return `DuplicatePriority`,
`DuplicateJurisdictionPriority`, `UnknownJurisdiction`, `CyclicDependencies`,
`MissingObservations`, or `InconsistentDuties`.

Priorities are JavaScript numbers restricted to signed 32-bit integers:
`-2147483648` through `2147483647`. `addJurisdiction` throws `RangeError` if
its jurisdiction priority or any rule priority is outside that range or is not
an integer. This bound is the intended difference from the Haskell engine's
unbounded `Integer` priorities. `observe` throws `TypeError` if a JavaScript
caller supplies a value other than a Boolean.

## Evaluation and invariants

A context represents one exact moment. Only atoms can be observed, and their
observations and successful `query` results are Boolean. Compound factual
actions are calculated from atomic observations. There is no pending or
latency value. The internal `U` means normative abstention, not a third factual
value. An error is not a false query answer. Every atom appearing in any
registered `RequireAction` must be observed, including atoms in inactive
branches. Actions mentioned only in conclusions, relation prerequisites, or
queries need no observation on that account.

Jurisdiction priorities are unique across the registry; distinct rules in the
same source jurisdiction have unique local priorities. Rules from any source
jurisdiction can establish relations in a different registered target
jurisdiction. Precedence is lexicographic: the higher source jurisdiction
priority wins first, followed by the local rule priority. All referenced target
jurisdictions must be registered.

The extended dependency graph includes relation prerequisites and possible
defeat paths and must be acyclic. Prerequisite matching deliberately ignores
parties and includes all condition branches; this structural check can reject
cycles that a particular snapshot would not activate. Validation checks for
opposing established duties after resolving priorities.

Affirmative joint duties and powers cover their joint components; elective
actions remain whole. Exact joint denials remain exact. An exclusion can be
defeated by effective higher-ranked component support, or can defeat a
lower-ranked component when the remaining components have qualifying support.
Only effective rules defeat other rules, so an earlier rule can revive when
its defeater is itself defeated. A joint query checks an effective exact denial
before combining component outcomes; its Boolean answer is not always the
conjunction of the individual component answers.
