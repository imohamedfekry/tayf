# Tayf server

NestJS 12 runs on the native Node HTTP adapter. The scaffold includes only the
health endpoint, a Socket.IO ping/pong check, empty feature modules, validated
environment configuration, and an ioredis provider.

Run the server from the workspace root with `pnpm dev:server`. The package
loads `apps/server/.env`; copy `.env.example` there for local development.

Run `pnpm --filter server test` for unit tests and
`pnpm --filter server test:e2e` for the NodeAdapter and Socket.IO wiring test.
