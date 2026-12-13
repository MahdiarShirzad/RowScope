import type { SqlResultSet } from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  csvFilename,
  formatDuration,
  fullSqlCellText,
  lineAndColumn,
  resultSetToCsv,
  sqlCellText,
} from "./sql";

const set: SqlResultSet = {
  command: "SELECT",
  columns: [
    { name: "id", dataType: "bigint", dataTypeId: 20 },
    { name: "note, quoted", dataType: "text", dataTypeId: 25 },
    { name: "payload", dataType: "jsonb", dataTypeId: 3802 },
    { name: "missing", dataType: "text", dataTypeId: 25 },
  ],
  rows: [
    ["9007199254740993", 'say "hello"\nnext', '{"level":3}', null],
    ["2", "plain", "[]", "value"],
  ],
  returnedRows: 2,
  affectedRows: 2,
  truncated: false,
};

describe("SQL result helpers", () => {
  it("keeps exact bigint text, distinguishes NULL, and formats structured values", () => {
    expect(sqlCellText("9007199254740993", "bigint")).toBe("9007199254740993");
    expect(sqlCellText(null, "text")).toBe("NULL");
    expect(sqlCellText({ a: 1 }, "jsonb")).toBe('{"a":1}');
    expect(sqlCellText('{"a":1}', "jsonb")).toBe('{"a":1}');
    expect(sqlCellText(true, "boolean")).toBe("true");
    expect(sqlCellText({ $type: "bytea", byteLength: 4, previewBase64: "AA==" }, "bytea")).toBe(
      "\\x[4 bytes]",
    );
  });

  it("pretty-prints JSON in the full inspector", () => {
    expect(fullSqlCellText('{"level":3}', "jsonb")).toBe('{\n  "level": 3\n}');
    expect(fullSqlCellText("plain", "text")).toBe("plain");
  });

  it("exports CSV with escaped quotes, commas, and newlines", () => {
    const csv = resultSetToCsv(set);

    expect(csv).toContain('"id","note, quoted","payload","missing"');
    expect(csv).toContain('"9007199254740993","say ""hello""\nnext","{""level"":3}",""');
    expect(csv).toContain('"2","plain","[]","value"');
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("formats durations, safe filenames, and error positions", () => {
    expect(formatDuration(420)).toBe("420 ms");
    expect(formatDuration(1250)).toBe("1.3 s");
    expect(csvFilename("my db/one", 0)).toMatch(/^my_db_one-result-1-.*\.csv$/);
    expect(lineAndColumn("SELECT\n  bad", 10)).toEqual({ line: 2, column: 3 });
  });
});
