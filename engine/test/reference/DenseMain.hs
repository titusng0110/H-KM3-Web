import HKM3
import Control.Monad (foldM, forM_)
import qualified Data.Set as Set

a = Atom "a" Nothing
b = Atom "b" Nothing
c = Atom "c" Nothing
actions = [a,b,c,Negate a,Negate b,Joint a b,Elective a b,Negate (Joint a b),Joint (Negate (Joint a b)) c,Joint a (Elective b c)]
choose xs n = xs !! (n `mod` length xs)
rel n = JuralRelation typ (choose actions (n `div` 7)) (if typ == Immunity then "bob" else "alice") (if typ == Immunity then "alice" else "bob") "j" where typ = choose [Duty,Duty,Duty,Privilege,Power,Immunity] n
conditionFor n = case n `mod` 8 of
  0 -> Never
  1 -> RequireAction a
  2 -> RequireAction (Negate b)
  3 -> RequireRelation (rel (n `div` 13))
  _ -> Always
numbers seed = drop 1 $ iterate (\n -> (n * 48271 + 1) `mod` 2147483647) seed
model seed = either (error . show) id (foldM (\ctx (act,v) -> observe act v ctx) base [(a,True),(b,False),(c,True)]) where
  values = numbers seed
  makeRule index = Rule (fromIntegral (index + 1)) (conditionFor (values !! (2*index))) (rel (values !! (2*index+1)))
  target = Jurisdiction "j" 1 (Set.fromList [makeRule 0,makeRule 1,makeRule 2,makeRule 3])
  source = Jurisdiction "statute" 2 (Set.fromList [makeRule 4,makeRule 5])
  base = addJurisdiction source (addJurisdiction target emptyContext)
code result = case result of
  Right True -> "T"; Right False -> "F"; Left (DuplicatePriority _ _) -> "DP"; Left (DuplicateJurisdictionPriority _) -> "DJ"
  Left (UnknownJurisdiction _) -> "UJ"; Left (CyclicDependencies _) -> "CY"; Left (MissingObservations _) -> "MO"; Left (InconsistentDuties _ _) -> "ID"
main = forM_ [1..2000] $ \seed -> do
  let ctx = model seed
  forM_ (zip [0::Int ..] (take 12 (numbers (seed+30000)))) $ \(index,n) ->
    putStrLn (show seed ++ ":" ++ show index ++ ":" ++ code (query ctx (rel n)))
