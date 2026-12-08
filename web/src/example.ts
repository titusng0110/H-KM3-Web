export const EXAMPLE_RULES = `-- A sale of goods, at a single moment in time.
seller : Agent
buyer  : Agent

delivery   = atom("deliver-goods", Some(seller))
inspection = atom("inspect-goods", Some(buyer))
acceptance = atom("accept-goods", Some(buyer))
rejection  = atom("reject-goods", Some(buyer))
payment    = atom("pay-price", Some(buyer))

saleContract = Jurisdiction {
  id       = "sale-contract",
  priority = 1,
  rules = {
    -- The seller owes delivery to the buyer.
    Rule {
      priority  = 10,
      condition = Always,
      conclusion = JuralRelation {
        type = Duty, action = delivery,
        holder = seller, counterparty = buyer,
        jurisdiction = "sale-contract"
      }
    },
    -- The buyer may inspect after delivery.
    Rule {
      priority  = 20,
      condition = requireAction(delivery),
      conclusion = JuralRelation {
        type = Privilege, action = inspection,
        holder = buyer, counterparty = seller,
        jurisdiction = "sale-contract"
      }
    },
    -- Delivery and inspection give the buyer a power to reject.
    Rule {
      priority  = 30,
      condition = and_K(
        requireAction(delivery),
        requireAction(inspection)
      ),
      conclusion = JuralRelation {
        type = Power, action = rejection,
        holder = buyer, counterparty = seller,
        jurisdiction = "sale-contract"
      }
    },
    -- Payment is owed after delivery and acceptance.
    Rule {
      priority  = 40,
      condition = and_K(
        requireAction(delivery),
        requireAction(acceptance)
      ),
      conclusion = JuralRelation {
        type = Duty, action = payment,
        holder = buyer, counterparty = seller,
        jurisdiction = "sale-contract"
      }
    }
  }
}`;

export const EXAMPLE_SNAPSHOT = `-- Observations describe this exact moment.
observe(delivery, true)
observe(inspection, true)
observe(acceptance, false)

-- Ask whether a relation is established.
query(JuralRelation {
  type = Power, action = rejection,
  holder = buyer, counterparty = seller,
  jurisdiction = "sale-contract"
})

query(JuralRelation {
  type = Duty, action = payment,
  holder = buyer, counterparty = seller,
  jurisdiction = "sale-contract"
})`;
