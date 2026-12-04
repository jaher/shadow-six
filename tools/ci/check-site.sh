#!/usr/bin/env bash
# tools/ci/check-site.sh [dist]: the Pages workflow's "Check the site" step (.github/workflows/pages.yml), shared with
# tools/ci/check.sh so the local check and GitHub run the very same checks on the built site.
set -euo pipefail
D="${1:-dist}"
test -f "$D/index.html" || { echo "check-site: $D/index.html missing" >&2; exit 1; }
test -f "$D/.nojekyll" || { echo "check-site: $D/.nojekyll missing" >&2; exit 1; }
grep -qi 'not affiliated' "$D/index.html" || { echo "check-site: fan-tribute disclaimer missing from $D/index.html" >&2; exit 1; }
cat "$D/version.json"
du -sh "$D"
