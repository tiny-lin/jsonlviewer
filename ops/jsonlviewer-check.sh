#!/bin/bash
set -euo pipefail
host=platform.tinylin.com
check_file() {
  local file="$1" uri="$2"
  test -s "$file"
  curl -q --noproxy '*' -fsS --max-time 8 --resolve "$host:443:127.0.0.1" \
    "https://$host/$uri" | cmp -s - "$file"
}
check_file index.html ''
check_file logo.svg logo.svg
check_file folder.svg folder.svg
for asset in assets/*.js assets/*.css assets/*.woff2; do
  [[ "$asset" =~ ^assets/[a-zA-Z0-9_-]+\.(js|css|woff2)$ ]]
  check_file "$asset" "$asset"
done
