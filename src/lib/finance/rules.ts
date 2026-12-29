export interface CategorizationRuleItem {
  id: string;
  match_field: "merchant" | "description" | "any";
  match_pattern: string;
  envelope_id: string | null;
  category: string | null;
  icon: string | null;
  tags: string[];
  priority: number;
  is_active: boolean;
}

/**
 * Returns the highest-priority active categorization rule matching the merchant or description.
 */
export function applyCategorizationRules(
  rules: ReadonlyArray<CategorizationRuleItem>,
  input: { merchant?: string | null; description?: string | null }
): CategorizationRuleItem | null {
  const merchant = (input.merchant ?? "").trim().toLowerCase();
  const description = (input.description ?? "").trim().toLowerCase();
  if (!merchant && !description) return null;

  const sorted = [...rules]
    .filter((r) => r.is_active && r.match_pattern.trim().length > 0)
    .sort((a, b) => b.priority - a.priority);

  for (const rule of sorted) {
    const pattern = rule.match_pattern.trim().toLowerCase();
    if (rule.match_field === "merchant" && merchant.includes(pattern)) return rule;
    if (rule.match_field === "description" && description.includes(pattern)) return rule;
    if (
      rule.match_field === "any" &&
      (merchant.includes(pattern) || description.includes(pattern))
    ) {
      return rule;
    }
  }
  return null;
}
