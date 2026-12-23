# Utantill

Utantill is the rehearsal app of Chalmers Sångkör. Singers pick a song and their voice part, hear it with the choir, practise it from first read-through to concert, and review how well they sang in tune. Editors import scores from MusicXML and correct them.

[Open Utantill](https://utantill.chalmerssangkor.se). Guests can play public songs. Members sign in through CSK Hub.

## Getting started

Install Bun 1.4.5 and Docker with Compose, then run

```sh
bun install --frozen-lockfile
bun run dev
```

Open http://127.0.0.1:5173 and use **Dev login** to sign in as a local singer or editor.

## Documentation

| I want to…                                                                      | Read                                                                                                                                                |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Develop and test Utantill                                                       | [Development](docs/development.md)                                                                                                                  |
| Understand the score model, import and scoring, or find why a score plays wrong | [Architecture](docs/architecture.md)                                                                                                                |
| Configure, deploy or maintain Utantill                                          | [Deployment](docs/deployment.md)                                                                                                                    |
| Inspect or correct a score from the terminal                                    | [CLI](apps/cli/README.md)                                                                                                                           |
| Release a version                                                               | [CSK releases](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md) and [release notes for singers](docs/development.md#releases) |
| Find known problems and planned work                                            | [Issues](https://github.com/chalmers-choir/utantill/issues)                                                                                         |

## Technology

Bun, Hono, PostgreSQL with Drizzle, S3-compatible storage, React, Vite and Verovio.

Utantill runs on the platform in [csk-infra](https://github.com/chalmers-choir/csk-infra) and follows the shared conventions in [.github](https://github.com/chalmers-choir/.github). Released versions and their technical changes are listed under [Releases](https://github.com/chalmers-choir/utantill/releases).
