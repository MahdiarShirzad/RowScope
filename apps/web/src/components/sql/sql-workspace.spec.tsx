import type { SqlExecutionResponse, SqlHistoryEntry } from "@rowscope/shared-types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelSql, clearQueryHistory, executeSql, fetchQueryHistory } from "@/lib/sql-api";

import { SqlWorkspace } from "./sql-workspace";

const editorState = vi.hoisted(() => ({ selection: "" }));

vi.mock("next/dynamic", async () => {
  const React = await import("react");

  return {
    default: () =>
      function MockEditor(props: {
        value: string;
        onChange: (sql: string, selection: string) => void;
        onRun: () => void;
      }) {
        return React.createElement("textarea", {
          "aria-label": "SQL editor",
          value: props.value,
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
            props.onChange(event.target.value, editorState.selection),
          onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              props.onRun();
            }
          },
        });
      },
  };
});

vi.mock("@/lib/sql-api", () => ({
  executeSql: vi.fn(),
  cancelSql: vi.fn(),
  fetchQueryHistory: vi.fn(),
  clearQueryHistory: vi.fn(),
}));

const execute = vi.mocked(executeSql);
const cancel = vi.mocked(cancelSql);
const history = vi.mocked(fetchQueryHistory);
const clearHistory = vi.mocked(clearQueryHistory);

function response(overrides: Partial<SqlExecutionResponse> = {}): SqlExecutionResponse {
  return {
    executionId: "22222222-2222-4222-8222-222222222222",
    database: "app",
    status: "success",
    results: [
      {
        command: "SELECT",
        columns: [
          { name: "id", dataType: "bigint", dataTypeId: 20 },
          { name: "label", dataType: "text", dataTypeId: 25 },
        ],
        rows: [["9007199254740993", "one"]],
        returnedRows: 1,
        affectedRows: 1,
        truncated: false,
      },
    ],
    returnedRows: 1,
    truncated: false,
    durationMs: 12,
    transactionRolledBack: false,
    ...overrides,
  };
}

function historyEntry(overrides: Partial<SqlHistoryEntry> = {}): SqlHistoryEntry {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    connectionId: "11111111-1111-4111-8111-111111111111",
    connectionName: "Local",
    database: "app",
    sql: "SELECT * FROM users",
    status: "success",
    durationMs: 8,
    rowCount: 3,
    errorMessage: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function renderWorkspace(
  node: ReactNode = (
    <SqlWorkspace
      connectionId="11111111-1111-4111-8111-111111111111"
      connectionName="Local"
      database="app"
      onClose={() => undefined}
    />
  ),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("SqlWorkspace", () => {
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
    editorState.selection = "";
    execute.mockReset();
    cancel.mockReset();
    history.mockReset();
    clearHistory.mockReset();
    execute.mockResolvedValue(response());
    cancel.mockResolvedValue({ cancelled: true });
    history.mockResolvedValue([]);
    clearHistory.mockResolvedValue({ deleted: 0 });
  });

  it("runs the whole editor and shows typed results", async () => {
    renderWorkspace();
    const editor = screen.getByLabelText("SQL editor");

    fireEvent.change(editor, { target: { value: "SELECT id, label FROM widgets" } });
    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));

    await waitFor(() =>
      expect(execute).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "app", {
        executionId: expect.any(String),
        sql: "SELECT id, label FROM widgets",
      }),
    );
    expect(await screen.findByText("one")).toBeTruthy();
    expect(screen.getByText("9007199254740993")).toBeTruthy();
    expect(screen.getByText("Success")).toBeTruthy();
    expect(screen.getByText("12 ms")).toBeTruthy();
  });

  it("runs only the selected SQL", async () => {
    editorState.selection = "SELECT 2";
    renderWorkspace();

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT 1;\nSELECT 2;" },
    });
    expect(screen.getByRole("button", { name: "Run SQL" }).textContent).toContain("Run selection");

    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));

    await waitFor(() =>
      expect(execute).toHaveBeenCalledWith(
        expect.any(String),
        "app",
        expect.objectContaining({ sql: "SELECT 2" }),
      ),
    );
  });

  it("keeps content and results in separate tabs and renames a tab", async () => {
    renderWorkspace();
    const editor = screen.getByLabelText("SQL editor");

    fireEvent.change(editor, { target: { value: "SELECT 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));
    expect(await screen.findByText("one")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "New query tab" }));
    expect(screen.getByLabelText("SQL editor")).toHaveProperty("value", "");

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT 2" },
    });
    const tabs = screen.getAllByRole("tab");
    fireEvent.click(tabs[0]!);
    expect(screen.getByLabelText("SQL editor")).toHaveProperty("value", "SELECT 1");

    fireEvent.doubleClick(screen.getAllByRole("tab")[1]!);
    const rename = screen.getByLabelText(/Rename Query \d+/);

    fireEvent.change(rename, { target: { value: "Lookup users" } });
    fireEvent.keyDown(rename, { key: "Enter" });

    expect(screen.getAllByRole("tab")[1]?.textContent).toContain("Lookup users");
  });

  it("warns before closing a dirty tab and keeps the tab on request", async () => {
    renderWorkspace();

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT changed" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Close Query \d+/ }));

    const dialog = screen.getByRole("dialog", { name: /^Close Query \d+\?/ });

    expect(within(dialog).getByText(/not saved/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep tab" }));

    expect(screen.queryByRole("dialog", { name: /^Close Query \d+\?/ })).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("warns before closing the workspace with unsaved SQL", () => {
    const onClose = vi.fn();

    renderWorkspace(
      <SqlWorkspace
        connectionId="11111111-1111-4111-8111-111111111111"
        connectionName="Local"
        database="app"
        onClose={onClose}
      />,
    );

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT 1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Close SQL workspace" }));

    const dialog = screen.getByRole("dialog", { name: "Close SQL Workspace?" });

    expect(within(dialog).getByText(/unsaved SQL/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close workspace" }));

    expect(onClose).toHaveBeenCalled();
  });

  it("sends a cancel request for the active execution", async () => {
    let finish: (value: SqlExecutionResponse) => void = () => undefined;
    execute.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWorkspace();

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT pg_sleep(30)" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));

    const cancelButton = await screen.findByRole("button", { name: "Cancel SQL" });

    await waitFor(() => expect((cancelButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(cancelButton);

    await waitFor(() =>
      expect(cancel).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
        "app",
        expect.any(String),
      ),
    );

    finish(response({ status: "cancelled", results: [], returnedRows: 0 }));
    expect(await screen.findByText("Cancelled")).toBeTruthy();
  });

  it("loads history SQL into the active tab and clears history after confirmation", async () => {
    history.mockResolvedValue([historyEntry()]);
    clearHistory.mockResolvedValue({ deleted: 1 });
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "History" }));

    expect(await screen.findByText("SELECT * FROM users")).toBeTruthy();
    fireEvent.click(screen.getByTitle("SELECT * FROM users"));

    expect(screen.getByLabelText("SQL editor")).toHaveProperty("value", "SELECT * FROM users");

    fireEvent.click(screen.getByRole("button", { name: "Clear history" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear history" }));

    await waitFor(() =>
      expect(clearHistory).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "app"),
    );
  });

  it("shows SQL errors with SQLSTATE and position", async () => {
    const { ApiRequestError } = await import("@/lib/api");

    execute.mockRejectedValue(
      new ApiRequestError("PostgreSQL reported a syntax error.", 400, "42601", 8),
    );
    renderWorkspace();

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));

    const alert = await screen.findByRole("alert");

    expect(alert.textContent).toContain("syntax error");
    expect(alert.textContent).toContain("SQLSTATE 42601");
    expect(alert.textContent).toContain("line 1, column 8");
  });

  it("copies rows and hides result columns", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderWorkspace();

    fireEvent.change(screen.getByLabelText("SQL editor"), {
      target: { value: "SELECT id, label FROM widgets" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));
    await screen.findByText("one");

    fireEvent.click(screen.getByRole("button", { name: "Copy row 1" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("9007199254740993\tone"));

    fireEvent.click(screen.getByLabelText("Show SQL column label"));

    expect(screen.queryByText("one")).toBeNull();
  });
});
