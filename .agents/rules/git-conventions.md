---
description: Minimum templates for branch names, commit messages, and pull requests
---

# Git Conventions

Use the same Conventional Commits types across branches, commits, and PR titles:
`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `perf`, `build`, `revert`.

## Branch Names

- Never push directly to `main`.
- Format: `<type>/<short-kebab-description>` (optionally `<type>/<issue-number>-<short-kebab-description>`).
- Use lowercase ASCII letters, digits, and hyphens only.
- Examples: `feat/db-and-users`, `fix/health-status`, `docs/7-git-conventions-rule`.

## Commit Messages

- Format: `<type>(<optional-scope>): <short imperative summary>`
- Keep the subject concise (72 characters or fewer), lowercase after `:`, with no trailing period.
- Keep commits small, logical, and focused.
- Optional body: explain *why* when not obvious from the diff.
- Optional footer: reference issues (e.g., `Refs #7`) or breaking changes (`BREAKING CHANGE: ...`).
- Examples:
  - `feat(http): add Hono server with /health endpoint`
  - `fix(ci): upgrade actions/checkout to v7`
  - `docs(agents): add git conventions rule`

## Pull Requests

- **Title**: Follow the commit message format: `<type>(<optional-scope>): <short summary>`.
- **Minimum body template**:

```markdown
Closes #<issue-number>

## Summary
- <What changed and why>

## Verification
- <Commands run and outcomes>
```

- Omit `Closes #<issue-number>` if there is no linked issue; use `Refs #<issue-number>` for partial work.
- Add a brief `## Not Verified` section if any check could not be run in the current environment.
