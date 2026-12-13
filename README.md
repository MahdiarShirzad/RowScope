# RowScope

RowScope is a local-first PostgreSQL database client inspired by MongoDB Compass. It is built for
developers who want to browse databases, inspect tables, filter records, and edit data visually
without writing SQL for every operation.

> **Current status: foundation milestone.** The monorepo, local development workflow, design
> tokens, shared packages, and a health-checked API are in place. Connection management and the data
> browser are the next milestone.

## Overview

The application runs entirely on the developer's machine:

- `apps/web` is a Next.js App Router frontend served on `http://127.0.0.1:3000`.
- `apps/api` is a NestJS REST API served on `http://127.0.0.1:4000`.
- The browser never connects to PostgreSQL. All database access is owned by the API.

The initial product scope covers saved PostgreSQL connections, schema and table browsing, a data
grid with filtering/sorting/pagination, record editing, and a basic SQL editor. Query analysis,
monitoring, role management, and schema visualization are intentionally deferred.

## Technology stack

| Area            | Choice                                                        |
| --------------- | ------------------------------------------------------------- |
| Frontend        | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| UI              | shadcn/ui-style primitives, Lucide icons, shared UI package   |
| Client data     | TanStack Query (TanStack Table is planned for the data grid)  |
| SQL editing     | CodeMirror 6 (planned for the SQL tab)                        |
| Schema diagrams | React Flow (planned)                                          |
| Backend         | NestJS 12, TypeScript, REST                                   |
| PostgreSQL      | `pg` / node-postgres (next milestone)                         |
| Metadata        | SQLite (next milestone)                                       |
| Validation      | Zod for shared contracts and environment variables            |
| Testing         | Vitest                                                        |
| Monorepo        | pnpm workspaces + Turborepo                                   |

## Repository structure

```text
.
├── apps
│   ├── api                      # NestJS REST API (ESM)
│   │   ├── src
│   │   │   ├── config           # Environment validation and app constants
│   │   │   ├── modules/health   # Health endpoint, unit + e2e tests
│   │   │   ├── app.controller.ts
│   │   │   ├── app.module.ts
│   │   │   └── main.ts
│   │   ├── .env.example
│   │   └── nest-cli.json
│   └── web                      # Next.js App Router frontend
│       ├── src
│       │   ├── app              # Routes, layout, design tokens
│       │   ├── components       # App shell, query provider, API status
│       │   └── lib              # Typed API client
│       ├── components.json      # shadcn/ui configuration
│       └── .env.example
├── packages
│   ├── shared-types             # Framework-agnostic API contracts
│   ├── validators               # Zod schemas for runtime validation
│   └── ui                       # Shared UI primitives and class utilities
├── eslint.config.mjs            # Shared lint rules for workspace packages
├── tsconfig.base.json           # Shared TypeScript baseline
├── turbo.json                   # Task pipeline and caching
├── pnpm-workspace.yaml
└── package.json
```

## Prerequisites

- Node.js **22.11 or newer** (Node 24 is also supported)
- pnpm **10 or newer** (`corepack enable` is recommended)
- A local PostgreSQL server is **not required** for the current foundation milestone

## Installation

```bash
corepack enable
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Both configuration files contain safe localhost defaults and no credentials. They are optional if
the defaults are acceptable.

## Running the applications

```bash
# Run frontend and backend together
pnpm dev

# Or run one application (shared packages build automatically)
pnpm dev:web
pnpm dev:api
```

| Service      | URL                                |
| ------------ | ---------------------------------- |
| Web app      | `http://127.0.0.1:3000`            |
| API          | `http://127.0.0.1:4000/api`        |
| Health check | `http://127.0.0.1:4000/api/health` |

```bash
curl http://127.0.0.1:4000/api/health
```

## Development commands

| Command             | Description                                         |
| ------------------- | --------------------------------------------------- |
| `pnpm dev`          | Run every package in development mode               |
| `pnpm dev:web`      | Run only the web app and its workspace dependencies |
| `pnpm dev:api`      | Run only the API and its workspace dependencies     |
| `pnpm build`        | Build packages and applications in dependency order |
| `pnpm lint`         | Lint all applications and packages                  |
| `pnpm typecheck`    | Type-check all applications and packages            |
| `pnpm test`         | Run Vitest suites                                   |
| `pnpm check`        | Run lint, type-check, tests, and builds in one pass |
| `pnpm format`       | Format the repository with Prettier                 |
| `pnpm format:check` | Verify formatting without changing files            |
| `pnpm clean`        | Remove generated application and package output     |

Targeted package commands are also available, for example:

```bash
pnpm --filter @rowscope/api test
pnpm --filter @rowscope/api test:watch
pnpm --filter @rowscope/web build
```

## Environment configuration

Environment variables are validated at API startup with Zod. Invalid values fail fast with a clear
error instead of surfacing later at runtime.

### API (`apps/api/.env`)

| Variable       | Default                                       | Purpose                                 |
| -------------- | --------------------------------------------- | --------------------------------------- |
| `NODE_ENV`     | `development`                                 | Runtime mode                            |
| `HOST`         | `127.0.0.1`                                   | Bind address (localhost by default)     |
| `PORT`         | `4000`                                        | API port                                |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins |

### Web (`apps/web/.env.local`)

| Variable              | Default                 | Purpose                   |
| --------------------- | ----------------------- | ------------------------- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:4000` | Browser-facing API origin |

`NEXT_PUBLIC_*` variables are shipped to the browser. Never put credentials in them. Database
credentials will be accepted only by the backend and will never be exposed in API responses.

## Architecture

### Frontend (`apps/web`)

- Next.js App Router with a single initial application shell: compact top bar, connection sidebar,
  and central workspace.
- TanStack Query manages server state; the shared `QueryClient` configuration disables unnecessary
  refetches and caps retries.
- `src/lib/api.ts` is the only browser entry point to the API. It validates the health response with
  the shared Zod schema before returning it.
- The frontend has no PostgreSQL driver and no direct database connectivity by design.
- Tailwind CSS v4 tokens live in `src/app/globals.css`; classes from `packages/ui` are scanned with
  `@source`, so shared components use the same semantic tokens as the app.

### Backend (`apps/api`)

- NestJS with ESM (`"type": "module"`) and NodeNext resolution.
- Global `/api` prefix, Helmet security headers, CORS restricted to configured local origins, and a
  global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- Modular boundaries are prepared under `src/modules`. Only `health` exists today; empty modules are
  intentionally avoided.
- Shutdown hooks are enabled so future PostgreSQL pools can be drained cleanly.

The planned module boundaries are:

| Module          | Responsibility                                                 |
| --------------- | -------------------------------------------------------------- |
| `connections`   | Saved connection metadata, testing, lifecycle, pool registry   |
| `databases`     | List databases visible to a connection                         |
| `schemas`       | List schemas and objects                                       |
| `tables`        | Table structure, rows, filters, sorting, pagination, mutations |
| `queries`       | Privileged arbitrary SQL execution with safeguards             |
| `introspection` | Catalog queries shared by databases, schemas, and tables       |

### Shared packages

- `@rowscope/shared-types` contains framework-agnostic contracts such as `HealthResponse` and API
  route constants. It has no runtime dependencies.
- `@rowscope/validators` contains Zod schemas. Schemas are typed against shared contracts so a
  contract drift is a compile-time error. The API uses it in tests; future DTO contracts will build
  on it.
- `@rowscope/ui` contains shadcn/ui-style primitives (`Button`, `Badge`) and the `cn` class utility.
  It is consumed as TypeScript source via Next `transpilePackages`.
- `shared-types` and `validators` build to `dist` so the NestJS compiler can consume them as normal
  workspace packages. UI remains source-only because Next compiles it.
- Turborepo builds dependencies first (`dependsOn: ["^build"]`), including during targeted dev.

### Connection management design (next milestone)

Connection management is the most important part of the backend and will be implemented as:

1. **Metadata in SQLite** for saved connections (name, host, port, database, user, SSL mode). SQLite
   stores configuration only, never plaintext passwords.
2. **Credentials behind a `CredentialStore` abstraction**, backed by the operating-system keychain
   where available (macOS Keychain, Windows Credential Manager, Secret Service/libsecret on Linux),
   with an encrypted local fallback. Passwords never reach the browser, logs, API responses, or
   SQLite in plaintext.
3. **One `pg.Pool` per active saved connection**, managed by a `ConnectionManager` rather than a
   global singleton pool. Pools are created lazily, bounded, and given `connectionTimeoutMillis`,
   `idleTimeoutMillis`, and an `application_name` identifying RowScope.
4. **Explicit lifecycle**: test, connect, disconnect, and error transitions with structured errors.
   Pools are drained on disconnect and application shutdown.
5. **Separate query layers**: catalog queries use parameterized values and a dedicated identifier
   quoting helper; user-generated SQL is treated as a privileged operation.

### Security baseline

- Frontend and API bind to `127.0.0.1` by default.
- All API input will be validated; shared Zod contracts are the source of truth.
- Generated SQL must use parameterized values. Identifiers (database/schema/table/column names) must
  be quoted with a strict quoting helper — never string-interpolated from untrusted input.
- Arbitrary SQL execution is privileged and will require explicit safeguards, including confirmation
  for destructive statements and restricted response handling.
- Credentials are never returned by API endpoints and are never stored in browser storage.
- RowScope is not designed for network exposure at this stage. Do not bind it to a public interface
  or expose it through a tunnel without adding authentication and transport security.

### Design system

The UI is intentionally light-only and information-dense, with subtle borders and restrained
shadows. The palette is centralized in `apps/web/src/app/globals.css`:

| Token             | Value     | Usage                                  |
| ----------------- | --------- | -------------------------------------- |
| Primary dark      | `#070707` | Primary text and primary actions       |
| Accent cyan       | `#A6CFD5` | Selection, focus rings, subtle accents |
| White             | `#FFFFFF` | Primary surfaces and cards             |
| Secondary text    | `#6A6B83` | Labels, metadata, secondary copy       |
| Destructive       | `#9A031E` | Destructive actions and error states   |
| Secondary surface | `#F6F8F9` | App background and muted areas         |
| Border            | `#E5E8EB` | Borders, dividers, inputs              |

No gradients, fake metrics, analytics cards, or dark mode are included. Crimson is reserved for
destructive/error states.

### Architectural decisions

- **node-postgres instead of Prisma/TypeORM.** RowScope needs dynamic catalog queries, arbitrary SQL,
  and explicit pool control; the raw driver keeps those capabilities close to the metal.
- **The browser never talks to PostgreSQL.** Credentials and pool management stay server-side, which
  also enables centralized validation and future privilege controls.
- **Multiple independent pools.** Connections target unrelated PostgreSQL instances, so a singleton
  pool is incorrect. Each saved connection gets an owned lifecycle and pool.
- **ESM + NodeNext in the API.** This matches the current NestJS scaffold and keeps imports explicit.
- **Light-only design tokens.** The product uses a fixed professional palette; dark mode is not a
  current requirement.
- **No speculative modules or infrastructure.** PostgreSQL/SQLite integration, Redis, Docker,
  authentication, and cloud services are deliberately absent until their milestones.

## Testing and verification

```bash
pnpm check
```

This runs ESLint, TypeScript project checks, Vitest suites, and production builds for every
workspace. The foundation currently includes:

- API health controller unit test (contract validation).
- API health endpoint HTTP test (status, payload contract, cache headers).
- Shared health schema tests (valid payload and rejection cases).

## Roadmap

1. **Connection foundation:** SQLite metadata store, secure credential storage, `pg` pool manager,
   connection CRUD/test endpoints, connection sidebar.
2. **Exploration:** database/schema browser, table list, table structure view.
3. **Data workspace:** interactive grid with filtering, sorting, pagination, inline editing, and
   insert/delete flows with confirmation.
4. **SQL editor:** CodeMirror 6 editor with parameter-safe execution safeguards.
5. **Advanced:** query performance analysis, EXPLAIN visualization, monitoring, roles, and schema
   visualization.
