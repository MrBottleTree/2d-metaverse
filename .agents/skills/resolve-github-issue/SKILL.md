---
name: resolve-github-issue
description: >-
  Resolves a GitHub issue end-to-end by creating focused unit commits on a
  feature branch, opening a pull request, and watching CI test cases until they
  all pass. Use when the user asks to "resolve a GitHub issue" (or fix,
  implement, or close a specific GitHub issue number/URL).
---

# Resolve a GitHub Issue

Follow this end-to-end workflow whenever asked to resolve a GitHub issue.

> **Completion gate:** A task is **not** done when code is written, committed,
> or when a PR is opened. Mark the task as **done** only after CI test checks
> for the latest commit on the PR have been watched to completion and **all
> pass**.

Follow all repository conventions in
[git-conventions.md](../../rules/git-conventions.md),
[minimalism.md](../../rules/minimalism.md), and [AGENTS.md](../../../AGENTS.md).

## Workflow

### 1. Inspect the Issue and Branch

1. Read the issue details (never guess requirements from the title alone):
   ```bash
   gh issue view <issue-number> --json number,title,body,labels,state,comments
   ```
   If the user didn't specify which issue, list open issues with
   `gh issue list --state open --limit 20 --json number,title,labels` and ask
   which one to resolve before making changes.
2. Check repository state and branch off the latest `main`:
   ```bash
   git fetch origin main
   git checkout -b <type>/<issue-number>-<short-kebab-description> origin/main
   ```
   Never commit or push directly to `main`.

### 2. Implement and Create Unit Commits

1. Break the solution into small, cohesive, independently understandable units
   (for example: shared schema/types, core implementation, tests, documentation).
2. Implement each unit minimally, keeping `LF` line endings.
3. Run relevant local checks before committing (e.g., `pnpm build`,
   `pnpm typecheck`, `pnpm test`, or scoped `pnpm --filter <pkg> ...` commands).
4. Stage and commit **one logical unit at a time**—avoid bundling unrelated
   changes into a single commit:
   ```bash
   git add <paths-for-this-unit>
   git commit -m "<type>(<scope>): <short imperative summary>"
   ```
   Verify commits follow [git-conventions.md](../../rules/git-conventions.md)
   (Conventional Commits type, concise subject <= 72 chars, lowercase after `:`,
   no trailing period).

### 3. Push and Open a Pull Request

1. Push the feature branch:
   ```bash
   git push -u origin HEAD
   ```
2. Open the PR following the template in
   [git-conventions.md](../../rules/git-conventions.md), including
   `Closes #<issue-number>` in the body (or `Refs #<issue-number>` for partial
   work):
   ```bash
   gh pr create --base main --head <branch> --title "<type>(<scope>): <short summary>" --body "<body using template>"
   ```
   (If GraphQL writes return `HTTP 403`, fall back to
   `gh api -X POST repos/{owner}/{repo}/pulls`.)

### 4. Watch CI Test Cases Until Passing

Do **not** stop right after opening the PR. Verify and watch the CI workflow
defined in [test.yml](../../../.github/workflows/test.yml) (and any other PR
checks) for the **latest commit SHA** on the branch.

1. Confirm the checks/workflow run for the current `HEAD` SHA has registered
   (checks can take a few seconds after `gh pr create` or `git push`—do **not**
   treat an empty check list as passing):
   ```bash
   HEAD_SHA=$(git rev-parse HEAD)
   gh run list --branch <branch> --commit "$HEAD_SHA" --limit 10 \
     --json databaseId,workflowName,status,conclusion,headSha
   gh pr checks <pr-number> --json name,state,bucket,workflow
   ```
2. Watch the checks until they finish:
   ```bash
   gh pr checks <pr-number> --watch --fail-fast
   ```
   Or watch a specific Actions run:
   ```bash
   gh run watch <run-id> --exit-status
   ```
3. **If any check fails:**
   - Inspect only the failing logs:
     ```bash
     gh run view <run-id> --log-failed | tail -200
     ```
   - Fix the root cause cleanly in a new focused unit commit, run local
     verification, push, and **repeat step 4** for the new `HEAD` SHA.
4. **If checks are missing, cancelled, or blocked:**
   - Do **not** declare the task done. Report the exact status and blocker
     (e.g., pending approval, external outage, missing runner/secrets) so the
     user knows the PR is not yet green.

### 5. Declare Done Only After All Checks Pass

Only once every CI check for the latest commit on the PR reports passing:

1. Run a final sanity check on the PR status:
   ```bash
   gh pr checks <pr-number> --json name,state,bucket,workflow
   ```
2. Summarize the result for the user with:
   - PR URL and linked issue (`#<issue-number>`)
   - List of unit commits created
   - Local verification commands run and final passing CI check summary
