module HKM3
  ( Agent, Priority, JurisdictionId
  , Action(..), HohfeldianType(..), JuralRelation(..), Element(..)
  , Rule(..), Jurisdiction(..), Context, emptyContext, addJurisdiction, observe
  , M3(..), notM3, andK, orK, condM3, equivalentAction
  , ObservationError(..), ValidationError(..), validate, query, evalElement
  ) where

import Data.Graph (SCC(..), stronglyConnComp)
import Data.List (find, group, sort, sortOn)
import Data.Maybe (isJust, mapMaybe)
import qualified Data.Map.Strict as Map
import qualified Data.Set as Set

type Agent = String
type Priority = Integer
type JurisdictionId = String

data Action = Atom String (Maybe Agent) | Joint Action Action
            | Elective Action Action | Negate Action
  deriving (Eq, Ord, Show)

data HohfeldianType = Duty | Privilege | Power | Immunity
  deriving (Eq, Ord, Show)

data JuralRelation = JuralRelation
  { relationType :: HohfeldianType, action :: Action, holder :: Agent
  , counterparty :: Agent, jurisdiction :: JurisdictionId
  } deriving (Eq, Ord, Show)

data Element = Always | Never | RequireAction Action | RequireRelation JuralRelation
             | AndK Element Element | OrK Element Element | NotM3 Element
  deriving (Eq, Ord, Show)

data Rule = Rule
  { rulePriority :: Priority, condition :: Element, conclusion :: JuralRelation
  } deriving (Eq, Ord, Show)

data Jurisdiction = Jurisdiction
  { jurisdictionId :: JurisdictionId, jurisdictionPriority :: Priority
  , rules :: Set.Set Rule
  } deriving (Eq, Show)

-- Observations are supplied for atomic actions. Jurisdictions contain rules
-- that derive from their authority, not necessarily the relations they regulate.
data Context = Context
  { jurisdictionRegistry :: Map.Map JurisdictionId Jurisdiction
  , observations :: Map.Map Action Bool
  } deriving (Eq, Show)

emptyContext :: Context
emptyContext = Context Map.empty Map.empty

-- Adding an existing identifier replaces that jurisdiction in the snapshot.
addJurisdiction :: Jurisdiction -> Context -> Context
addJurisdiction legalAuthority context = context
  { jurisdictionRegistry = Map.insert (jurisdictionId legalAuthority) legalAuthority
      (jurisdictionRegistry context) }

data ObservationError = NonAtomicObservation Action deriving (Eq, Show)

-- Compound actions are evaluated from their atoms and cannot be observed.
observe :: Action -> Bool -> Context -> Either ObservationError Context
observe observedAction@(Atom _ _) occurred context = Right context
  { observations = Map.insert observedAction occurred (observations context) }
observe observedAction _ _ = Left (NonAtomicObservation observedAction)

data M3 = T | F | U deriving (Eq, Ord, Show)

notM3 :: M3 -> M3
notM3 T = F
notM3 F = T
notM3 U = U

andK, orK :: M3 -> M3 -> M3
andK F _ = F
andK _ F = F
andK T T = T
andK _ _ = U
orK T _ = T
orK _ T = T
orK F F = F
orK _ _ = U

condM3 :: M3 -> M3 -> M3 -> M3
condM3 T whenTrue _ = whenTrue
condM3 F _ whenFalse = whenFalse
condM3 U _ _ = U

-- Action is also the canonical representation: negation is pushed down to
-- atoms, and joint/elective terms are flattened, sorted and deduplicated.
-- Each call to combineActions receives two actions, so its list is nonempty.
normalizeAction :: Action -> Action
normalizeAction atomic@(Atom _ _) = atomic
normalizeAction (Negate underlyingAction) = negateAction (normalizeAction underlyingAction)
normalizeAction (Joint firstAction secondAction) =
  combineJoint (normalizeAction firstAction) (normalizeAction secondAction)
normalizeAction (Elective firstAction secondAction) =
  combineElective (normalizeAction firstAction) (normalizeAction secondAction)

negateAction :: Action -> Action
negateAction atomic@(Atom _ _) = Negate atomic
negateAction (Negate underlyingAction) = underlyingAction
negateAction (Joint firstAction secondAction) =
  combineElective (negateAction firstAction) (negateAction secondAction)
negateAction (Elective firstAction secondAction) =
  combineJoint (negateAction firstAction) (negateAction secondAction)

jointComponents :: Action -> [Action]
jointComponents (Joint firstAction secondAction) =
  jointComponents firstAction ++ jointComponents secondAction
jointComponents singleAction = [singleAction]

electiveComponents :: Action -> [Action]
electiveComponents (Elective firstAction secondAction) =
  electiveComponents firstAction ++ electiveComponents secondAction
electiveComponents singleAction = [singleAction]

combineActions :: (Action -> Action -> Action) -> (Action -> [Action]) -> Action -> Action -> Action
combineActions actionConstructor extractComponents firstAction secondAction =
  foldr1 actionConstructor . Set.toAscList . Set.fromList $
    extractComponents firstAction ++ extractComponents secondAction

combineJoint, combineElective :: Action -> Action -> Action
combineJoint = combineActions Joint jointComponents
combineElective = combineActions Elective electiveComponents

equivalentAction :: Action -> Action -> Bool
equivalentAction firstAction secondAction =
  normalizeAction firstAction == normalizeAction secondAction

-- A normalized relation identifies the underlying duty or power and its
-- parties. Its jurisdiction is where the relation arises; the source of a
-- rule establishing it is recorded separately by IndexedRule.
data RelationKind = Conduct | Competence deriving (Eq, Ord, Show)
data RelationKey = RelationKey
  { relationKind :: RelationKind
  , relationAction :: Action
  , actingParty :: Agent
  , affectedParty :: Agent
  , relationJurisdiction :: JurisdictionId
  } deriving (Eq, Ord, Show)

data NormativePosition = NormativePosition
  { positionRelation :: RelationKey
  , isAffirmative :: Bool
  } deriving (Eq, Ord, Show)

-- A privilege denies the duty to refrain; immunity denies the counterparty's
-- power over the immunity holder. Silence establishes neither side.
normalizeRelation :: JuralRelation -> NormativePosition
normalizeRelation relation = case relationType relation of
  Duty      -> position Conduct normalizedAction relationHolder otherParty True
  Privilege -> position Conduct (negateAction normalizedAction) relationHolder otherParty False
  Power     -> position Competence normalizedAction relationHolder otherParty True
  Immunity  -> position Competence normalizedAction otherParty relationHolder False
  where
    normalizedAction = normalizeAction (action relation)
    relationHolder = holder relation
    otherParty = counterparty relation
    position kind normalizedConduct actor affected affirmative = NormativePosition
      (RelationKey kind normalizedConduct actor affected (jurisdiction relation)) affirmative

data ValidationError
  = DuplicatePriority JurisdictionId Priority
  | DuplicateJurisdictionPriority Priority
  | UnknownJurisdiction JurisdictionId
  | CyclicDependencies [(JurisdictionId, Priority)]
  | MissingObservations [Action]
  | InconsistentDuties JuralRelation JuralRelation
  deriving (Eq, Show)

type RuleId = (JurisdictionId, Priority)

data IndexedRule = IndexedRule
  { ruleId :: RuleId
  , authorityPriority :: Priority
  , indexedRule :: Rule
  } deriving (Eq, Show)

-- The rank of the authority is considered before its local rule rank.
precedence :: IndexedRule -> (Priority, Priority)
precedence authorityRule = (authorityPriority authorityRule, snd (ruleId authorityRule))

allRules :: Context -> [IndexedRule]
allRules context =
  [ IndexedRule (jurisdictionId authority, rulePriority authorityRule)
      (jurisdictionPriority authority) authorityRule
  | authority <- Map.elems (jurisdictionRegistry context)
  , authorityRule <- Set.toList (rules authority)
  ]

-- Conflict and defeat require matching parties; prerequisite dependencies
-- intentionally ignore parties, so they use a separate, action-based index.
type PartyBucket = (RelationKind, Agent, Agent, JurisdictionId)
type PrerequisiteKey = (RelationKind, JurisdictionId, Action)

data RuleIndex = RuleIndex
  { indexedAuthorities :: [IndexedRule]
  , byPartyBucket :: Map.Map PartyBucket [IndexedRule]
  , byPrereqKey :: Map.Map PrerequisiteKey [RuleId]
  }

partyBucket :: RelationKey -> PartyBucket
partyBucket relation =
  (relationKind relation, actingParty relation, affectedParty relation, relationJurisdiction relation)

rulePosition :: IndexedRule -> NormativePosition
rulePosition = normalizeRelation . conclusion . indexedRule

bucketForRule :: IndexedRule -> PartyBucket
bucketForRule = partyBucket . positionRelation . rulePosition

rulesInBucket :: RuleIndex -> PartyBucket -> [IndexedRule]
rulesInBucket index bucket = Map.findWithDefault [] bucket (byPartyBucket index)

buildRuleIndex :: Context -> RuleIndex
buildRuleIndex context = RuleIndex authorityRules partyBuckets prerequisiteKeys
  where
    authorityRules = allRules context
    -- fromListWith prepends; reverse each bucket to preserve original rule order.
    partyBuckets = Map.map reverse $ Map.fromListWith (++)
      [(bucketForRule authorityRule, [authorityRule]) | authorityRule <- authorityRules]
    prerequisiteKeys = Map.map reverse $ Map.fromListWith (++)
      [ ((relationKind relation, relationJurisdiction relation, coveredAction), [ruleId authorityRule])
      | authorityRule <- authorityRules
      , let position = rulePosition authorityRule
      , let relation = positionRelation position
      , coveredAction <- coveredActions position ]

referencedRelations :: Element -> [JuralRelation]
referencedRelations (RequireRelation relation) = [relation]
referencedRelations (AndK firstCondition secondCondition) =
  referencedRelations firstCondition ++ referencedRelations secondCondition
referencedRelations (OrK firstCondition secondCondition) =
  referencedRelations firstCondition ++ referencedRelations secondCondition
referencedRelations (NotM3 nestedCondition) = referencedRelations nestedCondition
referencedRelations _ = []

atomicActions :: Action -> Set.Set Action
atomicActions atomic@(Atom _ _) = Set.singleton atomic
atomicActions (Joint firstAction secondAction) =
  Set.union (atomicActions firstAction) (atomicActions secondAction)
atomicActions (Elective firstAction secondAction) =
  Set.union (atomicActions firstAction) (atomicActions secondAction)
atomicActions (Negate underlyingAction) = atomicActions underlyingAction

conditionAtoms :: Element -> Set.Set Action
conditionAtoms (RequireAction requiredAction) = atomicActions requiredAction
conditionAtoms (AndK firstCondition secondCondition) =
  Set.union (conditionAtoms firstCondition) (conditionAtoms secondCondition)
conditionAtoms (OrK firstCondition secondCondition) =
  Set.union (conditionAtoms firstCondition) (conditionAtoms secondCondition)
conditionAtoms (NotM3 nestedCondition) = conditionAtoms nestedCondition
conditionAtoms _ = Set.empty

requireObservations :: Context -> Set.Set Action -> Either ValidationError ()
requireObservations context requiredAtoms =
  case Set.toAscList (requiredAtoms `Set.difference` Map.keysSet (observations context)) of
    [] -> Right ()
    missingAtoms -> Left (MissingObservations missingAtoms)

-- Affirmative joint rules cover each component; denials cover only their exact
-- action. Elective actions remain indivisible when finding joint components.
positionCoversRelation :: RelationKey -> NormativePosition -> Bool
positionCoversRelation requestedRelation position =
  relationKind requestedRelation == relationKind ruleRelation &&
  actingParty requestedRelation == actingParty ruleRelation &&
  affectedParty requestedRelation == affectedParty ruleRelation &&
  relationJurisdiction requestedRelation == relationJurisdiction ruleRelation &&
  (if isAffirmative position
    then relationAction requestedRelation `elem` jointComponents (relationAction ruleRelation)
    else relationAction requestedRelation == relationAction ruleRelation)
  where
    ruleRelation = positionRelation position

coveredActions :: NormativePosition -> [Action]
coveredActions position
  | isAffirmative position = jointComponents (relationAction (positionRelation position))
  | otherwise = [relationAction (positionRelation position)]

-- If the higher-priority position conflicts with the lower one at the given
-- action, return the action at which the higher position must be evaluated.
-- Opposing duties use the dual action; a denial uses the same action.
conflictScope :: Action -> NormativePosition -> NormativePosition -> Maybe Action
conflictScope requestedAction lowerPosition higherPosition
  | not (positionCoversRelation requestedRelation lowerPosition) = Nothing
  | isAffirmative lowerPosition /= isAffirmative higherPosition &&
      positionCoversRelation requestedRelation higherPosition = Just requestedAction
  | relationKind requestedRelation == Conduct &&
      isAffirmative lowerPosition && isAffirmative higherPosition &&
      positionCoversRelation (requestedRelation { relationAction = oppositeAction }) higherPosition = Just oppositeAction
  | otherwise = Nothing
  where
    requestedRelation = (positionRelation lowerPosition) { relationAction = requestedAction }
    oppositeAction = negateAction requestedAction

rulesConflict :: Rule -> Rule -> Bool
rulesConflict firstRule secondRule =
  any (\coveredAction -> isJust (conflictScope coveredAction firstPosition secondPosition))
      (coveredActions firstPosition)
  where
    firstPosition = normalizeRelation (conclusion firstRule)
    secondPosition = normalizeRelation (conclusion secondRule)

-- A joint query checks for an exact denial before querying its components.
queryActions :: Action -> [Action]
queryActions jointAction@(Joint _ _) = jointAction : jointComponents jointAction
queryActions singleAction = [singleAction]

-- A joint exclusion is either an exact denial of a joint relation or an
-- affirmative duty to refrain from the joint action. An affirmative joint
-- rule may contain multiple exclusions among its components.
jointExclusionComponents :: IndexedRule -> [(RelationKey, [Action])]
jointExclusionComponents authorityRule
  | not (isAffirmative position) = case relationAction relation of
      jointAction@(Joint _ _) -> [(relation, jointComponents jointAction)]
      _ -> []
  | relationKind relation == Conduct =
      [ (relation { relationAction = component }, jointComponents excludedAction)
      | component <- coveredActions position
      , let excludedAction = negateAction component
      , Joint _ _ <- [excludedAction] ]
  | otherwise = []
  where
    position = rulePosition authorityRule
    relation = positionRelation position

ruleConcludesAffirmativeComponent :: RelationKey -> Action -> IndexedRule -> Bool
ruleConcludesAffirmativeComponent excludedRelation component authorityRule =
  isAffirmative position &&
    positionCoversRelation (excludedRelation { relationAction = component }) position
  where
    position = normalizeRelation (conclusion (indexedRule authorityRule))

allComponentsHavePotentialSupport :: RelationKey -> [Action] -> [IndexedRule] -> Bool
allComponentsHavePotentialSupport excludedRelation components supportingRules =
  all (\component -> any (ruleConcludesAffirmativeComponent excludedRelation component) supportingRules) components

-- Compute potential component supporters once per exclusion. The graph then has
-- ordinary rule-to-rule edges, while evaluation checks the complete group.
possibleJointDefeaters :: [IndexedRule] -> IndexedRule -> Set.Set RuleId
possibleJointDefeaters authorityRules exclusionRule = Set.fromList
  [ ruleId supportingRule
  | (excludedRelation, components) <- jointExclusionComponents exclusionRule
  , allComponentsHavePotentialSupport excludedRelation components higherPriorityRules
  , supportingRule <- higherPriorityRules
  , any (\component -> ruleConcludesAffirmativeComponent excludedRelation component supportingRule) components ]
  where
    higherPriorityRules = [authorityRule | authorityRule <- authorityRules,
                           precedence authorityRule > precedence exclusionRule]

-- A lower-priority component may be defeated by an effective exclusion when
-- every other component has potential support above that component's rank.
-- The supporting rules need not outrank the exclusion itself.
potentialComponentDefeaters :: RuleIndex -> IndexedRule -> Action -> [(IndexedRule, Action, [(Action, [IndexedRule])])]
potentialComponentDefeaters index dependentRule requestedAction
  | not (isAffirmative (rulePosition dependentRule)) = []
  | otherwise =
      [ (exclusionRule, relationAction excludedRelation, supportersByComponent)
      | exclusionRule <- higherRules
      , (excludedRelation, components) <- jointExclusionComponents exclusionRule
      , requestedAction `elem` components
      , let supportersByComponent =
              [ (otherComponent, [ supportingRule | supportingRule <- higherRules
                , ruleConcludesAffirmativeComponent excludedRelation otherComponent supportingRule ])
              | otherComponent <- components, otherComponent /= requestedAction ]
      , all (not . null . snd) supportersByComponent ]
  where
    higherRules = [authorityRule | authorityRule <- rulesInBucket index (bucketForRule dependentRule),
                   precedence authorityRule > precedence dependentRule]

-- Prerequisite edges ignore parties; conflict and joint-defeat edges do not.
dependencyTargets :: RuleIndex -> Map.Map RuleId (Set.Set RuleId) -> IndexedRule -> [RuleId]
dependencyTargets index potentialJointDefeatEdges dependentRule = Set.toAscList $
  Set.unions [requiredRelationRules, conflictingRules, jointDefeaters, componentDefeaters]
  where
    dependent = indexedRule dependentRule
    requiredRelationRules = Set.fromList
      [ prerequisiteId
      | referencedRelation <- referencedRelations (condition dependent)
      , let requestedRelation = positionRelation (normalizeRelation referencedRelation)
      , requestedAction <- queryActions (relationAction requestedRelation)
      , prerequisiteId <- Map.findWithDefault []
          (relationKind requestedRelation, relationJurisdiction requestedRelation, requestedAction)
          (byPrereqKey index) ]
    conflictingRules = Set.fromList
      [ ruleId candidate
      | candidate <- rulesInBucket index (bucketForRule dependentRule)
      , precedence candidate > precedence dependentRule
      , rulesConflict dependent (indexedRule candidate) ]
    jointDefeaters = Map.findWithDefault Set.empty (ruleId dependentRule) potentialJointDefeatEdges
    componentDefeaters = Set.fromList
      [ ruleId supportingRule
      | isAffirmative (rulePosition dependentRule)
      , component <- coveredActions (rulePosition dependentRule)
      , (exclusionRule, _, supportersByComponent) <- potentialComponentDefeaters index dependentRule component
      , supportingRule <- exclusionRule : concatMap snd supportersByComponent ]

validate :: Context -> Either ValidationError ()
validate context = validateWithIndex context (buildRuleIndex context)

validateWithIndex :: Context -> RuleIndex -> Either ValidationError ()
validateWithIndex context index = do
  validateJurisdictionPriorities
  mapM_ validateLocalPriorities (Map.elems registry)
  mapM_ validateRuleJurisdictions indexedRules
  case [cycleIds | CyclicSCC cycleIds <- stronglyConnComp dependencyGraph] of
    cycleIds : _ -> Left (CyclicDependencies cycleIds)
    [] -> Right ()
  requireObservations context requiredAtoms
  case find contradictsOpposite dutyConsistencyCandidates of
    Just duty -> Left (InconsistentDuties
      (dutyRelationFromKey duty) (dutyRelationFromKey (oppositeDuty duty)))
    Nothing -> Right ()
  where
    registry = jurisdictionRegistry context
    indexedRules = indexedAuthorities index
    validateJurisdictionPriorities =
      let priorities = sort (map jurisdictionPriority (Map.elems registry))
          duplicates = filter ((> 1) . length) (group priorities)
      in case duplicates of
        (duplicate : _) : _ -> Left (DuplicateJurisdictionPriority duplicate)
        _ -> Right ()
    validateLocalPriorities authority =
      let priorities = sort (map rulePriority (Set.toList (rules authority)))
          duplicates = filter ((> 1) . length) (group priorities)
      in case duplicates of
        (duplicate : _) : _ -> Left (DuplicatePriority (jurisdictionId authority) duplicate)
        _ -> Right ()
    validateRuleJurisdictions authorityRule =
      let authorityRuleDefinition = indexedRule authorityRule
      in mapM_ validateRelationJurisdiction
           (conclusion authorityRuleDefinition : referencedRelations (condition authorityRuleDefinition))
    validateRelationJurisdiction relation
      | Map.member (jurisdiction relation) registry = Right ()
      | otherwise = Left (UnknownJurisdiction (jurisdiction relation))
    dependencyGraph =
      [ (ruleId dependent, ruleId dependent,
          dependencyTargets index potentialJointDefeatEdges dependent)
      | dependent <- indexedRules ]
    potentialJointDefeatEdges = Map.fromList
      [(ruleId authorityRule, possibleJointDefeaters
          (rulesInBucket index (bucketForRule authorityRule)) authorityRule)
      | authorityRule <- indexedRules]
    requiredAtoms = Set.unions
      [ conditionAtoms (condition (indexedRule authorityRule))
      | authorityRule <- indexedRules ]
    -- Any established non-joint duty must be covered by an affirmative rule.
    -- One of an action and its dual is non-joint, so these finite candidates
    -- suffice to check contradictions even when the other duty is a joint
    -- action assembled from independently established components.
    dutyConsistencyCandidates = Set.toAscList . Set.fromList $
      [ key { relationAction = candidateAction }
      | authorityRule <- indexedRules
      , let position = normalizeRelation (conclusion (indexedRule authorityRule))
      , isAffirmative position
      , let key = positionRelation position
      , relationKind key == Conduct
      , candidateAction <- coveredActions position ]
    oppositeDuty key = key { relationAction = negateAction (relationAction key) }
    contradictsOpposite key = detachedValue context index key == T &&
      detachedValue context index (oppositeDuty key) == T
    dutyRelationFromKey key = JuralRelation Duty (relationAction key) (actingParty key)
      (affectedParty key) (relationJurisdiction key)

-- An invalid context is an error, never a false legal conclusion.
query :: Context -> JuralRelation -> Either ValidationError Bool
query context relation = do
  validateWithIndex context index
  if Map.member (jurisdiction relation) (jurisdictionRegistry context)
    then Right (relationHolds context index relation)
    else Left (UnknownJurisdiction (jurisdiction relation))
  where
    index = buildRuleIndex context

evalElement :: Context -> Element -> Either ValidationError M3
evalElement context prerequisite = do
  validateWithIndex context index
  mapM_ checkJurisdiction (referencedRelations prerequisite)
  requireObservations context (conditionAtoms prerequisite)
  Right (evaluateCondition context index prerequisite)
  where
    index = buildRuleIndex context
    checkJurisdiction relation
      | Map.member (jurisdiction relation) (jurisdictionRegistry context) = Right ()
      | otherwise = Left (UnknownJurisdiction (jurisdiction relation))

-- Relation prerequisites use the Boolean result requested by the public API:
-- U is not an established relation and therefore maps to False.
relationHolds :: Context -> RuleIndex -> JuralRelation -> Bool
relationHolds context index relation =
  detachedValue context index (positionRelation requestedPosition) == expectedValue
  where
    requestedPosition = normalizeRelation relation
    expectedValue = if isAffirmative requestedPosition then T else F

detachedValue :: Context -> RuleIndex -> RelationKey -> M3
detachedValue context index requestedRelation =
  case find (ruleEffectiveForAction context index requestedAction) candidates of
    Just authorityRule ->
      if isAffirmative (normalizeRelation (conclusion (indexedRule authorityRule))) then T else F
    Nothing -> case requestedAction of
      Joint _ _ -> foldr andK T
        [detachedValue context index (requestedRelation { relationAction = component })
        | component <- jointComponents requestedAction]
      _ -> U
  where
    requestedAction = relationAction requestedRelation
    candidates = reverse . sortOn precedence $
      [authorityRule | authorityRule <- rulesInBucket index (partyBucket requestedRelation),
       positionCoversRelation requestedRelation (normalizeRelation (conclusion (indexedRule authorityRule)))]

-- A rule can be defeated only by a higher-precedence conflicting rule that is
-- itself effective at the conflicting action. This permits revival.
ruleEffectiveForAction :: Context -> RuleIndex -> Action -> IndexedRule -> Bool
ruleEffectiveForAction context index requestedAction authorityRule =
  evaluateCondition context index (condition currentRule) == T &&
    not (any (\(conflictAction, higherRule) ->
      ruleEffectiveForAction context index conflictAction higherRule) defeaters) &&
    not jointExclusionDefeated &&
    not componentDefeated
  where
    currentRule = indexedRule authorityRule
    currentPosition = normalizeRelation (conclusion currentRule)
    conflictWith higherRule = do
      conflictAction <- conflictScope requestedAction currentPosition
        (normalizeRelation (conclusion (indexedRule higherRule)))
      pure (conflictAction, higherRule)
    defeaters = mapMaybe conflictWith
      higherRules
    jointExclusionDefeated = any exclusionDefeated (jointExclusionComponents authorityRule)
    exclusionDefeated (excludedRelation, components) =
      requestedAction == relationAction excludedRelation &&
      allComponentsHavePotentialSupport excludedRelation components higherRules &&
      all (\component -> any (\higherRule ->
        ruleConcludesAffirmativeComponent excludedRelation component higherRule &&
        ruleEffectiveForAction context index component higherRule) higherRules) components
    componentDefeated = any exclusionApplies
      (potentialComponentDefeaters index authorityRule requestedAction)
    exclusionApplies (exclusionRule, exclusionAction, supportersByComponent) =
      ruleEffectiveForAction context index exclusionAction exclusionRule &&
      all (\(otherComponent, supportingRules) -> any
        (ruleEffectiveForAction context index otherComponent) supportingRules) supportersByComponent
    higherRules = [higherRule | higherRule <- rulesInBucket index (bucketForRule authorityRule),
                    precedence higherRule > precedence authorityRule]

actionOccurred :: Context -> Action -> Bool
actionOccurred context atomic@(Atom _ _) = observations context Map.! atomic
actionOccurred context (Joint firstAction secondAction) =
  actionOccurred context firstAction && actionOccurred context secondAction
actionOccurred context (Elective firstAction secondAction) =
  actionOccurred context firstAction || actionOccurred context secondAction
actionOccurred context (Negate underlyingAction) = not (actionOccurred context underlyingAction)

evaluateCondition :: Context -> RuleIndex -> Element -> M3
evaluateCondition _ _ Always = T
evaluateCondition _ _ Never = F
evaluateCondition context _ (RequireAction requiredAction) =
  if actionOccurred context requiredAction then T else F
evaluateCondition context index (RequireRelation requiredRelation) =
  if relationHolds context index requiredRelation then T else F
evaluateCondition context index (AndK firstCondition secondCondition) =
  andK (evaluateCondition context index firstCondition) (evaluateCondition context index secondCondition)
evaluateCondition context index (OrK firstCondition secondCondition) =
  orK (evaluateCondition context index firstCondition) (evaluateCondition context index secondCondition)
evaluateCondition context index (NotM3 nestedCondition) = notM3 (evaluateCondition context index nestedCondition)
