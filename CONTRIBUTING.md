# Contributing to Vybe

Thanks for helping improve Vybe.

## Before opening a pull request

- Keep changes focused and consistent with the existing command, event, and utility patterns.
- Add or update a regression test when behavior changes.
- Run the checks locally:

```sh
npm ci
npm test
```

- For a bug report, include the affected command, the steps to reproduce it, and the relevant log output. Remove tokens, database credentials, and Lavalink passwords before posting.

## Code style

- CommonJS in the bot source.
- Two-space indentation in JavaScript files.
- User-facing text should say **Vybe**.
- Do not add dashboard or web UI code; Vybe is a Discord bot with a small Render health server.

## License

By contributing, you agree that your contribution is distributed under the repository's [LICENSE](./LICENSE).
