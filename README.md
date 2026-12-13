# RowScope

RowScope is a local-first PostgreSQL database client inspired by MongoDB Compass. It is built for
developers who want to browse databases, inspect tables, filter records, and edit data visually
without writing SQL for every operation.

> **Current status: data browser milestone.** The monorepo, local development workflow, design
> tokens, shared packages, a health-checked API, a complete saved-connection manager, a read-only
> PostgreSQL metadata explorer, and a server-driven, type-aware record browser are in place.
> Record editing and the SQL editor are future milestones.

## Overview

The application runs entirely on the developer's machine:

- `apps/web` is a Next.js App Router frontend served on `http://127.0.0.1:3000`.
- `apps/api` is a NestJS REST API served on `http://127.0.0.1:4000`.
- The browser never connects to PostgreSQL. All database access is owned by the API.

The initial product scope covers saved PostgreSQL connections, schema and table browsing, a data
grid with filtering/sorting/pagination, record editing, and a basic SQL editor. Query analysis,
monitoring, role management, and schema visualization are intentionally deferred.

Milestone 2 implements saved connection management end to end: a light-themed sidebar and dialogs,
SQLite-backed metadata, OS keychain credentials, connection testing, and managed `pg.Pool`
lifecycles. Milestone 3 adds a read-only Database Explorer: databases, schemas, tables, views, and
relation structure read from PostgreSQL catalogs through those managed pools. Milestone 4 adds a
read-only Data Browser: bounded server-side paging, sorting, structured filters, text search, column
visibility, type-aware cells, and a row inspector. Record editing and arbitrary SQL are not
implemented.

## Technology stack

| Area            | Choice                                                         |
| --------------- | -------------------------------------------------------------- |
| Frontend        | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4  |
| UI              | shadcn/ui-style primitives, Lucide icons, shared UI package    |
| Client data     | TanStack Query; custom typed data grid with no grid dependency |
| SQL editing     | CodeMirror 6 (planned for the SQL tab)                         |
| Schema diagrams | React Flow (planned)                                           |
| Backend         | NestJS 12, TypeScript, REST                                    |
| PostgreSQL      | `pg` / node-postgres (one managed pool per active connection)  |
| Metadata        | SQLite via `better-sqlite3` with versioned migrations          |
| Credentials     | OS credential store via `@napi-rs/keyring`                     |
| Validation      | Zod for shared contracts and environment variables             |
| Testing         | Vitest                                                         |
| Monorepo        | pnpm workspaces + Turborepo                                    |

## Repository structure

```text
.
├── apps
│   ├── api                      # NestJS REST API (ESM)
│   │   ├── src
│   │   │   ├── common           # Global exception filter, Zod validation pipe
│   │   │   ├── config           # Environment validation and app constants
│   │   │   ├── modules
│   │   │   │   ├── connections  # Metadata, credentials, testing, pool lifecycle
│   │   │   │   ├── explorer     # Read-only catalog metadata and explorer endpoints
│   │   │   │   ├── data         # Read-only relation rows, filters, sorting, search, counts
│   │   │   │   └── health       # Health endpoint, unit + e2e tests
│   │   │   ├── app.controller.ts
│   │   │   ├── app.module.ts
│   │   │   └── main.ts
│   │   ├── .env.example
│   │   └── nest-cli.json
│   └── web                      # Next.js App Router frontend
│       ├── src
│       │   ├── app              # Routes, layout, design tokens
│       │   ├── components       # App shell, connection manager, API status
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
- An OS credential store for saved passwords:
  - **Linux:** a running Secret Service provider such as GNOME Keyring or KWallet. RowScope pins
    `@napi-rs/keyring` to the Secret Service backend and refuses to fall back to the kernel keyutils
    store.
  - **macOS:** Keychain.
  - **Windows:** Credential Manager.
- PostgreSQL is only required when you actually test or connect to a database. Building, running,
  and the automated test suite do not need a PostgreSQL server.

If the credential store is unavailable, listing connections still works, but saving a password or
deleting a connection with a stored password returns `503` with an actionable message instead of
writing a secret anywhere else.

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

| Variable            | Default                                       | Purpose                                     |
| ------------------- | --------------------------------------------- | ------------------------------------------- |
| `NODE_ENV`          | `development`                                 | Runtime mode                                |
| `HOST`              | `127.0.0.1`                                   | Bind address (localhost by default)         |
| `PORT`              | `4000`                                        | API port                                    |
| `CORS_ORIGINS`      | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins     |
| `ROWSCOPE_DATA_DIR` | `.data`                                       | Directory for SQLite metadata and WAL files |

`ROWSCOPE_DATA_DIR` resolves relative to the API's working directory. With the default commands the
metadata database lives at `apps/api/.data/rowscope.sqlite`. The directory is created on first start
and is intentionally outside version control. Set an absolute path if you want the metadata in a
specific location.

### Web (`apps/web/.env.local`)

| Variable              | Default                 | Purpose                   |
| --------------------- | ----------------------- | ------------------------- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:4000` | Browser-facing API origin |

`NEXT_PUBLIC_*` variables are shipped to the browser. Never put credentials in them. Database
credentials will be accepted only by the backend and will never be exposed in API responses.

## Architecture

### Frontend (`apps/web`)

- Next.js App Router with a compact top bar, a real connection sidebar, and a central workspace.
- TanStack Query manages server state, mutation pending states, and invalidation after create,
  update, delete, connect, and disconnect. The shared `QueryClient` configuration disables
  unnecessary refetches and caps retries.
- `src/lib/api.ts` is the only browser entry point to the API. It validates every response with the
  shared Zod schemas and converts non-OK responses into readable errors.
- The connection form validates locally with the same Zod schemas as the API, supports individual
  fields and PostgreSQL URIs, and preserves a stored password when the edit field is left blank.
- Dialogs use the native `<dialog>` element for focus trapping and Escape handling, avoiding an
  extra modal dependency. The UI is light-only and uses the shared semantic tokens.
- The frontend has no PostgreSQL driver and no direct database connectivity by design.
- Tailwind CSS v4 tokens live in `src/app/globals.css`; classes from `packages/ui` are scanned with
  `@source`, so shared components use the same semantic tokens as the app.

### Backend (`apps/api`)

- NestJS with ESM (`"type": "module"`) and NodeNext resolution.
- Global `/api` prefix, Helmet security headers, CORS restricted to configured local origins, and a
  global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- Every request body and connection id is validated again with the shared Zod schemas through
  `ZodValidationPipe`; the browser validation is only a UX convenience.
- Modular boundaries live under `src/modules`. `health`, `connections`, `explorer`, and `data`
  are implemented.
- A global exception filter normalizes errors into the shared `ApiErrorResponse` shape. Unexpected
  errors become a generic `500`, so driver details, URIs, and credentials cannot leak through a
  response.
- Shutdown hooks are enabled; the pool manager drains every active pool when the application stops.

The module boundaries are:

| Module          | Responsibility                                               | Status      |
| --------------- | ------------------------------------------------------------ | ----------- |
| `connections`   | Saved connection metadata, testing, lifecycle, pool registry | Implemented |
| `explorer`      | Database, schema, relation, and structure metadata           | Implemented |
| `data`          | Read-only rows, filters, sorting, pagination, search, counts | Implemented |
| `tables`        | Row mutations (insert, update, delete)                       | Planned     |
| `queries`       | Privileged arbitrary SQL execution with safeguards           | Planned     |
| `introspection` | Catalog queries shared by databases, schemas, and tables     | Planned     |

### Shared packages

- `@rowscope/shared-types` contains framework-agnostic contracts such as `HealthResponse`,
  connection summaries/statuses, route constants, and small path helpers. It has no runtime
  dependencies.
- `@rowscope/validators` contains Zod schemas for health, connection create/update/test payloads,
  ids, and response parsing. Schemas are typed against shared contracts so contract drift is a
  compile-time error. The API and browser both use these schemas at runtime.
- `@rowscope/ui` contains shadcn/ui-style primitives (`Button`, `Badge`, `Input`, `Label`, `Select`)
  and the `cn` class utility. It is consumed as TypeScript source via Next `transpilePackages`.
- `shared-types` and `validators` build to `dist` so the NestJS compiler can consume them as normal
  workspace packages. UI remains source-only because Next compiles it.
- Turborepo builds dependencies first (`dependsOn: ["^build"]`), including during targeted dev.

### Connection management

#### Saved connections vs. active pools

A saved connection is metadata in SQLite. It exists until it is deleted. An active connection is a
`pg.Pool` held in API memory. The two are independent:

- Saving or editing never opens a pool. Editing an active connection closes its old pool; it does
  not silently reconnect with the new settings.
- "Test connection" uses a temporary pool that is always closed, and never saves or connects.
- "Connect" creates the pool only after `SELECT 1` succeeds. If it fails, the pool is closed and the
  connection is reported with an error.
- Deleting a connection closes its pool, removes the keyring entry, then removes the metadata. If the
  keyring is unavailable, deletion returns `503` and keeps the metadata so it can be retried.
- Pools are bounded (`max: 5`), use a 10-second connection timeout and a 30-second idle timeout, and
  set `application_name=RowScope`.

Statuses are owned by the backend: `disconnected`, `connecting`, `connected`, `disconnecting`, and
`error`. `lastError` is a sanitized message, never a raw driver error or connection string.

#### Metadata and credentials

The SQLite database stores only non-sensitive metadata: name, host, port, database, username, SSL
mode, and an opaque credential id. It has no password or URI column. Passwords are stored in the OS
credential store under the RowScope service name. The credential id is internal and never appears
in API responses.

Password semantics on update:

- Omitted password field: the existing credential is preserved.
- Non-empty password: the credential is replaced.
- Empty string: rejected by validation, so an edit cannot accidentally erase a password.
- URI input: the password is parsed from the URI, stored in the keyring, and the URI is discarded. A
  URI without a password preserves the existing credential on update.

The API never returns passwords, raw URIs, or credential ids. The browser never writes passwords to
`localStorage`, `sessionStorage`, or URLs.

#### API endpoints

All routes are under `/api`.

| Method   | Path                          | Purpose                                           |
| -------- | ----------------------------- | ------------------------------------------------- |
| `GET`    | `/connections`                | List saved connections with backend status        |
| `POST`   | `/connections`                | Create a saved connection                         |
| `POST`   | `/connections/test`           | Test a configuration without saving or connecting |
| `PUT`    | `/connections/:id`            | Update a saved connection                         |
| `DELETE` | `/connections/:id`            | Delete metadata, close the pool, remove password  |
| `POST`   | `/connections/:id/connect`    | Open and verify the managed pool                  |
| `POST`   | `/connections/:id/disconnect` | Close the managed pool                            |
| `GET`    | `/connections/:id/status`     | Read the current backend status                   |

Field-based create/update body:

```json
{
  "name": "Local development",
  "method": "fields",
  "host": "127.0.0.1",
  "port": 5432,
  "database": "postgres",
  "username": "postgres",
  "password": "optional",
  "sslMode": "disable"
}
```

URI-based create/update body:

```json
{
  "name": "Cloud",
  "method": "uri",
  "uri": "postgresql://user:password@db.example.com:5432/app?sslmode=verify-full"
}
```

`POST /connections/test` accepts the same configuration without `name`. Supported URI query
parameters are `sslmode` and `ssl`; unknown parameters are rejected rather than ignored. Supported
SSL modes:

| Mode          | Behavior                                                           |
| ------------- | ------------------------------------------------------------------ |
| `disable`     | No TLS.                                                            |
| `require`     | Encrypt, but accept any server certificate (self-signed/cloud).    |
| `verify-full` | Verify the certificate chain and hostname against the OS CA store. |

URI aliases: `ssl=true` maps to `verify-full`, and `ssl=false` maps to `disable`.

Common responses: `400` validation or unsupported configuration, `404` unknown connection, `409`
duplicate name or missing stored password, `502` PostgreSQL/network failure during connect, and
`503` credential store unavailable.

### Database explorer

The explorer is read-only. It reads PostgreSQL catalogs; it never selects table rows or accepts
user SQL.

| Method | Path                                                                                 | Purpose                                      |
| ------ | ------------------------------------------------------------------------------------ | -------------------------------------------- |
| `GET`  | `/connections/:id/databases`                                                         | List visible databases and their metadata    |
| `GET`  | `/connections/:id/databases/:database/schemas`                                       | List schemas for a target database           |
| `GET`  | `/connections/:id/databases/:database/schemas/:schema/relations`                     | List tables, views, and foreign tables       |
| `GET`  | `/connections/:id/databases/:database/schemas/:schema/relations/:relation/structure` | Read columns, keys, indexes, and constraints |

Both list endpoints accept a filter flag: `includeTemplates=true` for databases and
`includeSystem=true` for schemas. Defaults hide template databases and system schemas, and the
browser exposes both as checkboxes.

#### Saved connection vs. database target

A saved connection still points at exactly one configured database, and its connection id keeps
that meaning. Selecting another database in the explorer does not rewrite the saved record.
Instead, the pool manager opens a **database-specific pool** for `(connectionId, database)` using
the same stored host, user, and keyring password. These target pools are:

- verified with `SELECT 1` before use;
- reused for the same connection and database;
- bounded to the four least recently used targets per connection, then evicted and closed;
- closed on disconnect, reconnect, edit, delete, and shutdown;
- never exposed to the browser, and their credentials never leave the API.

The saved database always reuses the primary pool, so no duplicate pool is opened for it.

#### Catalog queries

| Object       | Source                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Databases    | `pg_database`, `pg_get_userbyid`, `pg_encoding_to_char`, `pg_database_size`, `has_database_privilege`      |
| Schemas      | `pg_namespace`, `has_schema_privilege`                                                                     |
| Relations    | `pg_class` (+ `pg_namespace`), `pg_total_relation_size`; row estimates from `pg_class.reltuples`           |
| Columns      | `pg_attribute`, `pg_type`, `pg_attrdef`, `format_type`; identity and generated flags from `pg_attribute`   |
| Primary keys | `pg_constraint` (`contype = 'p'`) with ordered `conkey`                                                    |
| Foreign keys | `pg_constraint` (`contype = 'f'`) with ordered `conkey`/`confkey`, actions, match type, deferrability      |
| Indexes      | `pg_index`, `pg_class`, `pg_am`, `pg_get_indexdef`, `pg_get_expr`; expression keys are kept as expressions |
| Constraints  | `pg_constraint` with `pg_get_constraintdef`                                                                |

Row counts are planner estimates, never `COUNT(*)`, and the UI labels them as estimates.

#### Safety and errors

- Every value is a bound parameter. User-supplied names are never interpolated into SQL, and no
  dynamic identifier SQL is built. OIDs are resolved from parameters, then used as parameters.
- Each path segment is validated by a shared Zod schema. NUL characters and oversized names are
  rejected.
- Unknown connections return `404`, inactive ones `409`, missing databases/schemas/relations `404`,
  inaccessible metadata `403`, and lost PostgreSQL connections `503`. Driver messages are replaced
  with fixed messages so hosts, users, SQL, and credentials never reach the browser.

#### Frontend behavior

The sidebar becomes the navigation tree: connection → databases → schemas → tables/views/relations.
Databases load after connecting, schemas on expand, relations on schema expand, and structure only
when a relation is selected. Query keys include connection, database, schema, and relation, so data
from one target is never shown under another. Disconnect, edit, and delete remove the explorer cache
entry; manual refresh invalidates the connection's metadata queries.

#### Troubleshooting

- **"Connection refused"**: PostgreSQL is not running, is listening only on a Unix socket, or the
  host/port is wrong. Check `listen_addresses`, `port`, and your firewall.
- **"Authentication failed"**: verify the username, password, and `pg_hba.conf`. If the password was
  changed outside RowScope, edit the connection and enter the new password.
- **"Database not found"**: confirm the database name; PostgreSQL does not have a default database
  named after the user.
- **SSL errors**: use `require` for a self-signed or provider-managed certificate, or install the CA
  certificate in the OS trust store and use `verify-full`. A server without SSL needs `disable`.
- **"Server does not support SSL"**: set SSL mode to `disable` or enable TLS on the server.
- **"RowScope could not access the system credential store"**: start/unlock GNOME Keyring, KWallet, or
  another Secret Service provider. Headless sessions often have no Secret Service; run RowScope in a
  desktop session or configure a keyring daemon.
- **"Saved password could not be retrieved"**: the keyring entry is missing. Edit the connection and
  set the password again.
- **Duplicate name conflict**: names are unique case-insensitively. Choose another name.
- **Resetting local state**: stop the API and remove `apps/api/.data` (or `ROWSCOPE_DATA_DIR`). This
  deletes saved metadata. Keyring entries can be removed by deleting the connection first, or via
  your OS keychain manager.

### Data browser

The Data Browser is strictly read-only. It never inserts, updates, deletes, or executes user SQL.
Rows are always paged, sorted, filtered, and searched by PostgreSQL; the browser never receives a
whole table.

#### Endpoint

| Method | Path                                                                            | Purpose                       |
| ------ | ------------------------------------------------------------------------------- | ----------------------------- |
| `GET`  | `/connections/:id/databases/:database/schemas/:schema/relations/:relation/rows` | Read one bounded page of rows |

Query parameters:

| Parameter       | Default      | Notes                                                      |
| --------------- | ------------ | ---------------------------------------------------------- |
| `offset`        | `0`          | Integer, 0 to 10,000,000                                   |
| `limit`         | `50`         | Integer, 1 to 200                                          |
| `count`         | `estimate`   | `none`, `estimate`, or `exact`                             |
| `filterMatch`   | `all`        | `all` (AND) or `any` (OR)                                  |
| `columns`       | all columns  | JSON array of column names; validated against the catalog  |
| `sort`          | primary key  | JSON array of `{ "column", "direction": "asc" \| "desc" }` |
| `filters`       | none         | JSON array of structured filters, at most 20               |
| `search`        | none         | Literal text, at most 500 characters                       |
| `searchColumns` | text default | JSON array of searchable columns                           |

Structured values travel as URL-encoded JSON and are parsed by a Zod schema. A malformed value is a
validation error; it is never treated as SQL.

#### Pagination and counts

- Offset pagination with a default page size of 50 and a hard maximum of 200. `limit + 1` rows are
  read to compute `hasMore` without a second query.
- Ordering is deterministic by primary key, including composite keys. Tables without a key fall back
  to `ctid` (`physical`) or `unstable` for views and materialized views whose query is not a simple
  keyed scan. The response states the mode and whether paging is stable, and the UI warns when it is
  not.
- An exact `COUNT(*)` is never automatic. `estimate` reads `pg_class.reltuples` only when no filter
  or search is applied; a filtered estimate is reported as `null` rather than mislabelled. `exact`
  runs as a separate statement in its own transaction with a 5-second `statement_timeout`; a timeout
  or permission failure returns `total: null` and does not fail the row page.
- Exact and estimated totals are separate fields (`mode: "exact" | "estimated"`) and the UI marks
  estimates with `~`.

#### Filters and search

- Filters are structured: `{ column, operator, value }`. Operators are allowlisted per column
  category and include equality and ordering, `IS NULL`, text `ILIKE` operators, `IN`/`NOT IN`,
  JSON/JSONB containment, array containment, and empty-string/empty-array checks.
- Multiple filters combine with `all` (AND) or `any` (OR). Values are bound parameters. Text
  operators use `ILIKE ... ESCAPE '\'` with `%`, `_`, and `\` escaped, so a search stays a literal
  substring match.
- Global search runs on the server over text-like columns (text, uuid, enum, network). If no columns
  are selected, up to 10 eligible columns are searched. Explicitly selected columns must be
  searchable, or the request is rejected. Large binary and JSON fields never participate.

#### Type handling

- Column metadata is read from `pg_attribute`/`pg_type` on every request; requested columns, sort
  columns, and filter columns must exist in the relation.
- `bigint` and `numeric` are returned as strings so no precision is lost to JavaScript numbers.
- `json`/`jsonb` are returned as text and rendered as structured, expandable JSON. Arrays are
  selected as JSON and shown as a count with an inspector; `bytea` becomes a compact descriptor
  (`byteLength`, short base64 preview).
- `date`, `time`, `timestamp`, and `timestamptz` are selected as PostgreSQL text and displayed without
  browser timezone conversion. `timestamptz` therefore uses the PostgreSQL session timezone, not the
  browser's.
- SQL `NULL` is rendered separately from empty strings (`""`), zero, `false`, `[]`, and `{}`.
- Queries select an explicit column list; `SELECT *` is never used.

#### Frontend grid

- The relation workspace now opens on **Data** with **Structure** beside it. Structure metadata loads
  only when that tab is opened.
- The grid is a semantic table with sticky headers, a sticky row-number column, horizontal scrolling,
  type labels, sort indicators, and fixed row density. No grid library was added: the milestone did
  not need virtualization or editing.
- Sorting cycles ascending → descending → unsorted; shift-click adds a second or third sort key.
- Filters, search, sorting, page size, and column visibility reset `offset` to 0. Column visibility
  sends only the visible column list to the API; it is presentation-only and never alters the schema.
- Search is debounced by 350 ms. Query keys include connection, database, schema, relation, offset,
  limit, columns, sort, filters, match mode, search, search columns, and count mode. TanStack Query
  aborts superseded requests and keys pages separately, so rows from another relation cannot appear.
- Selecting a row opens a read-only side inspector with full text, JSON, arrays, binary metadata, and
  NULL values. There are no edit controls.

### Security baseline

- Frontend and API bind to `127.0.0.1` by default.
- All API input is validated with shared Zod contracts; request bodies reject unknown fields, and
  connection ids must be UUIDs.
- Generated SQL must use parameterized values. Identifiers (database/schema/table/column names) must
  be quoted with a strict quoting helper — never string-interpolated from untrusted input.
- Arbitrary SQL execution is privileged and will require explicit safeguards, including confirmation
  for destructive statements and restricted response handling.
- Passwords live only in the OS credential store. They are never written to SQLite, browser storage,
  URLs, logs, or API responses, and raw URIs are never persisted.
- Driver and network errors are mapped to fixed, actionable messages. Unexpected errors return a
  generic `500` without internal details.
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
  pool is incorrect. Each saved connection gets an owned lifecycle and pool, and lifecycle operations
  are serialized per connection to prevent duplicate pools.
- **SQLite metadata with append-only migrations.** `better-sqlite3` is synchronous, reliable, and
  fast for a local desktop tool. `user_version` tracks migrations so future versions can upgrade
  without destroying saved connections.
- **OS keychain only, no plaintext fallback.** An unavailable Secret Service/Keychain/Credential
  Manager produces an actionable error instead of silently storing a password in a file. On Linux
  the backend is pinned to `secret-service` so kernel keyutils is never used.
- **Close the old pool on edit.** Updating configuration invalidates the existing pool; RowScope does
  not auto-reconnect because that could hide a misconfiguration or unexpectedly open a database.
- **Parse URIs without retaining them.** `pg-connection-string` extracts fields; SSL parameters are
  stripped before parsing to avoid deprecation warnings and certificate-file reads. Only the resolved
  fields and password (in memory) survive.
- **ESM + NodeNext in the API.** This matches the current NestJS scaffold and keeps imports explicit.
- **Light-only design tokens.** The product uses a fixed professional palette; dark mode is not a
  current requirement.
- **No speculative infrastructure.** Redis, Docker, authentication, cloud services, and data-browsing
  modules are deliberately absent until their milestones.

## Testing and verification

```bash
pnpm check
```

This runs ESLint, TypeScript project checks, Vitest suites, and production builds for every
workspace. The suite does not need a real PostgreSQL server or a real OS keyring: `pg` and
`@napi-rs/keyring` are mocked, and SQLite runs in temporary directories.

Coverage includes:

- Validator schemas for create/update/test payloads, ids, summaries, URIs, SSL modes, and unknown
  fields (22 tests).
- Connection configuration parsing, SSL mapping, URI handling, and secret non-retention.
- Sanitized error mapping for network, authentication, database, and TLS failures.
- SQLite migrations, CRUD, case-insensitive uniqueness, reopen persistence, and absence of
  password/URI columns.
- Keyring adapter behavior, including the pinned Secret Service backend and unavailable-store errors.
- Temporary-pool testing that always closes the pool.
- Pool manager lifecycle: verification before `connected`, serialized concurrent connects, reuse,
  failure cleanup, idle errors, disconnect, and shutdown.
- Database discovery, schema discovery, relation discovery, and relation structure assembly.
- Composite primary and foreign key ordering, expression indexes, constraints, and custom types.
- Missing databases, schemas, relations, inactive connections, permission errors, and invalid
  identifiers.
- SQL injection resistance: injected identifiers stay in parameters and never appear in SQL text.
- Database target pools: per-database reuse, LRU eviction, failure isolation, disconnect, and
  shutdown cleanup.
- Service-level create/update/delete/test/connect/disconnect/status behavior, password preservation,
  and credential cleanup. The API e2e suite exercises the HTTP contract and sanitized error shapes.
- Safe row retrieval: identifier quoting, bound values, allowlisted operators, LIKE escaping,
  deterministic ordering, and composite primary keys (15 SQL builder tests).
- Row service behavior: column and filter validation, page bounds, estimate versus exact counts,
  count timeout isolation, missing relations, permission errors, and cell normalization (14 tests).
- The rows HTTP endpoint: contract shape, pagination, sorting, filters, search, bigint preservation,
  injection attempts, disconnected connections, and missing relations (5 e2e tests).
- Web data grid: typed cells and NULL, loading/empty/error states, sorting, paging, exact-count
  opt-in, structured filters, debounced search, column visibility, row inspection, stale-relation
  protection, and cache-key scoping with mocked rows calls (31 web tests).
- The full suite is now 152 API tests across 15 files, 31 web tests across 3 files, and 35 validator
  tests. None of these use a real PostgreSQL server; they mock `pg` or the rows client.

Manual verification also covered the full UI flow: empty state, field and URI creation, test failure
messages, save, list/detail rendering, connect failure, edit with a blank password preserving the
keyring credential, and delete removing both metadata and the keyring entry.

## Roadmap

1. ~~**Connection foundation:** SQLite metadata store, secure credential storage, `pg` pool manager,
   connection CRUD/test endpoints, connection sidebar.~~ **Implemented in milestone 2.**
2. ~~**Exploration:** database/schema browser, table list, table structure view.~~ **Implemented in
   milestone 3.**
3. ~~**Data browsing:** read-only grid with filtering, sorting, pagination, search, and a cell
   inspector.~~ **Implemented in milestone 4.**
4. **Data editing:** inline editing plus insert/delete flows with confirmation.
5. **SQL editor:** CodeMirror 6 editor with parameter-safe execution safeguards.
6. **Advanced:** query performance analysis, EXPLAIN visualization, monitoring, roles, and schema
   visualization.
