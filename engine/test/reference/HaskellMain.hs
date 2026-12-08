import HKM3
import Control.Monad (foldM, forM_)
import qualified Data.Set as Set

a,b :: Action
a = Atom "a" Nothing
b = Atom "b" (Just "alice")
actions = [a,b,Negate a,Negate b,Joint a b,Elective a b,Negate (Joint a b),Negate (Elective a b),Joint a (Elective b (Negate a))]
choose options number = options !! (number `mod` length options)
rel number = JuralRelation (choose [Duty,Privilege,Power,Immunity] number) (choose actions (number `div` 3))
  (choose ["alice","bob","charlie"] (number `div` 7)) (choose ["alice","bob","charlie"] (number `div` 11)) (choose ["j","k"] (number `div` 13))
cond number = case number `mod` 8 of
  0 -> Always
  1 -> Never
  2 -> RequireAction a
  3 -> RequireAction (Joint a b)
  4 -> RequireRelation (rel (number `div` 3))
  5 -> NotM3 (RequireRelation (rel (number `div` 5)))
  6 -> AndK (RequireRelation (rel (number `div` 7))) (RequireAction b)
  _ -> OrK (RequireRelation (rel (number `div` 11))) (RequireRelation (rel (number `div` 17)))
numbers seed = drop 1 $ iterate (\number -> (number * 48271 + 1) `mod` 2147483647) seed
makeContext seed = either (error . show) id (foldM (\ctx action -> observe action True ctx) base [a,b])
  where
    values = numbers seed
    ruleFor index = Rule (fromIntegral (index `mod` 3 + 1)) (cond (values !! (index*2))) (rel (values !! (index*2+1)))
    first = Jurisdiction "j" 1 (Set.fromList [ruleFor 0,ruleFor 1,ruleFor 2])
    second = Jurisdiction "k" 2 (Set.fromList [ruleFor 3,ruleFor 4])
    base = addJurisdiction first (addJurisdiction second emptyContext)
code result = case result of
  Right True -> "T"
  Right False -> "F"
  Left (DuplicatePriority _ _) -> "DP"
  Left (DuplicateJurisdictionPriority _) -> "DJ"
  Left (UnknownJurisdiction _) -> "UJ"
  Left (CyclicDependencies _) -> "CY"
  Left (MissingObservations _) -> "MO"
  Left (InconsistentDuties _ _) -> "ID"
main = forM_ [1..5000] $ \seed -> do
  let ctx = makeContext seed
  forM_ (zip [0::Int ..] (take 4 (numbers (seed+20000)))) $ \(index,value) ->
    putStrLn (show seed ++ ":" ++ show index ++ ":" ++ code (query ctx (rel value)))
