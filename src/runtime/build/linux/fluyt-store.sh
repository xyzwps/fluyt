#!/bin/sh
# First-launch seed for Fluyt Store on Linux. The system package carries the built Store
# directory under /usr/share/fluyt; copy it into this user's ~/.fluyt tree when no Store
# is installed yet. An existing Store is kept (it updates itself from the tap).
set -eu

home="${FLUYT_HOME:-$HOME/.fluyt}"
store_dir="${home}/apps/fluyt-store"
seed_dir="${FLUYT_STORE_SEED:-/usr/share/fluyt/fluyt-store}"
runtime_bin="${FLUYT_RUNTIME:-/usr/bin/fluyt-runtime}"

staged=""
cleanup() {
  if [ -n "${staged}" ] && [ -e "${staged}" ]; then
    rm -rf -- "${staged}"
  fi
}
trap cleanup EXIT

if [ ! -f "${store_dir}/package.json" ]; then
  mkdir -p "${home}/apps"
  staged="${home}/apps/.fluyt-store.tmp-$$"
  rm -rf -- "${staged}"
  cp -a -- "${seed_dir}" "${staged}"
  if [ -e "${store_dir}" ]; then
    rm -rf -- "${store_dir}"
  fi
  mv -- "${staged}" "${store_dir}"
  staged=""
  trap - EXIT
fi

exec "${runtime_bin}" "${store_dir}" "$@"
