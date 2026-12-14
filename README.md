# RowScope

RowScope is a local-first PostgreSQL database client inspired by MongoDB Compass. It is built for
developers who want to browse databases, inspect tables, filter records, and edit data visually
without writing SQL for every operation.

> **Current status: visual query builder milestone.** The monorepo, local development workflow,
> design tokens, shared packages, a health-checked API, a complete saved-connection manager, a
> PostgreSQL metadata explorer, a server-driven record browser, safe single-record editing, a SQL
> workspace with execution, cancellation, results, history, and tabs, and a visual SELECT query
> builder with saved queries are in place.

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
visibility, type-aware cells, and a row inspector. Milestone 5 adds the Data Editor: type-aware
insert and edit forms, explicit NULL and default handling, optimistic concurrency with `xmin`,
confirmed single-record deletion, and read-only states for relations without a safe row identity.
Milestone 6 adds the SQL Workspace: a CodeMirror 6 editor, selected or whole-script execution,
cancellation, timeouts, bounded multi-result grids, CSV export, persistent searchable history, and
multiple query tabs. Milestone 7 adds the Visual Query Builder: a draggable schema canvas, explicit
column selection, foreign-key joins, nested filters, grouping and aggregates, sorting, pagination,
a shared deterministic SQL generator, execution through the SQL workspace engine, and saved query
definitions.

## Technology stack

| Area            | Choice                                                         |
| --------------- | -------------------------------------------------------------- |
| Frontend        | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4  |
| UI              | shadcn/ui-style primitives, Lucide icons, shared UI package    |
| Client data     | TanStack Query; custom typed data grid with no grid dependency |
| SQL editing     | CodeMirror 6 with PostgreSQL highlighting and completion       |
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
│   │   │   │   ├── data         # Relation rows, filters, search, and single-record mutations
│   │   │   │   ├── queries      # SQL execution, cancellation, and persistent query history
│   │   │   │   ├── query-builder # Visual query validation, SQL bridge, saved queries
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
│   ├── query-builder            # Shared deterministic, parameterized SQL generator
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

| Variable                  | Default                                       | Purpose                                      |
| ------------------------- | --------------------------------------------- | -------------------------------------------- |
| `NODE_ENV`                | `development`                                 | Runtime mode                                 |
| `HOST`                    | `127.0.0.1`                                   | Bind address (localhost by default)          |
| `PORT`                    | `4000`                                        | API port                                     |
| `CORS_ORIGINS`            | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins      |
| `ROWSCOPE_DATA_DIR`       | `.data`                                       | Directory for SQLite metadata and WAL files  |
| `ROWSCOPE_SQL_TIMEOUT_MS` | `30000`                                       | Per-execution PostgreSQL statement timeout   |
| `ROWSCOPE_SQL_MAX_ROWS`   | `1000`                                        | Maximum returned rows across all result sets |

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
- Modular boundaries live under `src/modules`. `health`, `connections`, `explorer`, `data`, and
  `queries` are implemented.
- A global exception filter normalizes errors into the shared `ApiErrorResponse` shape. Unexpected
  errors become a generic `500`, so driver details, URIs, and credentials cannot leak through a
  response.
- Shutdown hooks are enabled; the pool manager drains every active pool when the application stops.

The module boundaries are:

| Module          | Responsibility                                               | Status      |
| --------------- | ------------------------------------------------------------ | ----------- |
| `connections`   | Saved connection metadata, testing, lifecycle, pool registry | Implemented |
| `explorer`      | Database, schema, relation, and structure metadata           | Implemented |
| `data`          | Rows, filters, sorting, search, single-record mutations      | Implemented |
| `queries`       | SQL execution, cancellation, and persistent query history    | Implemented |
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

### Data browser and editor

The Data Browser reads bounded pages; the Data Editor adds single-record insert, update, and
delete. All SQL runs on the API through the existing managed pools. The browser never receives a
whole table, never sends SQL, and cannot supply a `WHERE` clause or a column identifier that the
API has not validated against the catalog.

#### Endpoints

| Method   | Path                                                                            | Purpose                                      |
| -------- | ------------------------------------------------------------------------------- | -------------------------------------------- |
| `GET`    | `/connections/:id/databases/:database/schemas/:schema/relations/:relation/rows` | Read one bounded page of rows                |
| `POST`   | Same path                                                                       | Insert one record                            |
| `PATCH`  | Same path                                                                       | Update one record by primary key and version |
| `DELETE` | Same path                                                                       | Delete one record by primary key and version |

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

#### Editing eligibility

Only ordinary and partitioned tables with a primary key are editable. Single-column and composite
primary keys are supported. Views, materialized views, foreign tables, relations without a primary
key, and relations whose types cannot be represented safely stay read-only; the response includes
`editing.editable`, a reason, the primary key columns, and the server-side `insertColumns` and
`updateColumns` allowlists. The grid hides mutation actions and displays the reason when editing is
unavailable. `ctid` is still used only as a best-effort display order for non-editable relations;
it is never a row identity for mutations.

#### Insert, update, and delete

- `POST` accepts `{ "values": { ... } }`. Omitted columns are absent from the INSERT so PostgreSQL
  applies defaults. An explicit `null` is a SQL NULL; empty strings and empty arrays are values.
  Generated and identity columns are excluded. `RETURNING` supplies the stored row, including
  database-generated keys and defaults.
- `PATCH` accepts `{ "primaryKey": { ... }, "changes": { ... }, "expectedVersion": "..." }`.
  Primary key columns are immutable. Only changed, allowlisted, non-key columns appear in the
  UPDATE. Columns missing from `changes` stay untouched, so omitted and NULL remain distinct.
- `DELETE` accepts `{ "primaryKey": { ... }, "expectedVersion": "..." }` and deletes exactly one
  row. The UI shows the primary key values and warns that deletion affects PostgreSQL directly.
- Components run in one transaction on a client from the managed pool. The client is released in
  `finally`; failures roll back. Values are bound parameters, and identifiers come from catalog
  metadata and are quoted by the existing helpers.

#### Optimistic concurrency

Editable row reads include `xmin::text` as a version token, returned beside the values as
`row.version` rather than inside them. Updates and deletes require that token and add
`xmin::text = $n` to the primary-key condition. A missing row is `404`; a row that still exists but
no longer matches the version is `409`, and the editor stays open with a refresh message. This is
per-row detection, not a long-lived lock: a transaction is never held while the user edits, and a
manual `VACUUM FULL` or logical dump/restore can change `xmin` without changing data. PostgreSQL
restarts or wraparound can also invalidate a token, which then appears as a conflict and requires a
refresh.

#### Mutation errors

Known SQLSTATEs map to fixed messages: unique, foreign-key, not-null, and check violations (`400`),
invalid input and out-of-range/too-long values (`400`), permission denied (`403`), serialization and
deadlock conflicts (`409`), missing relations or rows (`404`), busy connections (`503`), and timeouts
(`408`). Constraint and column names come only from structured driver fields. Raw SQL, driver text,
credentials, and connection strings are never returned.

#### Type-aware editor

The editor reuses the browsing metadata. Numeric, bigint, text, UUID, date/time, boolean, enum,
JSON/JSONB, and supported one-dimensional arrays have dedicated inputs. Bigint and numeric stay
strings end to end; JSON is validated before sending; arrays use JSON text and keep element types;
bytea, ranges, custom types, and unsupported arrays are read-only with an explanation. A NULL
button is the only way to send SQL NULL: an empty text input sends an empty string, and defaulted
columns expose a "Use database default" control instead of forcing a value. Cancel warns before
discarding local changes.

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
  NULL values; clicking the row itself still inspects it. Editable relations add explicit Inspect,
  Edit, and Delete actions.
- Editing uses a focused side panel, not inline grid cells. Saving invalidates the relation's query
  prefix, so the grid refreshes with the current filters, search, sort, and column visibility. An
  insert resets to the first page; a delete that empties the last page steps back one page.
  Inserted rows are never fabricated locally; the server response is authoritative.

### SQL workspace

The SQL Workspace is available from the **SQL** button in the Database Explorer header. It targets
the selected database, or the saved connection's database when none is selected. The sidebar stays
visible so tables can still be browsed while the workspace is open.

#### Endpoints

| Method   | Path                                                               | Purpose                        |
| -------- | ------------------------------------------------------------------ | ------------------------------ |
| `POST`   | `/connections/:id/databases/:database/queries`                     | Execute SQL for one database   |
| `POST`   | `/connections/:id/databases/:database/queries/:executionId/cancel` | Cancel one active execution    |
| `GET`    | `/connections/:id/query-history`                                   | List or search saved history   |
| `DELETE` | `/connections/:id/query-history`                                   | Clear history for a connection |

Execution accepts `{ "executionId": "uuid", "sql": "..." }`. The browser generates the UUID so a
cancel request names one exact execution. The database path is validated with the same identifier
rules as the explorer, and all SQL runs through the existing managed database pool. The browser never
connects to PostgreSQL.

#### Execution semantics

- Every execution takes one client from the managed pool and releases it in `finally`.
- Selected SQL runs when the editor has a non-empty selection; otherwise the whole editor runs.
- A script is sent to PostgreSQL as one simple query, so multiple statements return multiple result
  sets. RowScope does not add a transaction around user SQL.
- Explicit `BEGIN`, `COMMIT`, and `ROLLBACK` keep normal PostgreSQL semantics. If a script leaves a
  transaction open (including a failed transaction), RowScope rolls it back before releasing the
  client and reports `transactionRolledBack: true`.
- The configured `statement_timeout` is set on the session before the user SQL. It is not a
  transaction wrapper and does not add SQL to the script.
- There are no automatic retries and no hidden statements. A cancelled or failed execution does not
  resubmit the SQL.
- Cancellation uses PostgreSQL's cancel request over a separate short-lived connection. The original
  client stays untouched, so the protocol is not corrupted. A cancel is best-effort: the query may
  finish first, and the UI reports that case.
- Ordinary PostgreSQL authorization decides what the connected user can read or write. RowScope has
  no keyword allowlist or blacklist; destructive statements are allowed only because the user
  explicitly wrote them for a database they are authorized to use.

#### Results

- The API returns every result set with command tag, columns, type names, type OIDs, rows, returned
  rows, affected rows, and a truncation flag. Rows are arrays, so duplicate column names stay
  unambiguous.
- `bigint` and `numeric` remain exact strings. `NULL`, empty strings, booleans, arrays, and objects
  stay distinct. Temporal values keep PostgreSQL's text instead of browser timezone conversion.
- JSON and structured values open in a full-value inspector. Copy works for one cell or a whole row.
- The grid has sticky headers and row numbers, horizontal scrolling, resizable columns, column
  visibility, multiple result-set tabs, and an empty/affected-row state for statements without
  columns.
- CSV export includes every column, escapes quotes, commas, and newlines, keeps exact numeric text,
  and writes NULL as an empty CSV field.
- The row cap defaults to 1,000 and applies across all result sets. PostgreSQL still sends every row to
  the API before the cap is applied; this is a response-size safeguard, not server-side cursor paging.

#### History and tabs

- History is stored in the existing SQLite metadata database (migration version 2, `query_history`).
  Each entry keeps the connection id, saved connection-name snapshot, database, SQL, status, duration,
  returned row count, safe error text, and timestamp. No host, username, password, credential id, or
  connection URI is stored.
- History is connection-scoped and can be filtered by database, searched literally, and cleared.
  Selecting an entry loads its SQL into the active tab.
- Tabs preserve SQL, selections, results, and errors independently. Tabs can be added, renamed by
  double-click, closed, and switched. Closing a dirty tab or the workspace warns first; closing a
  running tab requests cancellation.
- `Ctrl+Enter` / `Cmd+Enter` runs the selection or the whole editor.

#### Errors

SQLSTATE is returned as `code` when PostgreSQL supplies it, and one-based `position` is returned for
errors that report one. Known failures map to fixed messages for syntax, missing objects, type and
constraint errors, permissions, serialization/deadlocks, timeouts, and connection loss. Raw driver
text, SQL, values, hosts, users, and credentials never appear in responses or history.

#### Current limitations

- Row limits apply after PostgreSQL executes and returns rows; they do not stop the server from
  producing a large result.
- There is no query plan or `EXPLAIN` visualization, query builder, parameter input form, or
  persistent SQL file. History is the only saved form.
- Multi-statement scripts share one simple-query result; a syntax error can prevent later statements.
- Cancellation is a request to PostgreSQL and can race with completion.
- Query history is stored unencrypted in the local SQLite metadata file because it contains SQL text,
  which may itself contain sensitive literals.

### Visual query builder

The Query Builder is available from the **Builder** button in the Database Explorer header. It
targets the selected database and opens as a full workspace with a table picker, a draggable canvas,
configuration tabs, and a resizable SQL preview/results panel. The explorer remains available when
the builder closes.

#### Endpoints

| Method   | Path                                                          | Purpose                        |
| -------- | ------------------------------------------------------------- | ------------------------------ |
| `POST`   | `/connections/:id/databases/:database/visual-queries/preview` | Validate and generate SQL      |
| `POST`   | `/connections/:id/databases/:database/visual-queries/execute` | Generate and execute SQL       |
| `GET`    | `/connections/:id/visual-queries?database=...`                | List saved visual queries      |
| `POST`   | `/connections/:id/visual-queries`                             | Save a visual query            |
| `PUT`    | `/connections/:id/visual-queries/:queryId`                    | Rename or update a saved query |
| `POST`   | `/connections/:id/visual-queries/:queryId/duplicate`          | Duplicate a saved query        |
| `DELETE` | `/connections/:id/visual-queries/:queryId`                    | Delete a saved query           |

Preview accepts the definition directly. Execute accepts `{ "executionId": "uuid", "query": {...} }`
so the shared cancellation endpoint can name one execution. The backend resolves every table and
column through the existing connection metadata, generates SQL with the shared generator, and calls
the existing `SqlExecutionService`. There is no second SQL engine.

#### Canvas and configuration

- Tables are added from the selected database/schema and appear with every column selected. Each
  node shows the relation name, schema, PostgreSQL type, primary-key marker, foreign-key marker, and
  selection state. Nodes can be dragged; the canvas supports wheel zoom, background pan, fit, and
  automatic join-depth layout.
- **Select** toggles individual columns, all columns, or none; it supports per-column output aliases
  and COUNT, SUM, AVG, MIN, and MAX aggregates. The generated query always lists columns explicitly
  and never emits `SELECT *`.
- **Joins** supports INNER, LEFT, RIGHT, FULL OUTER, and CROSS joins, foreign-key suggestions in both
  directions, and manual conditions with comparison operators. The validator rejects unjoined
  tables, ambiguous join order, duplicate tables/aliases, and conditions on the wrong side.
- **Filters** supports equals, not equals, comparisons, LIKE, ILIKE, IN, NOT IN, IS NULL, IS NOT
  NULL, and BETWEEN, with nested AND/OR groups up to a bounded depth.
- **Group** chooses grouping columns and aggregate output; HAVING conditions use bound parameters.
- **Sort** supports multiple ORDER BY entries, ascending/descending direction, and NULLS FIRST/LAST.
- **Limit/offset** is optional and shown as an active pagination badge. The limit applies to the
  generated SQL, while the existing post-execution row cap still protects the response size.

#### SQL generation and execution

- `@rowscope/query-builder` is a pure, framework-free generator shared by the browser and API. The
  browser uses it for the live preview; the API uses it again before execution and saving, so the
  shown SQL and the executed SQL cannot drift.
- Every identifier is quoted, embedded quotes are doubled, and generated SQL is deterministic. All
  filter, HAVING, and join comparison values travel as `$n` parameters. Values are never concatenated
  into SQL text.
- The preview shows SQL and bound parameters separately. SQL can be copied or opened in the SQL
  Workspace; when parameters exist, the workspace shows a notice because its editor has no parameter
  form. Execution reuses the SQL results grid, cancellation, timeout, history, and CSV behavior.
- SQL history stores the parameterized SQL and never stores bound values.

#### Saved queries

- Definitions are stored as JSON in SQLite migration version 3 (`saved_visual_queries`), scoped per
  connection and database. Names are case-insensitively unique per database.
- A saved query keeps canvas positions, sources and aliases, selected columns and aggregates, joins,
  nested filters, grouping/HAVING, sorting, and pagination. It stores no credentials.
- Saved queries can be created, renamed, updated, duplicated, reopened, and deleted. Saving and
  previewing require an active connection and SELECT-visible metadata for every reference.
- Closing with unsaved changes, starting a new query, or opening another saved query warns first.

#### Current limitations

- The builder creates SELECT queries only. UPDATE/DELETE/INSERT builders, migrations, ER editing,
  synchronization, AI-generated queries, and EXPLAIN plans are out of scope.
- The browser needs connection and table metadata for the current session; saved queries are not
  usable while their connection is disconnected.
- A saved query is not deleted when its connection is deleted, so it can become orphaned.
- Bound parameter values are visible in the browser preview and stored inside the saved definition.
  They are not encrypted at rest, and SQL history omits them.
- The row cap applies after PostgreSQL returns rows; LIMIT is the server-side bound. Cancellation can
  still race with completion.

### Security baseline

- Frontend and API bind to `127.0.0.1` by default.
- All API input is validated with shared Zod contracts; request bodies reject unknown fields, and
  connection ids must be UUIDs.
- Generated SQL must use parameterized values. Identifiers (database/schema/table/column names) must
  be quoted with a strict quoting helper — never string-interpolated from untrusted input. The visual
  builder validates every reference against live catalog metadata before it generates or executes
  SQL, and its generator is the only source of builder SQL.
- Mutations can only target one record through validated primary key values and an expected `xmin`
  version. There is no client WHERE clause, no bulk operation, and no allowlisted column outside the
  catalog-derived insert/update lists.
- Arbitrary SQL execution is privileged and deliberately unrestricted by keywords. The connected
  PostgreSQL user's permissions are the boundary. SQL is sent only from the explicit editor action,
  never from URLs, filters, search, or record forms.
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
- **One shared SQL generator.** The browser preview and the API execution path import the same pure
  package. A second generator or a client-supplied SQL string would let the preview differ from what
  runs.
- **A small DOM/SVG canvas instead of a diagram dependency.** The builder needs drag, zoom, pan, fit,
  and automatic layout, not a full node-graph library. The lightweight canvas keeps the dependency
  surface and bundle smaller.
- **No speculative infrastructure.** Redis, Docker, authentication, cloud services, bulk editing, and
  monitoring are deliberately absent until their milestones.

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
  protection, and cache-key scoping with mocked rows calls.
- Data mutations: insert defaults and explicit NULL, generated and identity columns, composite keys,
  changed-column updates, immutable keys, optimistic conflicts, missing rows, constraint and
  permission mapping, SQL injection attempts, transaction rollback, and client release.
- Web record editor: actions and read-only states, type-aware inputs, explicit NULL, defaulted
  columns, validation, unsaved-change warnings, delete confirmation, saving state, conflicts, and
  cache invalidation with mocked mutation calls.
- SQL execution service: row normalization and duplicate names, caps and truncation, multiple result
  sets, safe SQLSTATE mapping, cancellation, timeout, transaction rollback, duplicate execution ids,
  and history recording. HTTP e2e covers execution, cancellation, history search/clear, validation,
  and sanitized errors.
- SQL Workspace UI: whole-editor and selected execution, result rendering, tabs and rename, dirty-tab
  and workspace warnings, cancel state, history load/clear, SQLSTATE and position display, copy, and
  column visibility with mocked API calls. CSV and cell-format helpers have separate unit tests.
- Visual query generator: quoting, deterministic select lists, aliases, every join type, nested
  AND/OR filters, all operators, grouping and HAVING, sorting/NULLS, pagination, parameter order, and
  rejection of invalid or ambiguous definitions (16 tests). Shared builder validators cover
  references, join trees, depth, aliases, and saved-query payloads (12 tests).
- Query Builder API: metadata validation against the catalog, every configuration area, execution
  handoff with parameters, saved-query CRUD, ownership, conflicts, and HTTP validation (21 unit/e2e
  tests). SQL execution also verifies that bound values reach the driver as values, not SQL text.
- Query Builder web UI: canvas rendering, keys and edges, drag/zoom/layout, empty and loading states,
  table add/remove, column toggles, join suggestions, filters, sorting, preview, execution, saved
  create/open, restored canvas positions, and unsaved-close warnings with mocked APIs (24 tests).
- Opt-in integration suites in `apps/api/src/modules/data/*.integration*.spec.ts`,
  `apps/api/src/modules/queries/*.integration.spec.ts`, and
  `apps/api/src/modules/query-builder/*.integration.spec.ts` run services and HTTP endpoints against
  a real database when `ROWSCOPE_TEST_DATABASE_URL` is set. They cover defaults, generated columns,
  unique/foreign-key/check/not-null errors, composite keys, bigint/numeric precision, arrays, JSON,
  concurrency, read-only relations, exact SQL results, multi-statement commits, open-transaction
  rollback, real cancellation, statement timeout, all five builder join types, nested filters,
  aggregates/HAVING, sorting/pagination, special identifiers, and injection text kept as data. The
  default suite is 238 API tests across 24 files (plus 24 opt-in tests), 79 web tests across 9 files,
  51 validator tests, and 16 query-builder tests; all default tests mock PostgreSQL.

Manual verification also covered the full UI flow: empty state, field and URI creation, test failure
messages, save, list/detail rendering, connect failure, edit with a blank password preserving the
keyring credential, and delete removing both metadata and the keyring entry. The SQL Workspace was
checked against a temporary PostgreSQL 18 cluster in the browser: opening from the explorer, a typed
query with bigint, numeric, JSON, timestamptz, and NULL values, the results grid, history loading, and
the warning before closing the workspace. The Visual Query Builder was also checked against a
temporary PostgreSQL 18 cluster: adding two tables, accepting a foreign-key join suggestion, a value
filter, the live SQL and parameter preview, execution into the shared grid, saving, starting a new
query, and reopening the saved query with restored tables and filter. The temporary connection and
saved query were deleted afterwards.

## Roadmap

1. ~~**Connection foundation:** SQLite metadata store, secure credential storage, `pg` pool manager,
   connection CRUD/test endpoints, connection sidebar.~~ **Implemented in milestone 2.**
2. ~~**Exploration:** database/schema browser, table list, table structure view.~~ **Implemented in
   milestone 3.**
3. ~~**Data browsing:** read-only grid with filtering, sorting, pagination, search, and a cell
   inspector.~~ **Implemented in milestone 4.**
4. ~~**Data editing:** focused record editor plus insert and confirmed single-record delete.~~ **Implemented
   in milestone 5.**
5. ~~**SQL workspace:** CodeMirror 6 editor, execution and cancellation, result grids, CSV export,
   persistent history, and tabs.~~ **Implemented in milestone 6.**
6. ~~**Visual query builder:** canvas, SELECT configuration, joins, nested filters, grouping,
   sorting, pagination, SQL preview, execution, and saved queries.~~ **Implemented in milestone 7.**
7. **Advanced:** query performance analysis, EXPLAIN visualization, monitoring, roles, and schema
   visualization.
