# H-KM3 web workspace

The workspace runs the TypeScript engine entirely in your browser. It provides
an editor for definitions, an editor for snapshot observations and queries,
and a results panel. Monaco provides H-KM3 highlighting and snippets. Your
editor contents are saved in this browser's local storage; they are not sent
to a server by the app.

## Run locally

Node.js 24 or later is recommended. From the repository root:

```sh
npm ci --prefix engine
npm ci --prefix web
npm run dev --prefix web
```

Use `npm test --prefix web` to run the parser and engine-integration tests, and
`npm run build --prefix web` to build the production site. The web build first
builds the local `engine/` package. To publish the production build to the
existing Cloudflare Pages project, run this command from the repository root
with authenticated Wrangler.

```sh
npx wrangler pages deploy web/dist --project-name hkm3 --branch main
```

## Writing a model

Definitions are evaluated from top to bottom. Declare an agent and give names
to actions and relations, then assign `Jurisdiction` records. Declaring
`alice : Agent` binds the agent to the string `"alice"`; alternatively, write
`alice = "alice"`. Each jurisdiction assigned to a name is registered. A
subsequent jurisdiction with the same ID replaces it. Comments begin with
`--` or `//`. Commas and semicolons between record fields or set members are
optional.

```text
seller : Agent
buyer  : Agent

delivery = atom("deliver-goods", Some(seller))
inspection = atom("inspect-goods", Some(buyer))

saleContract = Jurisdiction {
  id = "sale-contract",
  priority = 1,
  rules = {
    Rule {
      priority = 10,
      condition = Always,
      conclusion = JuralRelation {
        type = Duty, action = delivery,
        holder = seller, counterparty = buyer,
        jurisdiction = "sale-contract"
      }
    },
    Rule {
      priority = 20,
      condition = requireAction(delivery),
      conclusion = JuralRelation {
        type = Privilege, action = inspection,
        holder = buyer, counterparty = seller,
        jurisdiction = "sale-contract"
      }
    }
  }
}
```

Action constructors are `atom(name, Some(agent))`, `atom(name, None)`,
`joint(action, action)`, `elective(action, action)`, and `negate(action)`.
Relation types are `Duty`, `Privilege`, `Power`, and `Immunity`. Conditions are
`Always`, `Never`, `requireAction(action)`, `requireRelation(relation)`,
`and_K(condition, condition)`, `or_K(condition, condition)`, and
`not_M3(condition)`. Relation and jurisdiction records may also be named and
reused. Priorities must be signed 32-bit integers.

## Observations and queries

Use `observe(action, true)` or `observe(action, false)` for atomic actions
only, followed by `query(relation)` for each relation to check:

```text
observe(delivery, true)
query(JuralRelation {
  type = Privilege, action = inspection,
  holder = buyer, counterparty = seller,
  jurisdiction = "sale-contract"
})
```

Commands execute in order. Every query uses the observations available at its
position in the snapshot editor. Every atomic action mentioned by a
`requireAction` in a registered rule needs an observation before a query can
succeed, even if that condition is inactive. The engine validates the entire
context; errors are shown as errors rather than as false answers.

An **established** result is a successful `true`; **not established** is a
successful `false`. The latter does not by itself imply an express denial.
Both observation values and successful query results are Boolean values at
one exact moment. The engine's internal `U` is normative abstention, not a
pending factual observation.

See the [engine documentation](../engine/README.md) for the full evaluation
and validation mechanisms.
