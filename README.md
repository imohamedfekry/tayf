# Tayf

Tayf is a monorepo foundation for an anonymous 1-to-1 chat. This repository
contains scaffolding and wiring checks only; product features are intentionally
not implemented.

## Requirements

- Node.js 22.12 or newer
- pnpm 10
- Docker Desktop (for local Redis)

## Local development (PowerShell)

From `E:\NodeJs\Tayf`:

```powershell
pnpm install
Copy-Item apps\server\.env.example apps\server\.env
Copy-Item apps\web\.env.example apps\web\.env.local
docker compose up -d redis
```

Start each command in its own terminal. Start the shared package first and wait
for its initial TypeScript build:

```powershell
pnpm dev:shared
pnpm dev:server
pnpm dev:web
```

The web page is available at `http://localhost:3000`; the server health check
is `http://localhost:3001/health`. Click the placeholder button to verify the
Socket.IO ping/pong connection. The app uses a per-request nonce CSP and
same-origin scripts; Redis is available at `localhost:6379`.

## Build and tests

```powershell
pnpm build
pnpm --filter server test
pnpm --filter server test:e2e
pnpm --filter server lint
pnpm --filter web lint
```

`pnpm build` builds `@tayf/shared` first so its exported `dist` types and ESM
entry point are available to both applications.
