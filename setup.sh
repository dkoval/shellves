#!/bin/sh
set -eu

CDPATH= cd -P "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
    printf '%s\n' 'Shellves needs Python 3.11 or newer on PATH as python3.' >&2
    exit 1
fi

# The CLI checks the Python version and protects edited files in output/site.
if [ -L output ] || [ -L shellves.toml ]; then
    printf '%s\n' 'Setup cannot use a symlink for output or shellves.toml.' >&2
    exit 1
fi
if [ ! -e shellves.toml ]; then
    python3 -I -B shellves init
elif [ ! -f shellves.toml ]; then
    printf '%s\n' 'Expected shellves.toml to be a regular file.' >&2
    exit 1
fi

python3 -I -B shellves check
python3 -I -B shellves build
printf '%s\n' 'Edit shellves.toml and rerun ./setup.sh to rebuild, or run ./shellves preview.'
