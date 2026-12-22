"use client";

import { useFormStatus } from "react-dom";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Submit button for destructive server-action forms; asks for confirmation first. */
export function ConfirmSubmit({ message, label = "Delete", about }: { message: string; label?: string; about?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="danger"
      size="sm"
      disabled={pending}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />}
      {label}
      {about && <span className="sr-only"> {about}</span>}
    </Button>
  );
}
