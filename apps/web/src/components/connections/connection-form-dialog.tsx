"use client";

import type {
  ConnectionSslMode,
  ConnectionSummary,
  ConnectionTestResult,
} from "@rowscope/shared-types";
import { CONNECTION_SSL_MODES } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Input } from "@rowscope/ui/components/input";
import { Label } from "@rowscope/ui/components/label";
import { Select } from "@rowscope/ui/components/select";
import { cn } from "@rowscope/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Eye, EyeOff, Loader2, TriangleAlert } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import type { z } from "zod";

import {
  createConnectionSchema,
  testConnectionSchema,
  updateConnectionSchema,
} from "@rowscope/validators";
import {
  createConnection,
  testConnection,
  updateConnection,
  type ApiRequestError,
} from "@/lib/api";

import { Modal } from "./modal";

type Method = "fields" | "uri";

interface ConnectionFormDialogProps {
  connection?: ConnectionSummary | null;
  onClose: () => void;
  onSaved: (connection: ConnectionSummary) => void;
}

const SSL_MODE_LABELS: Record<ConnectionSslMode, string> = {
  disable: "Disable",
  require: "Require (encrypt, trust any certificate)",
  "verify-full": "Verify full (certificate and hostname)",
};

function issuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[issue.path.length - 1]) : "form";

    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }

  return errors;
}

function mutationErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return <p className="text-destructive text-xs">{message}</p>;
}

export function ConnectionFormDialog({ connection, onClose, onSaved }: ConnectionFormDialogProps) {
  const fieldId = useId();
  const editing = Boolean(connection);

  const [method, setMethod] = useState<Method>("fields");
  const [name, setName] = useState(connection?.name ?? "");
  const [host, setHost] = useState(connection?.host ?? "");
  const [port, setPort] = useState(String(connection?.port ?? 5432));
  const [database, setDatabase] = useState(connection?.database ?? "");
  const [username, setUsername] = useState(connection?.username ?? "");
  const [password, setPassword] = useState("");
  const [sslMode, setSslMode] = useState<ConnectionSslMode>(connection?.sslMode ?? "disable");
  const [uri, setUri] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const saveMutation = useMutation({
    mutationFn: (input: Parameters<typeof createConnection>[0]) =>
      connection ? updateConnection(connection.id, input) : createConnection(input),
  });

  const testMutation = useMutation({ mutationFn: testConnection });

  const resetTransientState = () => {
    setTestResult(null);
    setErrors({});
  };

  const clearFieldError = (field: string) => {
    setErrors((current) => {
      if (!current[field]) {
        return current;
      }

      const next = { ...current };
      delete next[field];

      return next;
    });
  };

  const buildFieldsPayload = (includeName: boolean): unknown => {
    const base = {
      method: "fields" as const,
      host,
      port,
      database,
      username,
      sslMode,
      ...(password.length > 0 ? { password } : {}),
    };

    return includeName ? { name, ...base } : base;
  };

  const handleTest = () => {
    resetTransientState();

    const payload = method === "uri" ? { method: "uri" as const, uri } : buildFieldsPayload(false);
    const parsed = testConnectionSchema.safeParse(payload);

    if (!parsed.success) {
      setErrors(issuesToFieldErrors(parsed.error));

      return;
    }

    testMutation.mutate(parsed.data, {
      onSuccess: (result) => setTestResult(result),
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    resetTransientState();

    const payload =
      method === "uri" ? { name, method: "uri" as const, uri } : buildFieldsPayload(true);
    const parsed = (editing ? updateConnectionSchema : createConnectionSchema).safeParse(payload);

    if (!parsed.success) {
      setErrors(issuesToFieldErrors(parsed.error));

      return;
    }

    saveMutation.mutate(parsed.data, {
      onSuccess: (saved) => onSaved(saved),
    });
  };

  const busy = saveMutation.isPending || testMutation.isPending;
  const serverError = saveMutation.error ?? (testMutation.error as ApiRequestError | null) ?? null;

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Edit connection" : "New connection"}
      description="Connection metadata is stored locally. Passwords are kept in the operating system credential store."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${fieldId}-name`}>Connection name</Label>
          <Input
            id={`${fieldId}-name`}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError("name");
              setTestResult(null);
            }}
            placeholder="Local development"
            autoComplete="off"
            autoFocus
            aria-invalid={Boolean(errors.name)}
          />
          <FieldError message={errors.name} />
        </div>

        <div
          className="flex gap-1 rounded-md border p-0.5"
          role="group"
          aria-label="Configuration method"
        >
          {(["fields", "uri"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={method === option}
              onClick={() => {
                setMethod(option);
                resetTransientState();
              }}
              className={cn(
                "flex-1 rounded px-3 py-1 text-xs font-medium transition-colors",
                method === option
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              {option === "fields" ? "Individual fields" : "Connection URI"}
            </button>
          ))}
        </div>

        {method === "uri" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${fieldId}-uri`}>PostgreSQL URI</Label>
            <Input
              id={`${fieldId}-uri`}
              value={uri}
              onChange={(event) => {
                setUri(event.target.value);
                resetTransientState();
              }}
              placeholder="postgresql://user:password@host:5432/database?sslmode=require"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(errors.uri)}
            />
            <p className="text-muted-foreground text-xs leading-relaxed">
              SSL is taken from <code className="font-mono">sslmode</code> in the URI. The URI is
              parsed by the API and never stored.
            </p>
            <FieldError message={errors.uri} />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_7rem]">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-host`}>Host</Label>
                <Input
                  id={`${fieldId}-host`}
                  value={host}
                  onChange={(event) => {
                    setHost(event.target.value);
                    clearFieldError("host");
                    setTestResult(null);
                  }}
                  placeholder="127.0.0.1"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.host)}
                />
                <FieldError message={errors.host} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-port`}>Port</Label>
                <Input
                  id={`${fieldId}-port`}
                  value={port}
                  onChange={(event) => {
                    setPort(event.target.value);
                    clearFieldError("port");
                    setTestResult(null);
                  }}
                  inputMode="numeric"
                  aria-invalid={Boolean(errors.port)}
                />
                <FieldError message={errors.port} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-database`}>Database</Label>
                <Input
                  id={`${fieldId}-database`}
                  value={database}
                  onChange={(event) => {
                    setDatabase(event.target.value);
                    clearFieldError("database");
                    setTestResult(null);
                  }}
                  placeholder="postgres"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.database)}
                />
                <FieldError message={errors.database} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-username`}>Username</Label>
                <Input
                  id={`${fieldId}-username`}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    clearFieldError("username");
                    setTestResult(null);
                  }}
                  placeholder="postgres"
                  autoComplete="username"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.username)}
                />
                <FieldError message={errors.username} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-password`}>Password</Label>
                <div className="relative">
                  <Input
                    id={`${fieldId}-password`}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearFieldError("password");
                      setTestResult(null);
                    }}
                    placeholder={
                      editing && connection?.hasPassword
                        ? "Stored password will be kept"
                        : "No password stored"
                    }
                    autoComplete="new-password"
                    className="pr-9"
                    aria-invalid={Boolean(errors.password)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {showPassword ? (
                      <EyeOff className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {editing ? (
                  <p className="text-muted-foreground text-xs">
                    Leave blank to keep the current password.
                  </p>
                ) : null}
                <FieldError message={errors.password} />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-ssl`}>SSL mode</Label>
                <Select
                  id={`${fieldId}-ssl`}
                  value={sslMode}
                  onChange={(event) => {
                    setSslMode(event.target.value as ConnectionSslMode);
                    setTestResult(null);
                  }}
                >
                  {CONNECTION_SSL_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {SSL_MODE_LABELS[mode]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </>
        )}

        <FieldError message={errors.form} />

        {serverError ? (
          <div
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-pre-line">{mutationErrorMessage(serverError)}</span>
          </div>
        ) : null}

        {testResult ? (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed",
              testResult.success
                ? "border-accent bg-accent/25 text-foreground"
                : "border-destructive/30 bg-destructive/5 text-destructive",
            )}
          >
            {testResult.success ? (
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="whitespace-pre-line">
              {testResult.success
                ? `Connection succeeded in ${testResult.latencyMs} ms${
                    testResult.serverVersion ? ` (PostgreSQL ${testResult.serverVersion})` : ""
                  }. The connection has not been saved.`
                : testResult.message}
            </span>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="secondary" onClick={handleTest} disabled={busy}>
            {testMutation.isPending ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : null}
            {testMutation.isPending ? "Testing…" : "Test connection"}
          </Button>

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {saveMutation.isPending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : null}
              {saveMutation.isPending ? "Saving…" : editing ? "Save changes" : "Save connection"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
