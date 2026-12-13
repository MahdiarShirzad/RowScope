import type {
  DataMutationResponse,
  DataRowsResponse,
  RelationColumn,
} from "@rowscope/shared-types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchRows } from "@/lib/data-api";
import { deleteRecord, insertRecord, updateRecord } from "@/lib/mutation-api";

import { DataBrowser } from "./data-browser";

vi.mock("@/lib/data-api", () => ({ fetchRows: vi.fn() }));
vi.mock("@/lib/mutation-api", () => ({
  insertRecord: vi.fn(),
  updateRecord: vi.fn(),
  deleteRecord: vi.fn(),
}));

const rowsRequest = vi.mocked(fetchRows);
const insertRequest = vi.mocked(insertRecord);
const updateRequest = vi.mocked(updateRecord);
const deleteRequest = vi.mocked(deleteRecord);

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
  column({
    name: "id",
    typeName: "int8",
    dataType: "bigint",
    isPrimaryKey: true,
    nullable: false,
    isIdentity: true,
    identityGeneration: "always",
  }),
  column({ name: "name", typeName: "text", dataType: "text" }),
  column({
    name: "amount",
    typeName: "numeric",
    dataType: "numeric(30,10)",
    nullable: true,
  }),
  column({
    name: "active",
    typeName: "bool",
    dataType: "boolean",
    nullable: false,
    defaultValue: "false",
  }),
  column({ name: "payload", typeName: "jsonb", dataType: "jsonb" }),
  column({
    name: "tags",
    typeName: "_text",
    dataType: "text[]",
    isArray: true,
    nullable: false,
    defaultValue: "{}",
  }),
  column({
    name: "created_at",
    typeName: "timestamptz",
    dataType: "timestamp with time zone",
    nullable: false,
    defaultValue: "now()",
  }),
  column({
    name: "total",
    typeName: "numeric",
    dataType: "numeric",
    isGenerated: true,
    defaultValue: null,
  }),
  column({ name: "photo", typeName: "bytea", dataType: "bytea" }),
];

const row = {
  values: {
    id: "1",
    name: "Alice",
    amount: "12345678901234567890.1234",
    active: true,
    payload: '{"level":3}',
    tags: ["alpha"],
    created_at: "2026-01-02 03:04:05+00",
    total: "10",
    photo: null,
  },
  version: "100",
};

function response(overrides: Partial<DataRowsResponse> = {}): DataRowsResponse {
  return {
    schema: "public",
    relation: "widgets",
    kind: "table",
    columns,
    rows: [row],
    offset: 0,
    limit: 50,
    hasMore: false,
    total: { mode: "exact", value: 1 },
    ordering: { mode: "primary_key", stable: true, tieBreakerColumns: ["id"] },
    sort: [],
    searchColumns: [],
    editing: {
      editable: true,
      reason: null,
      primaryKeyColumns: ["id"],
      updateColumns: ["name", "amount", "active", "payload", "tags"],
      insertColumns: ["name", "amount", "active", "payload", "tags"],
    },
    ...overrides,
  };
}

function saved(rowValue = row): DataMutationResponse {
  return { row: rowValue, editing: response().editing };
}

function renderBrowser(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <DataBrowser connectionId="connection-1" database="app" schema="public" relation="widgets" />
    </QueryClientProvider>,
  );
}

async function openEditor() {
  fireEvent.click(await screen.findByRole("button", { name: "Edit row 1" }));

  return screen.getByRole("dialog", { name: "Edit row 1" });
}

describe("DataBrowser record editor", () => {
  beforeEach(() => {
    rowsRequest.mockReset();
    insertRequest.mockReset();
    updateRequest.mockReset();
    deleteRequest.mockReset();
    rowsRequest.mockResolvedValue(response());
    insertRequest.mockResolvedValue(saved());
    updateRequest.mockResolvedValue(saved());
    deleteRequest.mockResolvedValue({ deleted: true });
  });

  it("shows edit, delete, and inspect actions only for editable relations", async () => {
    renderBrowser();

    expect(screen.queryByRole("button", { name: "Edit row 1" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Edit row 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete row 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inspect row 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add record/ })).toBeTruthy();
    expect(screen.getByText("Editable")).toBeTruthy();
  });

  it("explains why a read-only relation cannot be edited", async () => {
    rowsRequest.mockResolvedValue(
      response({
        rows: [{ values: { ...row.values, photo: null }, version: null }],
        editing: {
          editable: false,
          reason: "Views and materialized views are read-only.",
          primaryKeyColumns: [],
          updateColumns: [],
          insertColumns: [],
        },
      }),
    );

    renderBrowser();

    expect(await screen.findByText("Views and materialized views are read-only.")).toBeTruthy();
    expect(screen.getByText("Read-only")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit row 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Add record/ })).toBeNull();
    expect(screen.getByText("Alice")).toBeTruthy();
  });

  it("edits a changed column with the row version and primary key", async () => {
    renderBrowser();
    const editor = await openEditor();

    expect(within(editor).getByText("Primary key — immutable")).toBeTruthy();
    expect(within(editor).getByText("Generated by PostgreSQL")).toBeTruthy();
    expect(within(editor).getByText("1")).toBeTruthy();

    fireEvent.change(within(editor).getByLabelText("name value"), {
      target: { value: "Bob" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(updateRequest).toHaveBeenCalledWith("connection-1", "app", "public", "widgets", {
        primaryKey: { id: "1" },
        changes: { name: "Bob" },
        expectedVersion: "100",
      }),
    );
    expect(await screen.findByText("Record saved.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Edit row 1" })).toBeNull();
    await waitFor(() => expect(rowsRequest.mock.calls.length).toBeGreaterThan(1));
  });

  it("sends explicit NULL and keeps an empty string distinct", async () => {
    renderBrowser();
    let editor = await openEditor();

    fireEvent.click(within(editor).getByRole("button", { name: "Set name to NULL" }));
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(updateRequest).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ changes: { name: null } }),
      ),
    );

    editor = await openEditor();
    fireEvent.change(within(editor).getByLabelText("name value"), { target: { value: "" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(updateRequest).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ changes: { name: "" } }),
      ),
    );
  });

  it("keeps bigint and numeric values as exact text", async () => {
    renderBrowser();
    const editor = await openEditor();

    fireEvent.change(within(editor).getByLabelText("amount value"), {
      target: { value: "99999999999999999999.0000000001" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(updateRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.any(String),
        expect.objectContaining({
          changes: { amount: "99999999999999999999.0000000001" },
        }),
      ),
    );
  });

  it("inserts only provided columns and leaves defaults to PostgreSQL", async () => {
    renderBrowser();
    fireEvent.click(await screen.findByRole("button", { name: /Add record/ }));

    const editor = screen.getByRole("dialog", { name: "Add record" });

    expect(within(editor).getByText("Primary key — immutable")).toBeTruthy();
    expect(within(editor).getByText("Generated by PostgreSQL")).toBeTruthy();
    expect(
      (within(editor).getByLabelText("Use default for active") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (within(editor).getByLabelText("Use default for tags") as HTMLInputElement).checked,
    ).toBe(true);

    fireEvent.click(within(editor).getByLabelText("Include name"));
    fireEvent.change(within(editor).getByLabelText("name value"), {
      target: { value: "New record" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(insertRequest).toHaveBeenCalledWith("connection-1", "app", "public", "widgets", {
        name: "New record",
      }),
    );
    expect(await screen.findByText("Record inserted.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Add record" })).toBeNull();
  });

  it("validates JSON and arrays before sending", async () => {
    renderBrowser();
    fireEvent.click(await screen.findByRole("button", { name: /Add record/ }));
    const editor = screen.getByRole("dialog", { name: "Add record" });

    fireEvent.click(within(editor).getByLabelText("Include payload"));
    fireEvent.change(within(editor).getByLabelText("payload value"), {
      target: { value: "{bad json" },
    });
    fireEvent.click(within(editor).getByLabelText("Use default for tags"));
    fireEvent.change(within(editor).getByLabelText("tags value"), {
      target: { value: "not json" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    expect(await within(editor).findByText("This is not valid JSON.")).toBeTruthy();
    expect(within(editor).getByText("This is not valid JSON for an array.")).toBeTruthy();
    expect(insertRequest).not.toHaveBeenCalled();
  });

  it("warns before discarding unsaved changes", async () => {
    renderBrowser();
    const editor = await openEditor();

    fireEvent.change(within(editor).getByLabelText("name value"), {
      target: { value: "Changed" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Cancel" }));

    expect(within(editor).getByText("Discard unsaved changes?")).toBeTruthy();
    fireEvent.click(within(editor).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("dialog", { name: "Edit row 1" })).toBeTruthy();

    fireEvent.click(within(editor).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(editor).getByRole("button", { name: "Discard changes" }));

    expect(screen.queryByRole("dialog", { name: "Edit row 1" })).toBeNull();
    expect(updateRequest).not.toHaveBeenCalled();
  });

  it("asks for explicit confirmation before deleting and shows the primary key", async () => {
    renderBrowser();

    fireEvent.click(await screen.findByRole("button", { name: "Delete row 1" }));

    const dialog = screen.getByRole("dialog", { name: "Delete record" });

    expect(
      within(dialog).getByText(/deletes the record from the PostgreSQL database/),
    ).toBeTruthy();
    expect(within(dialog).getByText("id")).toBeTruthy();
    expect(within(dialog).getByText("1")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete record" }));

    await waitFor(() =>
      expect(deleteRequest).toHaveBeenCalledWith("connection-1", "app", "public", "widgets", {
        primaryKey: { id: "1" },
        expectedVersion: "100",
      }),
    );
    expect(await screen.findByText("Record deleted.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Delete record" })).toBeNull();
  });

  it("keeps the editor open and shows a conflict message", async () => {
    updateRequest.mockRejectedValue(
      new Error("This record changed since it was loaded. Refresh the records and try again."),
    );

    renderBrowser();
    const editor = await openEditor();

    fireEvent.change(within(editor).getByLabelText("name value"), {
      target: { value: "Changed" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    expect(await within(editor).findByText(/This record changed since it was loaded/)).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit row 1" })).toBeTruthy();
  });

  it("shows a saving state and prevents a double submit", async () => {
    let resolveSave: (value: DataMutationResponse) => void = () => undefined;
    updateRequest.mockReturnValue(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );

    renderBrowser();
    const editor = await openEditor();

    fireEvent.change(within(editor).getByLabelText("name value"), {
      target: { value: "Slow" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "Save record" }));

    const saving = await within(editor).findByRole("button", { name: "Saving…" });

    expect((saving as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saving);
    expect(updateRequest).toHaveBeenCalledTimes(1);

    resolveSave(saved());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit row 1" })).toBeNull());
  });
});
