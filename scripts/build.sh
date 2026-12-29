#!/bin/sh
# Builds every app of this repository and puts its program in DIR/bin,
# and the declaration of its settings, if it has one, its settings.json,
# in DIR/settings/APP.json, where the launcher service reads it.
#
#   scripts/build.sh DIR
#
# The apps are built with the ViewWire in VIEWWIRE_DIR; see
# scripts/typescript.sh.
set -eu

if [ $# != 1 ]; then
    echo "usage: $0 DIR" >&2
    exit 2
fi
mkdir -p "$1/bin" "$1/settings"
bin=$(cd "$1/bin" && pwd)
settings=$(cd "$1/settings" && pwd)

cd "$(dirname "$0")/.."
. scripts/typescript.sh

# Each app becomes one executable that holds Bun and the app's code, so
# that nothing but the program needs to be in its sandbox.
link_viewwire
for app in $typescript_apps; do
    (cd "$app" && bun build --compile --minify src/main.ts --outfile "$bin/$app") > /dev/null
    if [ -f "$app/settings.json" ]; then
        cp "$app/settings.json" "$settings/$app.json"
    fi
done
echo "Built $typescript_apps into $bin"
