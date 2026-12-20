# Decisions

One line per choice: what was chosen and why.

## Phase 1: Scaffold

- **TypeScript 6.0, not 7**: `typescript-eslint` 8 only supports TypeScript below 6.1.
- **Node 26 in `.nvmrc`, `engines >= 24`**: 26 is the current LTS; 24 is still supported, so either works locally.
- **ES modules everywhere (`NodeNext`)**: the standard for new Node projects.
- **Makefile targets only wrap npm scripts**: every command also works on machines without `make`.
- **One root Vitest config**: one command runs every TypeScript test, with no per-package setup.
- **Secrets are empty in `.env.example`, plain settings show their default**: the file documents the defaults without ever holding a secret.
- **Local Postgres falls back to a well-known password, bound to `127.0.0.1`**: zero-config local setup; production will have no fallback.
- **Redis uses `noeviction`**: BullMQ requires it, because an evicted key is a lost job.
- **The forecast service is a uv application (`package = false`)**: it is run from source and never published.
- **uv `link-mode = "copy"`**: hardlinks are unreliable in synced folders such as OneDrive.
- **`.gitattributes` forces LF**: files edited on Windows must also work inside Linux containers.
