#!/bin/sh
set -eu

structured=${1:-50000}
random=${2:-$structured}
for count in "$structured" "$random"; do
  case "$count" in
    ''|*[!0-9]*|0[0-9]*) printf '%s\n' 'Supply nonnegative decimal scenario counts.' >&2; exit 1 ;;
  esac
done
count=$((structured + random))
if [ "$count" -le 0 ]; then
  printf '%s\n' 'Supply at least one scenario.' >&2
  exit 1
fi
seed=${3:-$(od -An -N4 -tu4 /dev/urandom | tr -d '[:space:]')}

engine_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
calculus_candidate=${HMC_ROOT:-"$engine_dir/../../Hohfeld-McCarthy-Calculus"}
if [ ! -f "$calculus_candidate/proof/conformance/HaskellMain.hs" ]; then
  printf '%s\n' 'Set HMC_ROOT to the Hohfeld-McCarthy Calculus checkout.' >&2
  exit 1
fi
calculus_dir=$(CDPATH= cd -- "$calculus_candidate" && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/hmc-ts-conformance.XXXXXX")
trap 'rm -rf "$scratch"' EXIT HUP INT TERM

printf 'Conformance cases: %s structured, %s randomized. Random seed: %s\n' "$structured" "$random" "$seed"
npm --prefix "$engine_dir" run build
ghc -O1 -Wall -Werror -i"$calculus_dir/frontend/src" -i"$calculus_dir/proof/conformance" -outputdir "$scratch" \
  -o "$scratch/haskell-conformance" "$calculus_dir/proof/conformance/HaskellMain.hs"
"$scratch/haskell-conformance" "$structured" "$random" "$seed" > "$scratch/cases.jsonl"
node "$engine_dir/test/reference/typescript-main.mjs" "$count" < "$scratch/cases.jsonl"
