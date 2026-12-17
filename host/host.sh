#!/bin/sh
# The installed package has its own Deno in bin; a source checkout uses the one on PATH.
DIR=$(cd "$(dirname "$0")" && pwd)
DENO="$DIR/../bin/deno"
[ -x "$DENO" ] || DENO=deno
export DENO_NO_UPDATE_CHECK=1
exec "$DENO" run --quiet --no-prompt --no-config -A "$DIR/host.js" "$@"
