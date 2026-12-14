import type {
  ForeignKeyInfo,
  RelationColumn,
  RelationStructure,
  RelationSummary,
  SavedVisualQuery,
  VisualQueryDefinition,
} from "@rowscope/shared-types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSavedVisualQuery,
  deleteSavedVisualQuery,
  duplicateSavedVisualQuery,
  executeVisualQuery,
  fetchSavedVisualQueries,
  updateSavedVisualQuery,
} from "@/lib/builder-api";
import { fetchRelationStructure, fetchRelations, fetchSchemas } from "@/lib/explorer-api";
import { cancelSql } from "@/lib/sql-api";

import { QueryBuilderWorkspace } from "./query-builder-workspace";

vi.mock("@/lib/explorer-api", () => ({
  fetchSchemas: vi.fn(),
  fetchRelations: vi.fn(),
  fetchRelationStructure: vi.fn(),
}));

vi.mock("@/lib/builder-api", () => ({
  fetchSavedVisualQueries: vi.fn(),
  createSavedVisualQuery: vi.fn(),
  updateSavedVisualQuery: vi.fn(),
  duplicateSavedVisualQuery: vi.fn(),
  deleteSavedVisualQuery: vi.fn(),
  executeVisualQuery: vi.fn(),
}));

vi.mock("@/lib/sql-api", () => ({
  cancelSql: vi.fn(),
}));

const connectionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const customersId = "11111111-1111-4111-8111-111111111111";
const ordersId = "22222222-2222-4222-8222-222222222222";

function column(name: string, dataType = "text", primaryKey = false): RelationColumn {
  return {
    name,
    ordinalPosition: 1,
    dataType,
    underlyingType: dataType,
    typeName: dataType,
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: !primaryKey,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: primaryKey,
  };
}

const foreignKey: ForeignKeyInfo = {
  name: "fk_orders_customer",
  sourceSchema: "public",
  sourceRelation: "orders",
  sourceColumns: ["customer_id"],
  referencedSchema: "public",
  referencedRelation: "customers",
  referencedColumns: ["id"],
  onUpdate: "no_action",
  onDelete: "no_action",
  matchType: "simple",
  deferrable: false,
  initiallyDeferred: false,
  definition: "FOREIGN KEY (customer_id) REFERENCES customers (id)",
};

function table(name: string, columns: RelationColumn[], foreignKeys: ForeignKeyInfo[] = []) {
  return {
    schema: "public",
    name,
    kind: "table" as const,
    owner: "postgres",
    estimatedRows: 5,
    totalSizeBytes: 8192,
    comment: null,
    viewDefinition: null,
    columns,
    primaryKey: { name: `${name}_pkey`, columns: ["id"] },
    foreignKeys,
    indexes: [],
    constraints: [],
  } satisfies RelationStructure;
}

const customers = table("customers", [column("id", "integer", true), column("name")]);
const orders = table(
  "orders",
  [column("id", "integer", true), column("customer_id", "integer"), column("total", "numeric")],
  [foreignKey],
);

function summary(name: string): RelationSummary {
  return {
    schema: "public",
    name,
    kind: "table",
    owner: "postgres",
    estimatedRows: 5,
    totalSizeBytes: 8192,
  };
}

function savedDefinition(): VisualQueryDefinition {
  return {
    version: 1,
    sources: [
      {
        id: customersId,
        schema: "public",
        relation: "customers",
        alias: "c",
        position: { x: 520, y: 280 },
      },
      {
        id: ordersId,
        schema: "public",
        relation: "orders",
        alias: "o",
        position: { x: 880, y: 280 },
      },
    ],
    select: [
      {
        kind: "column",
        id: "33333333-3333-4333-8333-333333333333",
        column: { sourceId: customersId, column: "id" },
        alias: null,
      },
      {
        kind: "column",
        id: "44444444-4444-4444-8444-444444444444",
        column: { sourceId: ordersId, column: "total" },
        alias: "order_total",
      },
    ],
    joins: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        type: "left",
        leftSourceId: customersId,
        rightSourceId: ordersId,
        conditions: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            left: { sourceId: customersId, column: "id" },
            right: { sourceId: ordersId, column: "customer_id" },
            operator: "eq",
          },
        ],
      },
    ],
    where: {
      kind: "group",
      id: "77777777-7777-4777-8777-777777777777",
      combinator: "and",
      children: [],
    },
    groupBy: [],
    having: [],
    orderBy: [],
    limit: null,
    offset: null,
  };
}

function savedQuery(): SavedVisualQuery {
  return {
    id: "88888888-8888-4888-8888-888888888888",
    connectionId,
    database: "app",
    name: "Customer report",
    definition: savedDefinition(),
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  };
}

const schemas = vi.mocked(fetchSchemas);
const relations = vi.mocked(fetchRelations);
const structure = vi.mocked(fetchRelationStructure);
const execute = vi.mocked(executeVisualQuery);
const createSaved = vi.mocked(createSavedVisualQuery);
const updateSaved = vi.mocked(updateSavedVisualQuery);
const savedList = vi.mocked(fetchSavedVisualQueries);
const cancel = vi.mocked(cancelSql);
const duplicateSaved = vi.mocked(duplicateSavedVisualQuery);
const deleteSaved = vi.mocked(deleteSavedVisualQuery);

function renderWorkspace(onClose = vi.fn(), onOpenSql = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return {
    onClose,
    onOpenSql,
    ...render(
      (
        <QueryClientProvider client={client}>
          <QueryBuilderWorkspace
            connectionId={connectionId}
            connectionName="Local"
            database="app"
            initialSchema="public"
            onClose={onClose}
            onOpenSql={onOpenSql}
          />
        </QueryClientProvider>
      ) as ReactNode,
    ),
  };
}

async function addTable(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Add table ${name}` }));
  await screen.findByRole("group", { name: `Table public.${name}` });
}

describe("QueryBuilderWorkspace", () => {
  beforeAll(() => {
    const prototype = window.HTMLDialogElement.prototype;

    if (typeof prototype.showModal !== "function") {
      prototype.showModal = function showModal() {
        this.open = true;
      };
    }

    if (typeof prototype.close !== "function") {
      prototype.close = function close() {
        this.open = false;
      };
    }
  });

  beforeEach(() => {
    schemas.mockReset();
    relations.mockReset();
    structure.mockReset();
    execute.mockReset();
    createSaved.mockReset();
    updateSaved.mockReset();
    savedList.mockReset();
    cancel.mockReset();
    duplicateSaved.mockReset();
    deleteSaved.mockReset();

    schemas.mockResolvedValue([
      { name: "public", owner: "postgres", isSystem: false, isUserSchema: true },
    ]);
    relations.mockResolvedValue([summary("customers"), summary("orders")]);
    structure.mockImplementation(async (_connection, _database, _schema, relation) => {
      if (relation === "customers") {
        return customers;
      }

      if (relation === "orders") {
        return orders;
      }

      throw new Error(`Unknown relation ${relation}`);
    });
    savedList.mockResolvedValue([]);
    execute.mockImplementation(async (_connection, _database, request) => ({
      sql: "SELECT 1",
      parameters: [],
      execution: {
        executionId: request.executionId,
        database: "app",
        status: "success",
        results: [
          {
            command: "SELECT",
            columns: [{ name: "name", dataType: "text", dataTypeId: 25 }],
            rows: [["Acme"]],
            returnedRows: 1,
            affectedRows: 1,
            truncated: false,
          },
        ],
        returnedRows: 1,
        truncated: false,
        durationMs: 4,
        transactionRolledBack: false,
      },
    }));
    createSaved.mockImplementation(async (_connection, input) => ({
      id: "99999999-9999-4999-8999-999999999999",
      connectionId,
      database: input.database,
      name: input.name,
      definition: input.definition,
      createdAt: "2026-01-03T00:00:00.000Z",
      updatedAt: "2026-01-03T00:00:00.000Z",
    }));
    updateSaved.mockImplementation(async (_connection, queryId, input) => ({
      id: queryId,
      connectionId,
      database: "app",
      name: input.name,
      definition: input.definition,
      createdAt: "2026-01-03T00:00:00.000Z",
      updatedAt: "2026-01-03T00:00:00.000Z",
    }));
    cancel.mockResolvedValue({ cancelled: true });
    duplicateSaved.mockResolvedValue({
      ...savedQuery(),
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Customer report (copy)",
    });
    deleteSaved.mockResolvedValue({ deleted: true });
  });

  it("builds a query visually, updates the preview, executes it, and saves it", async () => {
    renderWorkspace();

    expect(screen.getByText("Start with a table")).toBeTruthy();
    await addTable("customers");
    await addTable("orders");

    expect(screen.getByRole("alert").textContent).toContain("not joined");

    fireEvent.click(screen.getByRole("tab", { name: "Joins" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Add suggested join fk_orders_customer" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("builder-sql-preview").textContent).toContain(
        'INNER JOIN "public"."orders"',
      ),
    );

    fireEvent.click(screen.getByRole("tab", { name: "Filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Filter group add condition" }));
    const columnSelect = screen.getByLabelText(
      "Filter group condition 1 column",
    ) as HTMLSelectElement;
    const nameOption = Array.from(columnSelect.options).find(
      (option) => option.textContent === "customers.name",
    );

    expect(nameOption).toBeTruthy();
    fireEvent.change(columnSelect, { target: { value: nameOption!.value } });
    fireEvent.change(screen.getByLabelText("Filter group condition 1 value"), {
      target: { value: "Acme" },
    });

    await waitFor(() =>
      expect(screen.getByTestId("builder-sql-preview").textContent).toContain(
        '"customers"."name" = $1',
      ),
    );
    expect(screen.getByText("'Acme'")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Sort" }));
    fireEvent.click(screen.getByRole("button", { name: "Add sort" }));
    fireEvent.click(screen.getByLabelText("Limit rows"));
    fireEvent.change(screen.getByLabelText("Row limit"), { target: { value: "25" } });

    await waitFor(() =>
      expect(screen.getByTestId("builder-sql-preview").textContent).toContain("LIMIT 25"),
    );

    const preview = screen.getByTestId("builder-sql-preview").textContent ?? "";
    const openSql = screen.getByRole("button", {
      name: "Open generated SQL in SQL workspace",
    });

    fireEvent.click(openSql);
    expect(execute).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Run visual query" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(execute.mock.calls[0]?.[2].query.where.children).toHaveLength(1);
    expect(preview).toContain('"customers"."id"');

    fireEvent.change(screen.getByLabelText("Query name"), {
      target: { value: "Customer report" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save visual query" }));

    await waitFor(() => expect(createSaved).toHaveBeenCalledTimes(1));
    expect(createSaved.mock.calls[0]?.[1]).toMatchObject({
      name: "Customer report",
      database: "app",
    });
    expect(await screen.findByText("Query saved.")).toBeTruthy();
  });

  it("opens a saved query and restores canvas positions", async () => {
    savedList.mockResolvedValue([savedQuery()]);
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Saved queries" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Customer report" }));

    const node = await screen.findByTestId(`builder-node-${customersId}`);

    expect(node.style.transform).toContain("translate(520px, 280px)");
    expect(screen.getByLabelText("Query name")).toHaveProperty("value", "Customer report");
    expect(screen.getByTestId("builder-sql-preview").textContent).toContain(
      'LEFT JOIN "public"."orders"',
    );
    expect(screen.getByTestId("builder-sql-preview").textContent).toContain('"order_total"');
  });

  it("duplicates and deletes saved queries", async () => {
    savedList.mockResolvedValue([savedQuery()]);
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Saved queries" }));
    fireEvent.click(await screen.findByRole("button", { name: "Duplicate Customer report" }));
    await waitFor(() => expect(duplicateSaved).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Delete Customer report" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete Customer report" }));
    await waitFor(() => expect(deleteSaved).toHaveBeenCalled());
  });

  it("warns before closing with unsaved changes", async () => {
    const { onClose } = renderWorkspace();

    await addTable("customers");
    fireEvent.click(screen.getByRole("button", { name: "Close query builder" }));

    expect(screen.getByRole("dialog", { name: "Close Query Builder?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));

    expect(onClose).toHaveBeenCalled();
  });

  it("opens generated SQL in the SQL workspace with its parameter count", async () => {
    const { onOpenSql } = renderWorkspace();

    await addTable("customers");
    fireEvent.click(screen.getByRole("tab", { name: "Filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Filter group add condition" }));
    fireEvent.change(screen.getByLabelText("Filter group condition 1 value"), {
      target: { value: "5" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Open generated SQL in SQL workspace" }));

    expect(onOpenSql).toHaveBeenCalledWith(expect.stringContaining("$1"), 1);
  });
});
