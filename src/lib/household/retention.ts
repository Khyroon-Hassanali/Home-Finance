export type DataRetentionPolicy = "3m" | "6m" | "1y" | "2y" | "5y" | "permanent";

export interface DataRetentionOption {
  value: DataRetentionPolicy;
  label: string;
  description: string;
}

export const DATA_RETENTION_OPTIONS: readonly DataRetentionOption[] = [
  {
    value: "3m",
    label: "3 Months",
    description: "Keep recent 3 months of activity logs & operational records.",
  },
  {
    value: "6m",
    label: "6 Months (Default)",
    description: "Balanced default — keeps the last 6 months of history active.",
  },
  {
    value: "1y",
    label: "1 Year",
    description: "Keep a full year of statements, comments, and logs.",
  },
  {
    value: "2y",
    label: "2 Years",
    description: "Keep 2 years of multi-year comparisons and logs.",
  },
  {
    value: "5y",
    label: "5 Years",
    description: "Long-term tax & household archive (5 years).",
  },
  {
    value: "permanent",
    label: "Permanent (Keep Forever)",
    description: "Never automatically remove or hide historical records.",
  },
];

const VALID_POLICIES = new Set<DataRetentionPolicy>([
  "3m",
  "6m",
  "1y",
  "2y",
  "5y",
  "permanent",
]);

export function normalizeRetentionPolicy(raw: unknown): DataRetentionPolicy {
  if (typeof raw === "string" && VALID_POLICIES.has(raw as DataRetentionPolicy)) {
    return raw as DataRetentionPolicy;
  }
  return "6m";
}

export function getRetentionLabel(policy: DataRetentionPolicy): string {
  return (
    DATA_RETENTION_OPTIONS.find((o) => o.value === policy)?.label ??
    "6 Months (Default)"
  );
}

/**
 * Computes the oldest timestamp retained under the given policy.
 * Returns `null` when policy is `"permanent"` (keep everything forever).
 */
export function getRetentionCutoffDate(
  policy: DataRetentionPolicy,
  now: Date = new Date()
): Date | null {
  if (policy === "permanent") return null;
  const d = new Date(now.getTime());
  switch (policy) {
    case "3m":
      d.setMonth(d.getMonth() - 3);
      return d;
    case "6m":
      d.setMonth(d.getMonth() - 6);
      return d;
    case "1y":
      d.setFullYear(d.getFullYear() - 1);
      return d;
    case "2y":
      d.setFullYear(d.getFullYear() - 2);
      return d;
    case "5y":
      d.setFullYear(d.getFullYear() - 5);
      return d;
  }
}
