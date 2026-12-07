#!/usr/bin/env bash
set -euo pipefail

if [[ ${RUNNER_OS:-} != Linux || ${RUNNER_ARCH:-} != X64 ]]; then
  printf '%s\n' 'The pinned FFmpeg build requires an x64 Linux runner.' >&2
  exit 1
fi

# The upstream project retains month-end builds for two years.
# Update the tag, archive name and GitHub release asset digest together.
release=autobuild-2026-11-30-12-45
build=ffmpeg-n8.1.3-1018-g945159fc5b-linux64-lgpl-8.1
sha256=254dbd9798cfd2248168239121a3385f06c6d41919051ebe11a5317c2ac2af5e
install_dir="$(mktemp -d "${RUNNER_TEMP:?}/dotify-ffmpeg.XXXXXX")"
archive="$install_dir/$build.tar.xz"

curl --fail --silent --show-error --location \
  --connect-timeout 10 --max-time 60 --retry 2 --retry-max-time 120 \
  --output "$archive" \
  "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/$release/$build.tar.xz"
printf '%s  %s\n' "$sha256" "$archive" | sha256sum --check
tar --extract --xz --file "$archive" --directory "$install_dir" --strip-components=1 \
  "$build/bin/ffmpeg" "$build/bin/ffprobe"

"$install_dir/bin/ffmpeg" -version
"$install_dir/bin/ffprobe" -version
printf '%s\n' "$install_dir/bin" >> "${GITHUB_PATH:?}"
