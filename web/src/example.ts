export const EXAMPLE_RULES = `-- Meat sale contract
buyer : Agent = "EatMart"
seller : Agent = "Great Argentinian Meat Company"
sale = "meatSaleC"

-- Findings supplied through the snapshot toggles
sellerOwnedGoods = atom("seller owned the goods at formation", seller, sale)
paymentDeadlinePassed = atom("payment deadline has passed", World, World)
buyerPaidContractPrice = atom("buyer paid the contract price to seller", buyer, World)
buyerPaidContractPriceOnTime = atom("buyer paid the contract price to seller before the payment deadline", buyer, World)
buyerPaidPriceAndInterestLate = atom("buyer paid the late amount including interest to seller", buyer, World)
latePaymentDuringSuspension = atom("the buyer's qualifying late payment occurred during suspension", buyer, sale)
sellerExercisedSuspension = atom("seller validly exercised the suspension power", seller, sale)
buyerExercisedResumption = atom("buyer validly exercised the resumption power", buyer, sale)
deliveryGracePeriodPassed = atom("delivery grace period has passed", World, World)
deliveryDelayUnexcused = atom("the seller's delivery delay is unexcused", seller, sale)
buyerExercisedTermination = atom("buyer validly exercised the termination power", buyer, sale)
confidentialityPeriodExpired = atom("post-termination confidentiality period has expired", World, World)

-- Constitutive acts determined by the rules
commencement = atom("record the sale's commencement", sale, sale)
contractInEffect = atom("contract in effect", sale, sale)
deliverySuspended = atom("delivery obligation suspended", sale, sale)
deliveryRecorded = atom("record qualifying delivery", sale, sale)
saleCompleted = atom("record completion of the sale", sale, sale)
paymentBreach = atom("record buyer's breach of the payment obligation", sale, sale)
deliveryDefault = atom("record seller's unexcused delivery default after the grace period", sale, sale)

-- Delivery, payments, and institutional actions
deliveryDescription = "deliver 1000 kg of AAA meat in one shipment to EatMart's warehouse within the delivery period"
deliverMeat = atom(deliveryDescription, Anyone, World)
sellerDeliveredGoods = atom(deliveryDescription, seller, World)
payOnTime = atom("pay CAD 10000 before the payment deadline", buyer, World)
payLate = atom("pay CAD 10500 including late interest", buyer, World)
payLateInterest = atom("pay CAD 500 in outstanding late interest", buyer, World)
suspendDelivery = atom("suspend the delivery obligation", seller, sale)
resumeDelivery = atom("resume the delivery obligation", buyer, sale)
terminateSale = atom("terminate the sale for delivery delay", buyer, sale)
registerTitle = atom("register title passing from seller to buyer", sale, sale)

-- O1, O2, O3
sellerDelivery = JuralRelation {
  type = Duty, action = deliverMeat,
  holder = seller, counterparty = buyer, jurisdiction = sale
}
buyerPayment = JuralRelation {
  type = Duty, action = payOnTime,
  holder = buyer, counterparty = seller, jurisdiction = sale
}
buyerLatePayment = JuralRelation {
  type = Duty, action = payLate,
  holder = buyer, counterparty = seller, jurisdiction = sale
}

buyerLateInterest = JuralRelation {
  type = Duty, action = payLateInterest,
  holder = buyer, counterparty = seller, jurisdiction = sale
}

-- SO1, SO2
sellerConfidentiality = JuralRelation {
  type = Duty, action = negate(atom("disclose this contract", seller, World)),
  holder = seller, counterparty = buyer, jurisdiction = sale
}
buyerConfidentiality = JuralRelation {
  type = Duty, action = negate(atom("disclose this contract", buyer, World)),
  holder = buyer, counterparty = seller, jurisdiction = sale
}

-- P1, P2, P3
sellerSuspension = JuralRelation {
  type = Power, action = suspendDelivery,
  holder = seller, counterparty = buyer, jurisdiction = sale
}
buyerResumption = JuralRelation {
  type = Power, action = resumeDelivery,
  holder = buyer, counterparty = seller, jurisdiction = sale
}
buyerTermination = JuralRelation {
  type = Power, action = terminateSale,
  holder = buyer, counterparty = seller, jurisdiction = sale
}

deliveryExcused = JuralRelation {
  type = Privilege, action = negate(deliverMeat),
  holder = seller, counterparty = buyer, jurisdiction = sale
}
sellerImmunity = JuralRelation {
  type = Immunity, action = atom("assign a contractual obligation or power", buyer, sale),
  holder = seller, counterparty = buyer, jurisdiction = sale
}
buyerImmunity = JuralRelation {
  type = Immunity, action = atom("assign a contractual obligation or power", seller, sale),
  holder = buyer, counterparty = seller, jurisdiction = sale
}

formed = requireAction(sellerOwnedGoods)
ended = requireAction(buyerExercisedTermination)
resumed = requireAction(buyerExercisedResumption)
openBeforeCompletion = and(formed, and(requireAction(commencement), not(ended)))
completed = requireAction(saleCompleted)
active = requireAction(contractInEffect)
delivered = requireAction(deliveryRecorded)
deliveryOutstanding = and(active, not(delivered))
surviving = and(formed, and(or(ended, completed), not(requireAction(confidentialityPeriodExpired))))
activeOrSurviving = or(active, surviving)
paymentDefault = requireAction(paymentBreach)
suspended = requireAction(deliverySuspended)
latePayment = requireAction(latePaymentDuringSuspension)
onTimePayment = requireAction(buyerPaidContractPriceOnTime)
pricePaid = or(requireAction(buyerPaidContractPrice), onTimePayment)
timelyPricePaid = and(not(paymentDefault), pricePaid)
lateAmountPaid = requireAction(buyerPaidPriceAndInterestLate)
fullyPaid = or(timelyPricePaid, lateAmountPaid)
lateAmountOutstanding = and(active, and(paymentDefault, not(fullyPaid)))
suspensionGrounds = and(requireRelation(sellerDelivery), and(paymentDefault, not(fullyPaid)))
-- Termination requires an effective delivery duty and an unexcused delay.
terminationGrounds = and(requireRelation(sellerDelivery),
  and(requireAction(deliveryGracePeriodPassed), requireAction(deliveryDelayUnexcused)))

meatSale = Jurisdiction {
  id = sale,
  priority = 1,
  rules = {
    Rule { priority = 1, condition = Always, conclusion = act(commencement) },
    Rule {
      priority = 2,
      condition = and(openBeforeCompletion, not(completed)),
      conclusion = act(contractInEffect)
    },
    Rule {
      priority = 3,
      condition = and(deliveryOutstanding, and(requireAction(sellerExercisedSuspension), not(resumed))),
      conclusion = act(deliverySuspended)
    },
    Rule {
      priority = 4,
      condition = and(openBeforeCompletion, requireAction(deliverMeat)),
      conclusion = act(deliveryRecorded)
    },
    Rule { priority = 5, condition = and(delivered, fullyPaid), conclusion = act(saleCompleted) },
    Rule {
      priority = 6,
      condition = and(openBeforeCompletion, and(requireAction(paymentDeadlinePassed), not(onTimePayment))),
      conclusion = act(paymentBreach)
    },
    Rule { priority = 7, condition = terminationGrounds, conclusion = act(deliveryDefault) },
    Rule { priority = 10, condition = deliveryOutstanding, conclusion = rel(sellerDelivery) },
    Rule {
      priority = 20,
      condition = and(active, and(not(paymentDefault), not(fullyPaid))),
      conclusion = rel(buyerPayment)
    },
    Rule {
      priority = 30,
      condition = and(lateAmountOutstanding, not(pricePaid)),
      conclusion = rel(buyerLatePayment)
    },
    Rule { priority = 31, condition = and(lateAmountOutstanding, pricePaid), conclusion = rel(buyerLateInterest) },
    Rule { priority = 40, condition = activeOrSurviving, conclusion = rel(sellerConfidentiality) },
    Rule { priority = 50, condition = activeOrSurviving, conclusion = rel(buyerConfidentiality) },
    Rule { priority = 60, condition = suspensionGrounds, conclusion = rel(sellerSuspension) },
    Rule {
      priority = 70,
      condition = and(active, and(suspended, and(lateAmountPaid, latePayment))),
      conclusion = rel(buyerResumption)
    },
    Rule { priority = 80, condition = requireAction(deliveryDefault), conclusion = rel(buyerTermination) },
    Rule { priority = 90, condition = and(active, suspended), conclusion = rel(deliveryExcused) },
    Rule { priority = 100, condition = activeOrSurviving, conclusion = rel(sellerImmunity) },
    Rule { priority = 110, condition = activeOrSurviving, conclusion = rel(buyerImmunity) },
    Rule { priority = 120, condition = completed, conclusion = act(registerTitle) }
  }
}`;
