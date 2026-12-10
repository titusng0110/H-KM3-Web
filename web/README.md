# HMC workspace

Define jurisdictions and rules in the editor. The workspace asks the engine
which observations are missing and generates controls for those inputs.
Changing a rule or a toggle updates the snapshot automatically.

## Run locally

From the repository root:

```sh
npm ci --prefix engine
npm ci --prefix web
npm run dev --prefix web
```

Run the workspace tests with `npm test --prefix web` and build the production
site with `npm run build --prefix web`. The build first compiles the
local engine.

## Rule syntax

Declare an actor with `seller : Agent` or name it explicitly with
`seller : Agent = "Alice"`. A jurisdiction assigned to a name is registered.
Priorities are signed integers with arbitrary precision. Comments start
with `--` or `//`.

An atom has three arguments: the deed name, the actor, and the grounding.
Bare `Anyone` and `World` are reserved keywords. `Anyone` is an actor
pattern for concrete performers other than `World`. `World` can ground
physical events or act as the actor in a natural event.

```text
seller : Agent
buyer : Agent
carrier : Agent
sale = "sale-contract"

delivery = atom("deliver goods", Anyone, World)
carrierDelivery = atom("deliver goods", carrier, World)
receipt = atom("register delivery", sale, sale)

deliveryDuty = JuralRelation {
  type = Duty, action = delivery,
  holder = seller, counterparty = buyer, jurisdiction = sale
}

contract = Jurisdiction {
  id = sale,
  priority = 1,
  rules = {
    Rule {
      priority = 10,
      condition = Always,
      conclusion = rel(deliveryDuty)
    },
    Rule {
      priority = 20,
      condition = requireAction(delivery),
      conclusion = act(receipt)
    }
  }
}
```

Compose actions with `joint`, `elective`, and `negate`. Conditions are
`Always`, `Never`, `requireAction(action)`, `requireRelation(relation)`,
`and(left, right)`, `or(left, right)`, and `not(condition)`.
A `rel(relation)` conclusion establishes a position. An `act(action)`
conclusion emits a concrete institutional deed.

## Meat-sale example

**Reset example** loads the meat-sale contract. Toggle the seller's ownership
at formation to produce **contract in effect**. The seller's delivery toggle
records the qualifying physical shipment in `World`. The buyer's payment
toggle records payment of the contract price to the seller in `World`.
The observations panel identifies each entry's **Actor** and **Grounding**.

Delivery alone discharges the delivery duty while payment stays due.
Timely payment alone leaves delivery due. When both performances are
complete, the sale emits the completion and title-registration deeds.
Ordinary obligations and powers then become dormant, and confidentiality
survives until the expiry fact is recorded.

Payment, its timing, and the elapsed deadline milestone are observations
grounded in `World`. When the deadline has passed and no timely payment was
observed, the sale emits the payment-breach deed. Paying the price after the
deadline leaves the late interest due. The separate payment of principal
plus interest is also physical. Resumption requires the buyer-attributed
finding that this qualifying late payment occurred during suspension.
That finding is grounded in `meatSaleC`. The sale is the actor and grounding
of emitted institutional deeds, including breach.

The sale records an institutional delivery default when the delivery duty
is outstanding and active, grace has passed, and the delay is unexcused.
That emitted default supplies the buyer's power to terminate. Qualifying
delivery prevents the rule from recording a default for that delay.


## Observations and results

A concrete observation starts **Absent**, meaning false in the current
snapshot. Switch it to **Occurred** to record it as true. For a required
`Anyone` fact, **Concrete actor** lists named performers found in the
current rule definitions. Registered jurisdictions and `World` are excluded
from the choices. Selecting an actor creates a toggle for that deed and grounding. Matching concrete
atoms declared in the editor also supply toggles. When two inputs refer
to the same exact deed, the workspace shows one toggle. `World` can supply
a concrete natural observation. The `Anyone` pattern matches non-`World`
actors.

Validation errors appear in **Snapshot results**. A missing-observations
error for `Anyone` means the workspace still needs a matching concrete deed
or a selection from the actor dropdown.

The results panel lists all defined relation components as **Active**,
**Defeated**, or **Dormant**. Joint duties and powers are listed by
canonical component. Institutional actions emitted during evaluation
appear in their own section. Toggle-driven observations remain in the
observations panel.

Rules and toggle settings are saved in browser storage. The workspace
evaluates the legal snapshot locally. See the [engine
documentation](../engine/README.md) for validation and defeat semantics.
