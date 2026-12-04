# SHADOW SIX: rules for every push

- CI on GitHub (`.github/workflows/ci.yml` and `pages.yml`) must always be green.
- Run `tools/ci/check.sh` before every push: it runs the same steps locally (npm ci, npm run build, the Pages site checks, all four unit-test shards) on the committed HEAD, on the workflows' Node version, in about 5 minutes.
- Never push with a failing check. Fix the cause first (a failing test is a real problem until proven otherwise; do not loosen a test to make it pass).
