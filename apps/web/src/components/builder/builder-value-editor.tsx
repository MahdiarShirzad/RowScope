"use client";

import type { VisualFilterOperator, VisualScalar } from "@rowscope/shared-types";
import { Input } from "@rowscope/ui/components/input";
import { useState } from "react";

import { FILTER_OPERATORS_WITHOUT_VALUE } from "@/lib/builder";

export interface FilterValues {
  value: VisualScalar | null;
  values: VisualScalar[];
  upperValue: VisualScalar | null;
}

export interface BuilderValueEditorProps {
  operator: VisualFilterOperator;
  value: VisualScalar | null;
  values: VisualScalar[];
  upperValue: VisualScalar | null;
  labelPrefix: string;
  onChange: (patch: Partial<FilterValues>) => void;
}

function parseList(text: string): string[] {
  return text
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function ListEditor({
  values,
  label,
  onChange,
}: {
  values: VisualScalar[];
  label: string;
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState(values.map((entry) => String(entry)).join(", "));

  return (
    <Input
      aria-label={label}
      value={text}
      placeholder="One or more values, separated by commas"
      className="h-7 min-w-0 flex-1 text-xs"
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseList(event.target.value));
      }}
    />
  );
}

/** Value inputs shared by WHERE and HAVING conditions. */
export function BuilderValueEditor({
  operator,
  value,
  values,
  upperValue,
  labelPrefix,
  onChange,
}: BuilderValueEditorProps) {
  if (FILTER_OPERATORS_WITHOUT_VALUE.includes(operator)) {
    return (
      <span className="text-muted-foreground flex h-7 min-w-0 flex-1 items-center text-[11px]">
        No value needed
      </span>
    );
  }

  if (operator === "in" || operator === "not_in") {
    return (
      <ListEditor
        key={operator}
        values={values}
        label={`${labelPrefix} values`}
        onChange={(next) => onChange({ values: next })}
      />
    );
  }

  if (operator === "between") {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <Input
          aria-label={`${labelPrefix} lower value`}
          value={value === null ? "" : String(value)}
          placeholder="From"
          className="h-7 min-w-0 flex-1 text-xs"
          onChange={(event) => onChange({ value: event.target.value })}
        />
        <Input
          aria-label={`${labelPrefix} upper value`}
          value={upperValue === null ? "" : String(upperValue)}
          placeholder="To"
          className="h-7 min-w-0 flex-1 text-xs"
          onChange={(event) => onChange({ upperValue: event.target.value })}
        />
      </div>
    );
  }

  return (
    <Input
      aria-label={`${labelPrefix} value`}
      value={value === null ? "" : String(value)}
      placeholder={operator === "like" || operator === "ilike" ? "%pattern%" : "Value"}
      className="h-7 min-w-0 flex-1 text-xs"
      onChange={(event) => onChange({ value: event.target.value })}
    />
  );
}
