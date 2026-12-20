# Learnings

Real bugs and surprises: what broke, why, and how it was fixed.

## Phase 1: Scaffold

- **The newest TypeScript was the wrong TypeScript.** The latest release was 7.1, but `typescript-eslint` declares a peer range of `<6.1.0`. Checking peer dependencies before installing avoided a broken lint setup. Fix: pin `~6.0.3`.
- **`make` was blocked on the Windows dev machine.** An Application Control policy refuses to run `make.exe`. Fix: the real commands live in npm scripts and the Makefile only wraps them.

## Phase 2: Database

- **Vitest stopped starting after an unrelated `npm install`.** The error was "Cannot find native binding" from Rolldown. npm 11.6 had dropped all 28 optional platform packages from `package-lock.json` while adding new dependencies (npm/cli issue 4828). Reinstalling from that lockfile could not help, and restoring the old lockfile did not either, because the next `npm install` stripped it again. Comparing three isolated copies showed that resolving without an existing lockfile keeps every entry, with identical versions. The first fix was incomplete: deleting the lockfile is not enough while `node_modules` exists, and a broken lockfile was committed once more because the check only printed a count. Final fix: `npm run lock` resolves in an empty folder and fails if the Linux or Windows packages are missing.
