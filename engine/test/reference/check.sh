#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
if command -v runghc >/dev/null 2>&1; then runghc_cmd=runghc
elif [ -x "$HOME/.ghcup/bin/runghc" ]; then runghc_cmd="$HOME/.ghcup/bin/runghc"
else echo 'runghc is required for the Haskell comparison' >&2; exit 1; fi
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT HUP INT TERM
npm run build >/dev/null
"$runghc_cmd" -itest/reference test/reference/HaskellMain.hs > "$work_dir/haskell"
node test/reference/typescript-main.mjs > "$work_dir/typescript"
diff -u "$work_dir/haskell" "$work_dir/typescript"
echo 'Matched 20,000 Haskell query results and error categories.'
"$runghc_cmd" -itest/reference test/reference/DenseMain.hs > "$work_dir/haskell-dense"
node test/reference/dense-main.mjs > "$work_dir/typescript-dense"
diff -u "$work_dir/haskell-dense" "$work_dir/typescript-dense"
echo 'Matched 24,000 additional queries and error categories in densely conflicting contexts.'
