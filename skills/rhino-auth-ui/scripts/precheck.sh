#!/usr/bin/env bash
# Pre-check for the rhino-auth-ui skill. The skill is a link to a checkout of
# the rhino-auth-ui repo, so its instructions come from whatever branch that
# checkout is on, while apps install the package from GitHub Packages. This
# checks that the two match: the checkout is on main, up to date and clean,
# and its package version is published.
#
# Prints OK, WARN and STOP lines. Exits 1 when any STOP line was printed.
# Works with macOS bash 3.2.

set -u

PACKAGE=@rhino-automotive-glass/auth-ui
GITHUB_REPO=Rhino-Automotive-Glass/rhino-auth-ui
PUBLISH_WORKFLOW="Publish to GitHub Packages"

stops=0
ok() { echo "OK: $*"; }
warn() { echo "WARN: $*"; }
stop() { echo "STOP: $*"; stops=$((stops + 1)); }

# Resolve the checkout through the ~/.claude/skills symlink.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null)" || {
  echo "STOP: $here is not inside a git checkout of $GITHUB_REPO."
  exit 1
}
echo "Skill source: $repo"

# 1. Branch: the skill text is whatever this branch says.
branch="$(git -C "$repo" branch --show-current)"
if [ "$branch" = "main" ]; then
  ok "checkout is on main"
else
  stop "checkout is on '${branch:-a detached HEAD}', not main, so the skill shows that branch's instructions. Fix: git -C $repo checkout main && git -C $repo pull --ff-only"
fi

# 2. Up to date with GitHub.
if git -C "$repo" fetch --quiet origin main 2>/dev/null; then
  behind="$(git -C "$repo" rev-list --count HEAD..origin/main)"
  ahead="$(git -C "$repo" rev-list --count origin/main..HEAD)"
  if [ "$behind" = "0" ]; then
    ok "up to date with origin/main"
  else
    stop "$behind commit(s) behind origin/main, so skill changes merged on GitHub are missing. Fix: git -C $repo pull --ff-only, then re-read SKILL.md"
  fi
  if [ "$branch" = "main" ] && [ "$ahead" != "0" ]; then
    stop "local main has $ahead commit(s) that are not on origin/main. Push them through a pull request, or reset main to origin/main."
  fi
else
  warn "could not fetch origin; cannot tell whether the checkout is behind GitHub."
fi

# 3. Uncommitted edits to the skill are live in every session on this machine.
dirty="$(git -C "$repo" status --porcelain -- skills/)"
if [ -z "$dirty" ]; then
  ok "no uncommitted changes in skills/"
else
  warn "uncommitted changes in skills/ are live in the skill:"
  echo "$dirty" | sed 's/^/        /'
fi

# 4. The release the checkout is at must be installable. Uses the committed
# package.json: uncommitted edits are not a release.
version="$(git -C "$repo" show HEAD:package.json 2>/dev/null \
  | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0, 'utf8')).version || '')" 2>/dev/null)"
if [ -z "$version" ]; then
  stop "could not read the version from package.json at HEAD in $repo."
else
  token="${NPM_TOKEN:-$(gh auth token 2>/dev/null)}"
  published="$(cd "$repo" && NPM_TOKEN="$token" npm view "$PACKAGE@$version" version 2>/dev/null)"
  if [ "$published" = "$version" ]; then
    ok "$PACKAGE@$version is published"
  else
    # Without read:packages, npm view fails. The publish workflow run for this
    # commit tells the same thing: it succeeds after publishing the version, or
    # after finding it already published.
    sha="$(git -C "$repo" rev-parse HEAD)"
    run="$(gh run list -R "$GITHUB_REPO" --workflow "$PUBLISH_WORKFLOW" --commit "$sha" \
      --json conclusion -q '.[0].conclusion' 2>/dev/null)"
    if [ "$run" = "success" ]; then
      ok "$PACKAGE@$version is published (publish workflow succeeded for ${sha:0:7}; npm view was unavailable, likely a token without read:packages)"
    else
      stop "$PACKAGE@$version is not confirmed as published (npm view: none; publish run for ${sha:0:7}: ${run:-none or unfinished}). The skill would describe a version apps cannot install. Wait for the publish run, or fix it."
    fi
  fi
fi

if [ "$stops" -gt 0 ]; then
  echo "Result: STOP ($stops problem(s)). Do not start the skill's workflow."
  exit 1
fi
echo "Result: OK. The skill matches $PACKAGE@${version}."
