"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Cpu, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { processDocument } from "../actions";

export function ProcessButton({ documentId, label, about }: { documentId: string; label: "Process" | "Retry" | "Reprocess"; about: string }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant={label === "Process" ? "primary" : label === "Retry" ? "secondary" : "ghost"}
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await processDocument(documentId);
            setMessage({ ok: r.ok, text: r.message });
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : label === "Process" ? <Cpu className="size-3.5" aria-hidden /> : <RotateCcw className="size-3.5" aria-hidden />}
        {pending ? "Processing…" : label}<span className="sr-only"> {about}</span>
      </Button>
      <span role="status">{message && !pending && <span className={message.ok ? "text-sm text-success" : "text-sm text-danger"}>{message.text}</span>}</span>
    </span>
  );
}
