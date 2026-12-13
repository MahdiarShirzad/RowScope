import type { DataRowsResponse, RelationColumn } from "@rowscope/shared-types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchRows } from "@/lib/data-api";
import { dataKeys } from "@/lib/data";

import { DataBrowser } from "./data-browser";

vi.mock("@/lib/data-api", () => ({
  fetchRows: vi.fn(),
}));

const rowsRequest = vi.mocked(fetchRows);

function column(
  overrides: Partial<RelationColumn> & Pick<RelationColumn, "name" | "typeName">,
): RelationColumn {
  return {
    ordinalPosition: 1,
    dataType: overrides.typeName,
    underlyingType: overrides.typeName,
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: true,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: false,
    ...overrides,
  };
}

const columns: RelationColumn[] = [
  column({ name: "id", typeName: "int8", dataType: "bigint", isPrimaryKey: true, nullable: false }),
  column({ name: "name", typeName: "text", dataType: "text" }),
  column({ name: "active", typeName: "bool", dataType: "boolean" }),
  column({ name: "payload", typeName: "jsonb", dataType: "jsonb" }),
  column({ name: "tags", typeName: "_text", dataType: "text[]", isArray: true }),
  column({ name: "photo", typeName: "bytea", dataType: "bytea" }),
];

function response(overrides: Partial<DataRowsResponse> = {}): DataRowsResponse {
  return {
    schema: "public",
    relation: "widgets",
    kind: "table",
    columns,
    rows: [
      {
        values: {
          id: "9007199254740993",
          name: "Alice",
          active: true,
          payload: '{"level":3}',
          tags: ["alpha", "beta"],
          photo: { $type: "bytea", byteLength: 12, previewBase64: "AAEC" },
        },
        version: "100",
      },
      {
        values: {
          id: "2",
          name: null,
          active: false,
          payload: "{}",
          tags: [],
          photo: null,
        },
        version: "101",
      },
    ],
    offset: 0,
    limit: 50,
    hasMore: true,
    total: { mode: "estimated", value: 1000 },
    ordering: { mode: "primary_key", stable: true, tieBreakerColumns: ["id"] },
    sort: [],
    searchColumns: [],
    editing: {
      editable: true,
      reason: null,
      primaryKeyColumns: ["id"],
      updateColumns: ["name", "active", "payload", "tags", "photo"],
      insertColumns: ["id", "name", "active", "payload", "tags"],
    },
    ...overrides,
  };
}

function renderBrowser(
  node: ReactNode = (
    <DataBrowser connectionId="connection-1" database="app" schema="public" relation="widgets" />
  ),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function lastRequest() {
  return rowsRequest.mock.calls.at(-1)?.[4];
}

describe("DataBrowser", () => {
  beforeEach(() => {
    rowsRequest.mockReset();
    rowsRequest.mockResolvedValue(response());
  });

  it("renders server rows with type-aware summaries and a distinct NULL", async () => {
    renderBrowser();

    expect(await screen.findByText("9007199254740993")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getAllByText("NULL").length).toBeGreaterThan(0);
    expect(screen.getByText("12 B")).toBeTruthy();
    expect(screen.getByText("2 items")).toBeTruthy();
    expect(screen.getByText("[]")).toBeTruthy();
    expect(screen.getByText("{1}")).toBeTruthy();
    expect(screen.getByText("~1000 rows (estimated)")).toBeTruthy();
    expect(rowsRequest).toHaveBeenCalledWith(
      "connection-1",
      "app",
      "public",
      "widgets",
      expect.objectContaining({ offset: 0, limit: 50, count: "estimate" }),
      expect.anything(),
    );
  });

  it("shows a loading state", () => {
    rowsRequest.mockReturnValue(new Promise(() => undefined));

    renderBrowser();

    expect(screen.getByRole("status").textContent).toContain("Loading records");
  });

  it("shows an empty state when PostgreSQL returns no rows", async () => {
    rowsRequest.mockResolvedValue(response({ rows: [], hasMore: false }));

    renderBrowser();

    expect(await screen.findByText("This relation has no records.")).toBeTruthy();
  });

  it("shows an error with a retry action", async () => {
    rowsRequest.mockRejectedValueOnce(new Error("The relation does not exist."));

    renderBrowser();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The relation does not exist.",
    );
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("sorts on header click and adds a second sort with shift", async () => {
    renderBrowser();

    await screen.findByText("Alice");
    fireEvent.click(screen.getByRole("button", { name: /name/ }));

    await waitFor(() =>
      expect(lastRequest()?.sort).toEqual([{ column: "name", direction: "asc" }]),
    );

    fireEvent.click(screen.getByRole("button", { name: /name/ }));

    await waitFor(() =>
      expect(lastRequest()?.sort).toEqual([{ column: "name", direction: "desc" }]),
    );

    fireEvent.click(screen.getByRole("button", { name: /active/ }), { shiftKey: true });

    await waitFor(() =>
      expect(lastRequest()?.sort).toEqual([
        { column: "name", direction: "desc" },
        { column: "active", direction: "asc" },
      ]),
    );
  });

  it("pages with bounded page sizes and requests an exact count on demand", async () => {
    rowsRequest.mockResolvedValue(
      response({ total: { mode: "exact", value: 120 }, hasMore: true }),
    );

    renderBrowser();

    await screen.findByText("Page 1 of 3");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastRequest()?.offset).toBe(50));
    expect(await screen.findByText("Page 2 of 3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Last" }));
    await waitFor(() => expect(lastRequest()?.offset).toBe(100));

    fireEvent.change(screen.getByLabelText("Page size"), { target: { value: "100" } });
    await waitFor(() =>
      expect(lastRequest()).toEqual(
        expect.objectContaining({ offset: 0, limit: 100, count: "estimate" }),
      ),
    );
  });

  it("marks estimated totals and can request an exact count", async () => {
    renderBrowser();

    await screen.findByText("~1000 rows (estimated)");
    fireEvent.click(screen.getByRole("button", { name: "Count exactly" }));

    await waitFor(() => expect(lastRequest()?.count).toBe("exact"));
  });

  it("filters with a structured column, operator, and value", async () => {
    renderBrowser();

    await screen.findByText("Alice");
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.change(screen.getByLabelText("Filter 1 value"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() =>
      expect(lastRequest()).toEqual(
        expect.objectContaining({
          offset: 0,
          filters: [{ column: "id", operator: "eq", value: "42" }],
          filterMatch: "all",
        }),
      ),
    );
  });

  it("debounces search before it reaches the API", async () => {
    renderBrowser();

    await screen.findByText("Alice");
    expect(rowsRequest).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "ali" } });

    expect(lastRequest()?.search).toBeUndefined();

    await waitFor(() => expect(lastRequest()?.search).toBe("ali"), { timeout: 2000 });
  });

  it("hides columns from the request and restores them", async () => {
    renderBrowser();

    await screen.findByText("Alice");
    fireEvent.click(screen.getByLabelText("Show column active"));

    await waitFor(() => expect(lastRequest()?.columns).not.toContain("active"));

    fireEvent.click(screen.getByRole("button", { name: "Show all columns" }));

    await waitFor(() => expect(lastRequest()?.columns).toBeUndefined());
  });

  it("opens a read-only row inspector with full values", async () => {
    renderBrowser();

    fireEvent.click(await screen.findByText("Alice"));

    const inspector = screen.getByRole("complementary", { name: "Row 1 inspector" });

    expect(within(inspector).getByText("Row 1")).toBeTruthy();
    expect(within(inspector).getByText('{"level":3}')).toBeTruthy();
    expect(within(inspector).getByText("9007199254740993")).toBeTruthy();

    fireEvent.click(within(inspector).getByRole("button", { name: "Close row inspector" }));

    expect(screen.queryByRole("complementary", { name: "Row 1 inspector" })).toBeNull();
  });

  it("does not show rows from another relation while it loads", async () => {
    const pending = new Promise<DataRowsResponse>(() => undefined);
    const { rerender } = renderBrowser();

    await screen.findByText("Alice");

    rowsRequest.mockReturnValueOnce(pending);
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DataBrowser
          connectionId="connection-1"
          database="app"
          schema="public"
          relation="other_widgets"
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading records");
    expect(lastRequest()?.offset).toBe(0);
    expect(rowsRequest.mock.calls.at(-1)?.[3]).toBe("other_widgets");
  });

  it("keys row queries by connection and every browsing parameter", () => {
    const key = dataKeys.rows("connection-1", "app", "public", "widgets", {
      offset: 50,
      limit: 50,
      search: "ali",
      count: "exact",
    });

    expect(JSON.stringify(key)).toContain("connection-1");
    expect(JSON.stringify(key)).toContain("ali");
    expect(JSON.stringify(key)).toContain("offset");
  });
});
