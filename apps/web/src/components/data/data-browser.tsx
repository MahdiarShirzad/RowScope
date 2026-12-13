"use client";

import type {
  DataCellValue,
  DataCountMode,
  DataFilter,
  DataFilterMode,
  DataRowsResponse,
  DataRow,
  DataSort,
  RelationColumn,
} from "@rowscope/shared-types";
import { supportsTextSearch, columnCategory } from "@rowscope/shared-types";
import { Badge } from "@rowscope/ui/components/badge";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Select } from "@rowscope/ui/components/select";
import { cn } from "@rowscope/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Filter,
  Loader2,
  LockKeyhole,
  Maximize2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState } from "react";

import { fetchRows, type RowsRequest } from "@/lib/data-api";
import { dataKeys, toggleSort, useDebouncedValue } from "@/lib/data";

import { CellValue } from "./cell-value";
import { DeleteRecordDialog } from "./delete-record-dialog";
import { FilterPanel } from "./filter-panel";
import { RecordEditor } from "./record-editor";
import { RowInspector } from "./row-inspector";

const PAGE_SIZES = [25, 50, 100, 200];
const SEARCH_DEBOUNCE_MS = 350;

function countSummary(data: DataRowsResponse, onCountExactly: () => void) {
  if (data.total === null) {
    return (
      <span className="flex items-center gap-1.5">
        <span>Count not loaded</span>
        <Button type="button" variant="ghost" size="sm" onClick={onCountExactly}>
          Count exactly
        </Button>
      </span>
    );
  }

  const label = data.total.value === 1 ? "row" : "rows";

  return (
    <span className="flex items-center gap-1.5">
      {data.total.mode === "estimated"
        ? `~${data.total.value} ${label} (estimated)`
        : `${data.total.value} ${label}`}
      {data.total.mode === "estimated" ? (
        <Button type="button" variant="ghost" size="sm" onClick={onCountExactly}>
          Count exactly
        </Button>
      ) : null}
    </span>
  );
}

export function DataBrowser({
  connectionId,
  database,
  schema,
  relation,
}: {
  connectionId: string;
  database: string;
  schema: string;
  relation: string;
}) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(50);
  const [sort, setSort] = useState<DataSort[]>([]);
  const [filters, setFilters] = useState<DataFilter[]>([]);
  const [filterMatch, setFilterMatch] = useState<DataFilterMode>("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchColumns, setSearchColumns] = useState<string[]>([]);
  const [visibleColumns, setVisibleColumns] = useState<string[] | null>(null);
  const [countMode, setCountMode] = useState<DataCountMode>("estimate");
  const [knownColumns, setKnownColumns] = useState<RelationColumn[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [inspected, setInspected] = useState<{
    rowNumber: number;
    values: Record<string, DataCellValue>;
  } | null>(null);
  const [editor, setEditor] = useState<
    { mode: "insert" } | { mode: "edit"; row: DataRow; rowNumber: number } | null
  >(null);
  const [deleting, setDeleting] = useState<{ row: DataRow; rowNumber: number } | null>(null);
  const [openingEditorRow, setOpeningEditorRow] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const scope = `${connectionId}\u0000${database}\u0000${schema}\u0000${relation}`;
  const [activeScope, setActiveScope] = useState(scope);

  const search = useDebouncedValue(searchInput.trim(), SEARCH_DEBOUNCE_MS);

  // A different relation must not keep a panel or a mutation target from the
  // previous one. Adjusting state during render avoids a stale first frame.
  if (activeScope !== scope) {
    setActiveScope(scope);
    setInspected(null);
    setEditor(null);
    setDeleting(null);
    setOpeningEditorRow(null);
    setNotice(null);
    setOffset(0);
  }

  const request: RowsRequest = {
    offset,
    limit,
    columns: visibleColumns ?? undefined,
    sort,
    filters,
    filterMatch,
    search: search.length > 0 ? search : undefined,
    searchColumns,
    count: countMode,
  };

  const rowsQuery = useQuery({
    queryKey: dataKeys.rows(connectionId, database, schema, relation, request),
    queryFn: async ({ signal }) => {
      const result = await fetchRows(connectionId, database, schema, relation, request, signal);

      // Remember every column the relation has, even after the view hides some.
      if (visibleColumns === null) {
        setKnownColumns(result.columns);
      }

      return result;
    },
  });

  const data = rowsQuery.data;
  const activeNames = visibleColumns ?? knownColumns.map((column) => column.name);
  const columns =
    data?.columns ?? knownColumns.filter((column) => activeNames.includes(column.name));
  const rows = data?.rows ?? [];
  const searchableColumns = knownColumns.filter((column) =>
    supportsTextSearch(columnCategory(column)),
  );

  const goToOffset = (nextOffset: number) => {
    setInspected(null);
    setOffset(nextOffset);
  };

  const applyFilters = (nextFilters: DataFilter[], nextMatch: DataFilterMode) => {
    setFilters(nextFilters);
    setFilterMatch(nextMatch);
    goToOffset(0);
  };

  const handleSort = (column: string, additive: boolean) => {
    setSort((current) => toggleSort(current, column, additive));
    goToOffset(0);
  };

  const toggleColumn = (name: string) => {
    const current = visibleColumns ?? knownColumns.map((column) => column.name);
    const next = current.includes(name)
      ? current.filter((entry) => entry !== name)
      : [...current, name];

    if (next.length === 0) {
      return;
    }

    const ordered = knownColumns
      .map((column) => column.name)
      .filter((entry) => next.includes(entry));
    setVisibleColumns(ordered);
    goToOffset(0);
  };

  const restoreColumns = () => {
    setVisibleColumns(null);
    goToOffset(0);
  };

  const toggleSearchColumn = (name: string) => {
    setSearchColumns((current) =>
      current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name],
    );
    goToOffset(0);
  };

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: dataKeys.relation(connectionId, database, schema, relation),
    });
  };

  const openEditor = async (row: DataRow, rowNumber: number) => {
    if (!data?.editing.editable) {
      return;
    }

    if (!row.version) {
      setNotice("This row has no version token. Refresh the records and try again.");

      return;
    }

    const allLoaded = knownColumns.every((column) => column.name in row.values);

    if (allLoaded) {
      setInspected(null);
      setEditor({ mode: "edit", row, rowNumber });

      return;
    }

    // Hidden columns are missing from the grid response. Read the row once with
    // every column so the editor shows real current values and a fresh version.
    const primaryKeyFilters = data.editing.primaryKeyColumns.map((name) => {
      const value = row.values[name];

      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return null;
      }

      return { column: name, operator: "eq" as const, value: String(value) };
    });

    if (primaryKeyFilters.some((filter) => filter === null)) {
      setNotice("A primary key value is missing, so the record cannot be opened.");

      return;
    }

    setOpeningEditorRow(rowNumber);
    setNotice(null);

    try {
      const fresh = await fetchRows(connectionId, database, schema, relation, {
        offset: 0,
        limit: 1,
        filters: primaryKeyFilters.filter((filter) => filter !== null),
        filterMatch: "all",
        count: "estimate",
      });
      const freshRow = fresh.rows[0];

      if (!freshRow) {
        setNotice("This record no longer exists. The records were refreshed.");
        refresh();

        return;
      }

      setInspected(null);
      setEditor({ mode: "edit", row: freshRow, rowNumber });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The record could not be loaded.");
    } finally {
      setOpeningEditorRow(null);
    }
  };

  const handleSaved = (mode: "insert" | "edit") => {
    setEditor(null);
    setNotice(mode === "insert" ? "Record inserted." : "Record saved.");

    if (mode === "insert") {
      setOffset(0);
    }

    refresh();
  };

  const handleDeleted = () => {
    const wasLastRowOnPage = rows.length === 1 && offset > 0;

    setDeleting(null);
    setNotice("Record deleted.");

    if (wasLastRowOnPage) {
      setOffset(Math.max(0, offset - limit));
    }

    refresh();
  };

  const totalPages =
    data?.total?.mode === "exact" ? Math.max(1, Math.ceil(data.total.value / limit)) : null;
  const currentPage = Math.floor(offset / limit) + 1;
  const lastOffset =
    data?.total?.mode === "exact" ? Math.floor((data.total.value - 1) / limit) * limit : null;
  const filtersActive = filters.length > 0 || search.length > 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search records"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              goToOffset(0);
            }}
            placeholder="Search records…"
            className="h-7 pr-7 pl-7 text-xs"
          />
          {searchInput.length > 0 ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchInput("");
                goToOffset(0);
              }}
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 -translate-y-1/2"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {searchableColumns.length > 0 ? (
          <details className="relative">
            <summary className="border-border bg-card hover:bg-secondary flex h-7 cursor-pointer list-none items-center gap-1 rounded-md border px-2 text-xs select-none">
              <Search className="size-3" aria-hidden="true" />
              {searchColumns.length === 0
                ? "Search in: text columns"
                : `Search in: ${searchColumns.length}`}
            </summary>
            <div className="bg-card absolute left-0 z-30 mt-1 w-64 rounded-md border p-2 shadow-lg">
              <p className="text-muted-foreground mb-1 text-[10px]">
                No selection searches all text-like columns.
              </p>
              <div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
                {searchableColumns.map((column) => (
                  <label key={column.name} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      aria-label={`Search column ${column.name}`}
                      checked={searchColumns.includes(column.name)}
                      onChange={() => toggleSearchColumn(column.name)}
                      className="accent-primary size-3"
                    />
                    <span className="truncate font-mono">{column.name}</span>
                    <span className="text-muted-foreground ml-auto text-[10px]">
                      {column.dataType}
                    </span>
                  </label>
                ))}
              </div>
              {searchColumns.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                  onClick={() => setSearchColumns([])}
                >
                  Use all
                </Button>
              ) : null}
            </div>
          </details>
        ) : null}

        <Button
          type="button"
          variant={filtersActive ? "secondary" : "outline"}
          size="sm"
          className="h-7"
          aria-expanded={showFilters}
          onClick={() => setShowFilters((value) => !value)}
        >
          <Filter aria-hidden="true" />
          Filters
          {filters.length > 0 ? (
            <span className="bg-primary text-primary-foreground rounded px-1 text-[10px]">
              {filters.length}
            </span>
          ) : null}
        </Button>

        {knownColumns.length > 0 ? (
          <details className="relative">
            <summary className="border-border bg-card hover:bg-secondary flex h-7 cursor-pointer list-none items-center gap-1 rounded-md border px-2 text-xs select-none">
              <Columns3 className="size-3" aria-hidden="true" />
              Columns
              <span className="text-muted-foreground text-[10px]">
                {activeNames.length}/{knownColumns.length}
              </span>
            </summary>
            <div className="bg-card absolute right-0 z-30 mt-1 w-64 rounded-md border p-2 shadow-lg">
              <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
                {knownColumns.map((column) => (
                  <label key={column.name} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      aria-label={`Show column ${column.name}`}
                      checked={activeNames.includes(column.name)}
                      onChange={() => toggleColumn(column.name)}
                      className="accent-primary size-3"
                    />
                    <span className="truncate font-mono">{column.name}</span>
                    <span className="text-muted-foreground ml-auto truncate text-[10px]">
                      {column.dataType}
                    </span>
                  </label>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1"
                onClick={restoreColumns}
              >
                Show all columns
              </Button>
            </div>
          </details>
        ) : null}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Refresh records"
          title="Refresh records"
          onClick={refresh}
          disabled={rowsQuery.isFetching}
        >
          <RefreshCw
            className={cn("size-3.5", rowsQuery.isFetching && "animate-spin")}
            aria-hidden="true"
          />
        </Button>

        {data?.editing.editable ? (
          <Button
            type="button"
            variant="default"
            size="sm"
            className="ml-auto h-7"
            onClick={() => {
              setInspected(null);
              setEditor({ mode: "insert" });
            }}
            disabled={openingEditorRow !== null}
          >
            <Plus aria-hidden="true" />
            Add record
          </Button>
        ) : null}

        <Badge variant="outline" className={cn("gap-1", !data?.editing.editable && "ml-auto")}>
          {data?.editing.editable ? null : <LockKeyhole className="size-3" aria-hidden="true" />}
          {data?.editing.editable ? "Editable" : "Read-only"}
        </Badge>
      </div>

      {notice ? (
        <p
          role="status"
          className="border-border bg-secondary/50 flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-[11px]"
        >
          {notice}
        </p>
      ) : null}

      {data && !data.editing.editable ? (
        <p className="text-muted-foreground flex items-start gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-[11px]">
          <LockKeyhole className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {data.editing.reason ?? "This relation is read-only."}
        </p>
      ) : null}

      {showFilters ? (
        <FilterPanel
          columns={knownColumns}
          filters={filters}
          match={filterMatch}
          onApply={applyFilters}
          onClose={() => setShowFilters(false)}
        />
      ) : null}

      {data && !data.ordering.stable ? (
        <p className="text-muted-foreground flex items-start gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-[11px]">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          This relation has no primary key, so page order is not guaranteed. Rows can repeat or move
          between pages while the data changes.
        </p>
      ) : null}

      <div className="border-border relative flex min-h-0 flex-1 overflow-hidden rounded-md border">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {rowsQuery.isPending ? (
            <div
              role="status"
              className="text-muted-foreground flex items-center gap-2 p-6 text-xs"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              Loading records…
            </div>
          ) : rowsQuery.isError ? (
            <div role="alert" className="flex flex-col items-start gap-2 p-4 text-xs">
              <span className="text-destructive flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {rowsQuery.error.message}
              </span>
              <Button type="button" variant="secondary" size="sm" onClick={refresh}>
                Retry
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-1 p-10 text-center">
              <p className="text-sm font-medium">
                {filtersActive
                  ? "No records match the current filters."
                  : "This relation has no records."}
              </p>
              <p className="text-muted-foreground text-xs">
                {filtersActive
                  ? "Change or clear the filters and search."
                  : "Records appear here when PostgreSQL returns rows."}
              </p>
            </div>
          ) : (
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">
                Records from {schema}.{relation}
              </caption>
              <thead className="bg-secondary/95 sticky top-0 z-10 backdrop-blur">
                <tr className="text-muted-foreground text-left text-[11px] tracking-wide uppercase">
                  <th
                    scope="col"
                    className="bg-secondary/95 sticky left-0 z-10 w-12 px-2 py-1.5 text-right font-medium"
                  >
                    #
                  </th>
                  {columns.map((column) => {
                    const activeSort = sort.find((entry) => entry.column === column.name);
                    const sortIndex = sort.findIndex((entry) => entry.column === column.name);
                    const ariaSort = !activeSort
                      ? "none"
                      : activeSort.direction === "asc"
                        ? "ascending"
                        : "descending";

                    return (
                      <th
                        key={column.name}
                        scope="col"
                        aria-sort={ariaSort}
                        className="min-w-32 px-2 py-1 align-bottom font-medium"
                      >
                        <button
                          type="button"
                          onClick={(event) => handleSort(column.name, event.shiftKey)}
                          className="hover:text-foreground focus-visible:ring-ring flex w-full items-center gap-1 rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none"
                          title={`${column.dataType} — click to sort, shift-click to add`}
                        >
                          <span className="truncate normal-case">{column.name}</span>
                          {activeSort ? (
                            <span className="ml-auto flex shrink-0 items-center gap-0.5">
                              {activeSort.direction === "asc" ? (
                                <ArrowUp className="size-3" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="size-3" aria-hidden="true" />
                              )}
                              {sort.length > 1 ? (
                                <span className="text-[9px]">{sortIndex + 1}</span>
                              ) : null}
                            </span>
                          ) : (
                            <ArrowUpDown
                              className="ml-auto size-3 shrink-0 opacity-30"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                        <span className="text-muted-foreground block truncate text-[9px] font-normal normal-case">
                          {column.dataType}
                        </span>
                      </th>
                    );
                  })}
                  {data?.editing.editable ? (
                    <th
                      scope="col"
                      className="bg-secondary/95 sticky right-0 z-10 px-2 py-1.5 text-right align-bottom font-medium"
                    >
                      Actions
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={cn("divide-border divide-y", rowsQuery.isFetching && "opacity-60")}>
                {rows.map((row, index) => {
                  const rowNumber = (data?.offset ?? 0) + index + 1;

                  return (
                    <tr
                      key={rowNumber}
                      tabIndex={0}
                      onClick={() => setInspected({ rowNumber, values: row.values })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setInspected({ rowNumber, values: row.values });
                        }
                      }}
                      className="hover:bg-secondary/50 focus-visible:ring-ring cursor-pointer focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                    >
                      <th
                        scope="row"
                        className="bg-card text-muted-foreground sticky left-0 z-[5] px-2 py-1.5 text-right font-mono text-[10px] font-normal tabular-nums"
                      >
                        {rowNumber}
                      </th>
                      {columns.map((column) => (
                        <td key={column.name} className="max-w-96 px-2 py-1.5 align-middle">
                          <CellValue
                            column={column}
                            value={row.values[column.name] ?? null}
                            onInspect={() => setInspected({ rowNumber, values: row.values })}
                          />
                        </td>
                      ))}
                      {data?.editing.editable ? (
                        <td className="bg-card sticky right-0 z-[5] px-1 py-1 text-right">
                          <div className="flex items-center justify-end gap-0.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-6"
                              aria-label={`Inspect row ${rowNumber}`}
                              title="Inspect record"
                              onClick={(event) => {
                                event.stopPropagation();
                                setInspected({ rowNumber, values: row.values });
                              }}
                            >
                              <Maximize2 aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-6"
                              aria-label={`Edit row ${rowNumber}`}
                              title="Edit record"
                              disabled={openingEditorRow !== null || !row.version}
                              onClick={(event) => {
                                event.stopPropagation();
                                void openEditor(row, rowNumber);
                              }}
                            >
                              {openingEditorRow === rowNumber ? (
                                <Loader2 className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Pencil aria-hidden="true" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="text-destructive hover:text-destructive size-6"
                              aria-label={`Delete row ${rowNumber}`}
                              title="Delete record"
                              disabled={openingEditorRow !== null || !row.version}
                              onClick={(event) => {
                                event.stopPropagation();
                                setInspected(null);
                                setDeleting({ row, rowNumber });
                              }}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {inspected ? (
          <RowInspector
            rowNumber={inspected.rowNumber}
            columns={columns}
            values={inspected.values}
            onClose={() => setInspected(null)}
          />
        ) : null}

        {editor && data?.editing.editable ? (
          <RecordEditor
            key={editor.mode === "insert" ? "insert" : `edit-${editor.rowNumber}`}
            connectionId={connectionId}
            database={database}
            schema={schema}
            relation={relation}
            mode={editor.mode}
            columns={knownColumns.length > 0 ? knownColumns : data.columns}
            editing={data.editing}
            row={editor.mode === "edit" ? editor.row : null}
            rowNumber={editor.mode === "edit" ? editor.rowNumber : null}
            onClose={() => setEditor(null)}
            onSaved={() => handleSaved(editor.mode)}
          />
        ) : null}

        {deleting && data?.editing.editable ? (
          <DeleteRecordDialog
            connectionId={connectionId}
            database={database}
            schema={schema}
            relation={relation}
            row={deleting.row}
            rowNumber={deleting.rowNumber}
            primaryKeyColumns={data.editing.primaryKeyColumns}
            onClose={() => setDeleting(null)}
            onDeleted={handleDeleted}
          />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-muted-foreground flex items-center gap-2">
          <span>
            {data && rows.length > 0
              ? `Rows ${data.offset + 1}–${data.offset + rows.length}`
              : "No rows"}
          </span>
          <span aria-hidden="true">·</span>
          {data ? countSummary(data, () => setCountMode("exact")) : <span>—</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-muted-foreground flex items-center gap-1">
            Page size
            <Select
              aria-label="Page size"
              value={String(limit)}
              className="h-6 w-16 text-xs"
              onChange={(event) => {
                setLimit(Number(event.target.value));
                goToOffset(0);
              }}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </Select>
          </label>

          <span className="text-muted-foreground whitespace-nowrap">
            Page {currentPage}
            {totalPages !== null ? ` of ${totalPages}` : ""}
          </span>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => goToOffset(0)}
            >
              First
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => goToOffset(Math.max(0, offset - limit))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!data?.hasMore}
              onClick={() => goToOffset(offset + limit)}
            >
              Next
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={lastOffset === null || offset >= lastOffset}
              onClick={() => {
                if (lastOffset !== null) {
                  goToOffset(lastOffset);
                }
              }}
            >
              Last
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
