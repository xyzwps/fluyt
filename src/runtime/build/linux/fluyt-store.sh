#!/bin/sh
# Fluyt Store launcher and seed sync for Linux. The system package carries the built Store
# directory under /usr/share/fluyt plus a seed stamp; whenever the stamp changes (a new .deb
# install/upgrade), copy the bundled Store into this user's ~/.fluyt tree, replacing the
# installed Store (and any self-updated version) while keeping data/fluyt-store. With an
# unchanged stamp the installed Store is kept, so Store's own updates survive normal launches.
set -eu

home="${FLUYT_HOME:-$HOME/.fluyt}"
store_dir="${home}/apps/fluyt-store"
seed_dir="${FLUYT_STORE_SEED:-/usr/share/fluyt/fluyt-store}"
seed_stamp_file="${FLUYT_STORE_SEED_STAMP:-${seed_dir%/}.seed}"
store_stamp_file="${home}/apps/.fluyt-store-seed"
runtime_bin="${FLUYT_RUNTIME:-/usr/bin/fluyt-runtime}"

staged=""
cleanup() {
  if [ -n "${staged}" ] && [ -e "${staged}" ]; then
    rm -rf -- "${staged}"
  fi
}
trap cleanup EXIT

if [ -f "${seed_dir}/package.json" ]; then
  seed_stamp="$(cat "${seed_stamp_file}" 2>/dev/null || true)"
  store_stamp="$(cat "${store_stamp_file}" 2>/dev/null || true)"
  if [ ! -f "${store_dir}/package.json" ] || [ "${store_stamp}" != "${seed_stamp}" ]; then
    mkdir -p "${home}/apps"
    staged="${home}/apps/.fluyt-store.tmp-$$"
    rm -rf -- "${staged}"
    cp -a -- "${seed_dir}" "${staged}"
    if [ -e "${store_dir}" ]; then
      rm -rf -- "${store_dir}"
    fi
    mv -- "${staged}" "${store_dir}"
    printf '%s\n' "${seed_stamp}" > "${store_stamp_file}"
    staged=""
    trap - EXIT
  fi
fi

exec "${runtime_bin}" "${store_dir}" "$@"
