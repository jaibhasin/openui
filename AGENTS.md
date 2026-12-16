# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor, etc.) working in this repository.

## Commits

### Commit regularly

- Commit after each small, working step — one logical change per commit (a new component, a fix, a test). Do not batch a whole day of work into one commit.
- Each commit should leave the code building; run the relevant package's build or tests before committing.
- Never commit secrets (`.env`, API keys, tokens).

### No AI co-author or attribution

Do **not** add a `Co-Authored-By:` trailer, a "Generated with …" line, or any other AI attribution to commit messages or PR descriptions. 

```text
feat(threejs-lang): add Box and Cyl scene primitives

Adds bevelled box and cylinder meshes with named materials.
```

### Message format

Use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, with `type` one of `feat`, `fix`, `docs`, `refactor`, `test`, `chore`. Keep the summary under ~72 characters.
