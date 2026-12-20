export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    dateStyle: "medium",
  });
}

export function getStatusBadgeClass(status: string): string {
  switch (status) {
    case "CONFIRMED":
    case "PAID":
    case "SENT":
    case "ACTIVE":
    case "APPROVED":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200";
    case "UNDER_REVIEW":
    case "SIMULATED":
    case "LATE":
      return "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200";
    case "PENDING_PAYMENT":
    case "PENDING":
    case "INITIATED":
      return "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200";
    case "OVERDUE":
    case "REJECTED":
    case "FAILED":
    case "INACTIVE":
    case "ABSENT":
      return "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200";
    default:
      return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200";
  }
}

export async function extractApiError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore JSON parse failure
  }
  return `Request failed (${res.status})`;
}
