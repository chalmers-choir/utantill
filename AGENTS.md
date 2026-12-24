# Agent instructions

## Shared instructions

Before you start, read the instructions that all CSK repositories share. They aren't in this repository, so
fetch them:

```sh
curl -fsSL https://raw.githubusercontent.com/chalmers-choir/.github/main/AGENTS.md
```

If the network is blocked, ask for permission to run it. If you still can't read them, say so and continue
with this file.

## This repository

- Read [architecture](docs/architecture.md) before touching scores, import, playback or scoring. It also
  explains the terms. Interpret repeats, verses and ties only in `unroll`.
- [Development](docs/development.md) has the commands and says where tests belong. Run `bun run format`,
  `bun run lint`, `bun run typecheck` and `bun run test:unit` before finishing.
- [Deployment](docs/deployment.md) covers configuration, permissions and stored data.
- A release changes `VERSION` and adds [release notes](docs/development.md#releases).
