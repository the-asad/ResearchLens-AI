import { AlertCircle, CheckCircle2, CircleDashed, Clock3, LoaderCircle, type LucideIcon } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import type { DocumentStatus } from "@/lib/database.types";

const map: Record<DocumentStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  pending_upload: { label: "Awaiting upload", tone: "warning", icon: Clock3 },
  uploaded: { label: "Not processed", tone: "neutral", icon: CircleDashed },
  processing: { label: "Processing", tone: "accent", icon: LoaderCircle },
  ready: { label: "Indexed", tone: "success", icon: CheckCircle2 },
  failed: { label: "Failed", tone: "danger", icon: AlertCircle },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const s = map[status];
  return <Badge tone={s.tone}><s.icon className="size-3.5" aria-hidden />{s.label}</Badge>;
}
