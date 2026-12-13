import type {
  ConnectionSummary,
  DatabaseInfo,
  RelationStructure,
  RelationSummary,
  SchemaInfo,
} from "@rowscope/shared-types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchRows } from "@/lib/data-api";
import {
  fetchDatabases,
  fetchRelations,
  fetchRelationStructure,
  fetchSchemas,
} from "@/lib/explorer-api";

import { ExplorerPanel } from "./explorer-panel";
import { ExplorerTree } from "./explorer-tree";
import { RelationStructureView } from "./relation-structure";

vi.mock("@/lib/explorer-api", () => ({
  fetchDatabases: vi.fn(),
  fetchSchemas: vi.fn(),
  fetchRelations: vi.fn(),
  fetchRelationStructure: vi.fn(),
}));

vi.mock("@/lib/data-api", () => ({
  fetchRows: vi.fn(),
}));

const databases = vi.mocked(fetchDatabases);
const schemas = vi.mocked(fetchSchemas);
const relations = vi.mocked(fetchRelations);
const structure = vi.mocked(fetchRelationStructure);
const rows = vi.mocked(fetchRows);

const connection: ConnectionSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Local development",
  host: "127.0.0.1",
  port: 5432,
  database: "app",
  username: "postgres",
  sslMode: "disable",
  hasPassword: true,
  status: "connected",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const database: DatabaseInfo = {
  name: "app",
  owner: "postgres",
  encoding: "UTF8",
  collation: "en_US.UTF-8",
  sizeBytes: 8192,
  allowConnections: true,
  isTemplate: false,
  isSystem: false,
  canConnect: true,
};

const publicSchema: SchemaInfo = {
  name: "public",
  owner: "postgres",
  isSystem: false,
  isUserSchema: true,
};

const orders: RelationSummary = {
  schema: "public",
  name: "orders",
  kind: "table",
  owner: "postgres",
  estimatedRows: 1234,
  totalSizeBytes: 16384,
};

const relationStructure: RelationStructure = {
  schema: "public",
  name: "orders",
  kind: "table",
  owner: "postgres",
  estimatedRows: 1234,
  totalSizeBytes: 16384,
  comment: null,
  viewDefinition: null,
  columns: [
    {
      name: "id",
      ordinalPosition: 1,
      dataType: "bigint",
      underlyingType: "bigint",
      typeName: "int8",
      typeSchema: "pg_catalog",
      typeKind: "base",
      isArray: false,
      nullable: false,
      defaultValue: null,
      isIdentity: true,
      identityGeneration: "always",
      isGenerated: false,
      generatedKind: null,
      isPrimaryKey: true,
    },
    {
      name: "status",
      ordinalPosition: 2,
      dataType: "app.order_status",
      underlyingType: "app.order_status",
      typeName: "order_status",
      typeSchema: "app",
      typeKind: "enum",
      isArray: false,
      nullable: false,
      defaultValue: "'pending'::app.order_status",
      isIdentity: false,
      identityGeneration: null,
      isGenerated: false,
      generatedKind: null,
      isPrimaryKey: false,
    },
  ],
  primaryKey: { name: "orders_pkey", columns: ["id"] },
  foreignKeys: [
    {
      name: "orders_customer_fk",
      sourceSchema: "public",
      sourceRelation: "orders",
      sourceColumns: ["customer_id"],
      referencedSchema: "public",
      referencedRelation: "customers",
      referencedColumns: ["id"],
      onUpdate: "cascade",
      onDelete: "restrict",
      matchType: "simple",
      deferrable: false,
      initiallyDeferred: false,
      definition: "FOREIGN KEY (customer_id) REFERENCES customers(id)",
    },
  ],
  indexes: [
    {
      name: "orders_lower_notes_idx",
      method: "btree",
      unique: false,
      primary: false,
      columns: [{ name: null, expression: "lower(notes)", ordinalPosition: 1 }],
      includedColumns: [],
      predicate: "status = 'paid'",
      definition: "CREATE INDEX ...",
    },
  ],
  constraints: [],
};

function renderWithClient(
  node: ReactNode,
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  return {
    client,
    ...render(<QueryClientProvider client={client}>{node}</QueryClientProvider>),
  };
}

describe("ExplorerTree", () => {
  beforeEach(() => {
    databases.mockResolvedValue([database]);
    schemas.mockResolvedValue([publicSchema]);
    relations.mockResolvedValue([orders]);
  });

  it("asks the user to connect when the connection is inactive", () => {
    renderWithClient(
      <ExplorerTree
        connection={{ ...connection, status: "disconnected" }}
        selection={{ database: null, schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(screen.getByText(/Connect to browse/)).toBeTruthy();
    expect(databases).not.toHaveBeenCalled();
  });

  it("loads databases lazily and reveals schemas and relations on expand", async () => {
    const onSelect = vi.fn();

    renderWithClient(
      <ExplorerTree
        connection={connection}
        selection={{ database: null, schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={onSelect}
      />,
    );

    expect(await screen.findByText("app")).toBeTruthy();
    expect(databases).toHaveBeenCalledWith(
      connection.id,
      { includeTemplates: false },
      expect.anything(),
    );

    fireEvent.click(screen.getByRole("button", { name: "app" }));

    expect(onSelect).toHaveBeenCalledWith({ database: "app", schema: null, relation: null });
    expect(await screen.findByRole("button", { name: "public" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "public" }));

    expect(onSelect).toHaveBeenCalledWith({ database: "app", schema: "public", relation: null });
    expect(await screen.findByText("Tables")).toBeTruthy();
    expect(await screen.findByText("orders")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^orders/ }));

    expect(onSelect).toHaveBeenCalledWith({
      database: "app",
      schema: "public",
      relation: "orders",
    });
  });

  it("shows an error and a retry when databases cannot load", async () => {
    databases.mockRejectedValueOnce(new Error("The connection is not active."));

    renderWithClient(
      <ExplorerTree
        connection={connection}
        selection={{ database: null, schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("The connection is not active."),
    );
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows an empty database list", async () => {
    databases.mockResolvedValueOnce([]);

    renderWithClient(
      <ExplorerTree
        connection={connection}
        selection={{ database: null, schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByText("No databases are visible to this user.")).toBeTruthy();
  });
});

describe("RelationStructureView", () => {
  it("shows columns first and separates index, constraint, and relationship views", () => {
    renderWithClient(
      <RelationStructureView
        structure={relationStructure}
        onOpenRelation={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
      />,
    );

    expect(screen.getByText("public.orders")).toBeTruthy();
    expect(screen.getByText("id")).toBeTruthy();
    expect(screen.getByText("app.order_status")).toBeTruthy();
    expect(screen.getByText("enum · app")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Indexes/ }));

    expect(screen.getByText("lower(notes)")).toBeTruthy();
    expect(screen.getByText("expression")).toBeTruthy();
    expect(screen.getByText("partial")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Constraints/ }));

    expect(screen.getByText("This relation has no constraints.")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Relationships/ }));

    expect(screen.getByText("public.customers")).toBeTruthy();
    expect(screen.getByText("cascade")).toBeTruthy();
  });

  it("navigates to a referenced relation", () => {
    const onOpenRelation = vi.fn();

    renderWithClient(
      <RelationStructureView
        structure={relationStructure}
        onOpenRelation={onOpenRelation}
        onRefresh={() => undefined}
        refreshing={false}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Relationships/ }));
    fireEvent.click(screen.getByRole("button", { name: /public.customers/ }));

    expect(onOpenRelation).toHaveBeenCalledWith("public", "customers");
  });

  it("does not present view metadata as table metadata", () => {
    renderWithClient(
      <RelationStructureView
        structure={{
          ...relationStructure,
          kind: "view",
          viewDefinition: "SELECT 1 AS id",
          indexes: [],
          foreignKeys: [],
        }}
        onOpenRelation={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
      />,
    );

    expect(screen.getByText("View definition")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Indexes/ }));

    expect(screen.getByText("Views do not have indexes of their own.")).toBeTruthy();
  });
});

describe("ExplorerPanel", () => {
  beforeEach(() => {
    databases.mockResolvedValue([database]);
    schemas.mockResolvedValue([publicSchema]);
    relations.mockResolvedValue([orders]);
    structure.mockResolvedValue(relationStructure);
    rows.mockResolvedValue({
      schema: "public",
      relation: "orders",
      kind: "table",
      columns: [],
      rows: [],
      offset: 0,
      limit: 50,
      hasMore: false,
      total: null,
      ordering: { mode: "primary_key", stable: true, tieBreakerColumns: ["id"] },
      sort: [],
      searchColumns: [],
      editing: {
        editable: true,
        reason: null,
        primaryKeyColumns: ["id"],
        updateColumns: [],
        insertColumns: ["id"],
      },
    });
  });

  it("shows the connection prompt when disconnected", () => {
    renderWithClient(
      <ExplorerPanel
        connection={{ ...connection, status: "disconnected" }}
        selection={{ database: null, schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(screen.getByText("Database explorer")).toBeTruthy();
    expect(databases).not.toHaveBeenCalled();
  });

  it("shows a database overview with real metadata and selects schemas", async () => {
    const onSelect = vi.fn();

    renderWithClient(
      <ExplorerPanel
        connection={connection}
        selection={{ database: "app", schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByText("Loading database overview…")).toBeTruthy();
    expect(await screen.findByText("UTF8")).toBeTruthy();
    expect(screen.getByText("en_US.UTF-8")).toBeTruthy();
    expect(screen.getByText("8.0 KB")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: /public/ }));

    expect(onSelect).toHaveBeenCalledWith({ database: "app", schema: "public", relation: null });
  });

  it("shows schema relations with estimated rows", async () => {
    const onSelect = vi.fn();

    renderWithClient(
      <ExplorerPanel
        connection={connection}
        selection={{ database: "app", schema: "public", relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={onSelect}
      />,
    );

    expect(await screen.findByText("~1,234")).toBeTruthy();
    expect(screen.getByText("Table")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^orders/ }));

    expect(onSelect).toHaveBeenCalledWith({
      database: "app",
      schema: "public",
      relation: "orders",
    });
  });

  it("opens the data tab first and loads structure only on demand", async () => {
    renderWithClient(
      <ExplorerPanel
        connection={connection}
        selection={{ database: "app", schema: "public", relation: "orders" }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByText("This relation has no records.")).toBeTruthy();
    expect(rows).toHaveBeenCalledWith(
      connection.id,
      "app",
      "public",
      "orders",
      expect.objectContaining({ offset: 0, limit: 50 }),
      expect.anything(),
    );
    expect(structure).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "Structure" }));

    expect(await screen.findByText("public.orders")).toBeTruthy();
    expect(structure).toHaveBeenCalledWith(
      connection.id,
      "app",
      "public",
      "orders",
      expect.anything(),
    );
  });

  it("shows a sanitized error state when metadata fails", async () => {
    schemas.mockRejectedValueOnce(new Error("The connected user cannot read this metadata."));

    renderWithClient(
      <ExplorerPanel
        connection={connection}
        selection={{ database: "app", schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("The connected user cannot read this metadata."),
    );
  });

  it("uses a separate cache entry per connection", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = renderWithClient(
      <ExplorerPanel
        connection={connection}
        selection={{ database: "app", schema: null, relation: null }}
        includeSystem={false}
        onToggleSystemSchemas={() => undefined}
        onSelect={() => undefined}
      />,
      client,
    );

    await waitFor(() => expect(databases).toHaveBeenCalledTimes(1));

    rerender(
      <QueryClientProvider client={client}>
        <ExplorerPanel
          connection={{ ...connection, id: "22222222-2222-4222-8222-222222222222", name: "Other" }}
          selection={{ database: "app", schema: null, relation: null }}
          includeSystem={false}
          onToggleSystemSchemas={() => undefined}
          onSelect={() => undefined}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(databases).toHaveBeenCalledTimes(2));
    expect(databases.mock.calls[1]?.[0]).toBe("22222222-2222-4222-8222-222222222222");
  });
});
