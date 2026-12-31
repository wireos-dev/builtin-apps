# Sourced by this repository's scripts, with its root as the current
# directory, for the apps written in TypeScript.
#
# An app uses no packages but ViewWire's library, which it reaches
# through a link, node_modules/viewwire, to the ts directory of the
# ViewWire in VIEWWIRE_DIR, and, if it talks to the system, WireOS's
# package, through node_modules/wireos, to the ts directory of the
# wireos repository in WIREOS_DIR. The wireos repository sets both to
# build and check the whole system.

# The apps in TypeScript: each a directory with a package.json.
typescript_apps="calculator calendar reminders notes clock weather"

# What the apps share, which is checked as they are but is no program:
# they import its modules by their path.
typescript_libraries="shared"

typescript_packages="$typescript_apps $typescript_libraries"

# The apps that use WireOS's package, for the system channel.
wireos_apps="notes calendar reminders clock weather"

# Makes ViewWire's library ready and links every package to it. With
# --testing, what the tests need of it is built too.
link_viewwire() {
    if [ -z "${VIEWWIRE_DIR:-}" ]; then
        echo "set VIEWWIRE_DIR to a checkout of ViewWire, or use the scripts of wireos" >&2
        exit 1
    fi
    if ! command -v bun >/dev/null; then
        echo "bun is not installed; the scripts of wireos bring it" >&2
        exit 1
    fi
    viewwire_ts=$(cd "$VIEWWIRE_DIR/ts" && pwd)
    "$viewwire_ts/scripts/prepare.sh" "$@"
    for package in $typescript_packages; do
        mkdir -p "$package/node_modules"
        ln -sfn "$viewwire_ts" "$package/node_modules/viewwire"
    done
    link_wireos
}

# Links the apps that need it to WireOS's package, which reaches
# ViewWire through its own link, made by the scripts of wireos.
link_wireos() {
    [ -n "$wireos_apps" ] || return 0
    if [ -z "${WIREOS_DIR:-}" ]; then
        echo "set WIREOS_DIR to a checkout of wireos, which $wireos_apps need, or use the scripts of wireos" >&2
        exit 1
    fi
    wireos_ts=$(cd "$WIREOS_DIR/ts" && pwd)
    if [ ! -e "$wireos_ts/node_modules/viewwire" ]; then
        echo "$wireos_ts is not linked to ViewWire: run the scripts of wireos first" >&2
        exit 1
    fi
    for app in $wireos_apps; do
        ln -sfn "$wireos_ts" "$app/node_modules/wireos"
    done
}
