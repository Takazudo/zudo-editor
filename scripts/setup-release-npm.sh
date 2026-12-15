#!/usr/bin/env bash
set -euo pipefail
dir=$(mktemp -d "$RUNNER_TEMP/npm.XXXXXXXX")
curl --fail --silent --show-error --retry 3 https://registry.npmjs.org/npm/-/npm-11.21.3.tgz -o "$dir/npm.tgz"
test "$(openssl dgst -sha512 -binary "$dir/npm.tgz" | openssl base64 -A)" = '5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg=='
tar -xzf "$dir/npm.tgz" -C "$dir"
mkdir "$dir/bin"
ln -s "$dir/package/bin/npm-cli.js" "$dir/bin/npm"
ln -s "$dir/package/bin/npx-cli.js" "$dir/bin/npx"
test "$("$dir/bin/npm" --version)" = 11.21.3
echo "$dir/bin" >> "$GITHUB_PATH"
