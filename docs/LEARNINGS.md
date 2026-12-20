# Learnings

Real bugs and surprises: what broke, why, and how it was fixed.

## Phase 1: Scaffold

- **The newest TypeScript was the wrong TypeScript.** The latest release was 7.1, but `typescript-eslint` declares a peer range of `<6.1.0`. Checking peer dependencies before installing avoided a broken lint setup. Fix: pin `~6.0.3`.
- **`make` was blocked on the Windows dev machine.** An Application Control policy refuses to run `make.exe`. Fix: the real commands live in npm scripts and the Makefile only wraps them.
