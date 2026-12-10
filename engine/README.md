# HMC TypeScript engine

This package implements the current Haskell engine for the
Hohfeld–McCarthy Calculus (HMC). It evaluates one legal snapshot from
registered jurisdictions and Boolean observations. Rules establish
Hohfeldian relations or emit institutional actions during that snapshot.

## Public API

| Operation | Result |
| --- | --- |
| `observe(action, occurred, context)` | A new context with the concrete fact recorded, or a validation error |
| `validate(context)` | Success or the first validation error |
| `queryAll(context)` | All defined, canonical relation components with status `T`, `D`, or `N`, plus the emitted institutional actions |
| `query(context, relation)` | One `T`, `D`, `N`, or `U`, or a validation error |

A result has shape `{ ok: true, value }` or `{ ok: false, error }`.
`queryAll` returns a read-only iterable structural map with `get`,
`has`, `size`, and ordered relation–status entries. A separately
constructed relation with the same canonical fields works as a map key.
Its `emittedActions` array contains the concrete deeds fired by `Act` rules
in the current snapshot. `query` normalizes its argument and reports `NonAtomicQuery` when
the target still splits into multiple components.

```ts
import {
  addJurisdiction, Atom, Duty, emptyContext, observe,
  query, queryAll, Rel, RequireAction, world,
} from 'hmc-engine';

const delivered = Atom('deliver', 'seller', world);
const payment = {
  relationType: Duty,
  action: Atom('pay', 'buyer', world),
  holder: 'buyer',
  counterparty: 'seller',
  jurisdiction: 'sale',
};

const context = addJurisdiction({
  jurisdictionId: 'sale',
  jurisdictionPriority: 10n,
  rules: [{
    rulePriority: 1n,
    condition: RequireAction(delivered),
    conclusion: Rel(payment),
  }],
}, emptyContext);

const observed = observe(delivered, true, context);
if (observed.ok) {
  console.log(query(observed.value, payment)); // { ok: true, value: 'T' }
  const snapshot = queryAll(observed.value);
  if (snapshot.ok) console.log(snapshot.value.get(payment)); // T
}
```

Priorities use `bigint` to retain the precision of Haskell's
`Integer`. Atoms contain a name, actor, and grounding. Observations
require concrete actors, with `World` available for natural events.
`Anyone` matches concrete actors other than `World` in
`RequireAction`. A matching deed by a delegate leaves the relation's
holder and counterparty intact.

## Evaluation and validation

Action normalization uses associativity, commutativity, idempotence,
double negation, and De Morgan duality. Joint duties and powers sever
into their canonical components. An elective, privilege, or immunity
keeps its own canonical action as a single position.

The validator checks scope and required inputs, the observation boundary,
priorities and dependency cycles, conclusion integrity, and institutional
authority in that order. The evaluator uses the resulting dependency
order to make facts emitted by `Act` available to dependent rules.
`RequireRelation` holds at status `T`, using the component conjunction
for joint duties and powers.

Precedence compares source-jurisdiction rank before local rule priority.
An effective direct opposite can defeat a lower rule. An exact joint
exclusion can defeat the weakest component when stronger effective
support supplies the other components. Tied components from the same
rule can fall together, while independent support can keep a component
active. A higher complete bundle can defeat the exclusion itself.

## Build and conformance

From this directory:

```sh
npm ci
npm test
npm run test:conformance -- 50000 50000 42
```

The conformance runner builds the Haskell fixture generator from the
[HMC calculus repository](https://github.com/titusng0110/Hohfeld-McCarthy-Calculus).
It requires GHC and uses a sibling checkout named `Hohfeld-McCarthy-Calculus`
by default. Set `HMC_ROOT` to use a different checkout.

The three optional arguments select the structured count, random count,
and seed. With no arguments it runs 50,000 structured and 50,000
randomized cases using a printed seed. For each case it compares the
observation updates, complete legal snapshot, targeted query results, and
exact validation diagnostics with Haskell. Random cases include both raw
inputs and inputs supplied with prerequisite definitions and facts.
