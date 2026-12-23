# Working in Utantill

The human documentation is canonical. Read it instead of guessing, update it when behavior changes, and don't copy it here.

- [Architecture](docs/architecture.md) before touching scores, import, playback or scoring. Interpret repeats, verses and ties only in `unroll`.
- [Development](docs/development.md) for commands and where tests belong. Run `bun run format`, `bun run lint`, `bun run typecheck` and `bun run test:unit` before finishing.
- [Deployment](docs/deployment.md) for configuration, permissions and stored data.
- [Releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md): ordinary PRs need no release edits. A release changes `VERSION` and adds [release notes](docs/development.md#releases).

Track outstanding work in GitHub issues. Don't add review reports, backlogs or changelogs to the repository.
