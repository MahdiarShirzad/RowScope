"use client";

import type { ConnectionSummary } from "@rowscope/shared-types";
import { Button } from "@rowscope/ui/components/button";
import { Loader2, TriangleAlert } from "lucide-react";

import { Modal } from "./modal";

interface DeleteConnectionDialogProps {
  connection: ConnectionSummary;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteConnectionDialog({
  connection,
  pending,
  error,
  onClose,
  onConfirm,
}: DeleteConnectionDialogProps) {
  const message = error instanceof Error ? error.message : null;

  return (
    <Modal
      open
      onClose={pending ? () => undefined : onClose}
      title="Delete connection"
      description="This action cannot be undone."
    >
      <div className="flex flex-col gap-4">
        <div className="border-destructive/30 bg-destructive/5 flex items-start gap-2 rounded-md border px-3 py-2">
          <TriangleAlert className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="text-xs leading-relaxed">
            Delete <span className="font-medium">{connection.name}</span>? This closes any active
            pool and removes the saved password from the system credential store.
          </p>
        </div>

        {message ? (
          <p role="alert" className="text-destructive text-xs whitespace-pre-line">
            {message}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {pending ? "Deleting…" : "Delete connection"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
