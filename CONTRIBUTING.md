# Contributing to LSF-WebManage

## Before you start

- Open an issue for anything larger than a bug fix or typo, so the approach is agreed before code is written.
- Security problems go to [SECURITY.md](SECURITY.md), not to the public issue tracker.

## Development setup

Follow the [development manual](docs/DEVELOPMENT.md) for both dependency installs and the [quickstart](README.md#quickstart) for local credentials.

The backend expects the IBM Spectrum LSF CLI on the `PATH`. Without a cluster to point at, most integration paths can only be exercised through the mocked tests.

## Checks to run before opening a pull request

```bash
npm run lint
npm run test:coverage
npm run build
```

`npm run test:ci` runs lint and coverage together; CI runs lint, tests and build on Node 22 and 24.

## Code style

- Use ES modules in the app and CommonJS in the terminal package.
- ESLint config lives in `eslint.config.js`; run `npm run lint` and fix warnings rather than disabling rules.
- Keep changes scoped. Refactors unrelated to the issue belong in their own pull request.

## Pull requests

1. Fork, branch from the default branch, and keep commits focused.
2. Describe what changed and why; note anything that needs manual cluster verification.
3. Make sure the checks above pass.
4. Keep documentation in `docs/` in sync when behavior or configuration changes.

## Configuration changes

Any new environment variable must be added to `.env.example` with a placeholder value and a short comment, and documented where the related feature is described. Never commit real tokens, passwords, hostnames or other environment-specific values.

## License

By contributing you agree that your contributions are licensed under the Apache License 2.0 (see [LICENSE](LICENSE)).
