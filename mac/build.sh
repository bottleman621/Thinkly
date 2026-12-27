#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export COPYFILE_DISABLE=1

if [[ "$(uname -s)" != Darwin ]]; then
  echo 'Building Thinkly.app requires macOS and Xcode Command Line Tools.' >&2
  exit 1
fi
if [[ ! -f dist/index.html ]]; then
  echo 'Build the web interface first with npm run build.' >&2
  exit 1
fi

# A candidate build never swaps the app in the project root.
output="${THINKLY_BUILD_DIR:-.}"
if [[ "$output" != /* ]]; then output="$PWD/$output"; fi
if [[ -L "$output" || "$output/" == */Thinkly.app/* ]]; then
  echo 'Choose a build directory outside the app bundle, without a symlink.' >&2
  exit 1
fi
mkdir -p "$output"
output="$(cd -P "$output" && pwd)"
destination="$output/Thinkly.app"
if [[ "$output/" == */Thinkly.app/* || "$output/" == "$PWD/dist/"* ]]; then
  echo 'Do not nest a build inside Thinkly.app or its input files in dist.' >&2
  exit 1
fi

node_bin="$(node -p 'process.execPath')"
node_license="$(dirname "$(dirname "$node_bin")")/LICENSE"
target="$(uname -m)-apple-macosx14.4"
cache="${TMPDIR:-/tmp}/thinkly-swift-modules"
# Keep all swaps on the destination volume, including active executable files.
stage="$(mktemp -d "$output/.thinkly-build.XXXXXXXX")"
cleanup_thinkly_build() {
  # An interrupted swap or a failed rollback can leave the only copy here.
  if [[ -e "$stage/previous.app" || -L "$stage/previous.app" ]]; then
    printf 'Preserved the previous build at %s/previous.app\n' "$stage" >&2
  elif [[ -d "$stage" ]]; then
    rm -rf "$stage"
  fi
}
trap cleanup_thinkly_build EXIT
bundle="$stage/Thinkly.app/Contents"
resources="$bundle/Resources"
mkdir -p "$bundle/MacOS" "$resources/bin" "$resources/server" "$resources/Licenses"

swiftc -swift-version 5 -target "$target" -module-cache-path "$cache" -O \
  mac/main.swift mac/Shell.swift mac/Capture.swift mac/Transcriber.swift mac/Rehearsal.swift -framework AppKit -framework WebKit -framework Carbon \
  -o "$bundle/MacOS/Thinkly"
swiftc -swift-version 5 -target "$target" -module-cache-path "$cache" -O server/reader.swift \
  -o "$resources/bin/reader"
cp mac/Info.plist "$bundle/Info.plist"
if [[ -f mac/Thinkly.icns ]]; then
  cp mac/Thinkly.icns "$resources/Thinkly.icns"
  plutil -insert CFBundleIconFile -string Thinkly.icns "$bundle/Info.plist"
fi
cp -L "$node_bin" "$resources/bin/node"
if [[ -f "$node_license" ]]; then
  cp "$node_license" "$resources/Licenses/node.txt"
fi
for dependency in @fontsource-variable/inter lucide-react react react-dom scheduler; do
  if [[ -f "node_modules/$dependency/LICENSE" ]]; then
    cp "node_modules/$dependency/LICENSE" "$resources/Licenses/${dependency##*/}.txt"
  fi
done
cp mac/launcher.mjs "$resources/"
cp server/index.mjs server/answers.mjs server/live.mjs "$resources/server/"
cp -R dist "$resources/dist"

plutil -lint "$bundle/Info.plist"
# An ad-hoc signature changes with every build. A certificate keeps the identity
# macOS uses for permissions.
identity="${THINKLY_SIGN_IDENTITY:--}"
codesign --force --sign "$identity" --timestamp=none "$resources/bin/reader"
codesign --force --sign "$identity" --timestamp=none "$stage/Thinkly.app"
codesign --verify --deep --strict "$stage/Thinkly.app"

# Check these specific binaries by inode, even after a rename. If process
# inspection is unavailable, preserve the old build rather than guessing.
thinkly_bundle_in_use() {
  local app="$1" users
  if ! /usr/sbin/lsof -nP -t -a -p "$$" -d cwd >/dev/null 2>&1; then return 0; fi
  # The exit status is 1 as soon as either file is unused, so go by the output.
  users="$(/usr/sbin/lsof -nP -t "$app/Contents/MacOS/Thinkly" "$app/Contents/Resources/bin/node" \
    2>"$stage/inspection.log" || true)"
  [[ -n "$users" || -s "$stage/inspection.log" ]]
}

# Only replace a verified Thinkly build. Never remove the supplied directory.
previous="$stage/previous.app"
if [[ -e "$destination" || -L "$destination" ]]; then
  if [[ -L "$destination" || ! -f "$destination/Contents/Resources/launcher.mjs" ||
        ! -x "$destination/Contents/MacOS/Thinkly" || ! -x "$destination/Contents/Resources/bin/node" ||
        "$(plutil -extract CFBundleIdentifier raw "$destination/Contents/Info.plist")" != app.thinkly.desktop ]] ||
      ! codesign --verify --deep --strict "$destination"; then
    echo "Refusing to replace an unrecognized or modified bundle at $destination." >&2
    exit 1
  fi
  if [[ -L .archive ]]; then
    echo 'The archive directory cannot be a symlink.' >&2
    exit 1
  fi
  mkdir -p .archive
  mv "$destination" "$previous"
fi
if ! mv "$stage/Thinkly.app" "$destination"; then
  if [[ -d "$previous" ]]; then mv "$previous" "$destination"; fi
  exit 1
fi
if [[ -d "$previous" ]]; then
  if thinkly_bundle_in_use "$previous"; then
    archived="$PWD/.archive/Thinkly-$(date -u +%Y%m%dT%H%M%SZ)-$(uuidgen).app"
    mv "$previous" "$archived"
    printf 'Preserved previous build at %s\n' "$archived"
  else
    rm -rf "$stage/previous.app"
  fi
  rm -f "$stage/inspection.log"
fi
rmdir "$stage"
printf 'Built %s\n' "$destination"
if [[ "$identity" == - ]]; then
  echo 'macOS may ask for permissions again after a rebuild. Open this build, start one practice session and allow Speech Recognition before a call.'
fi
