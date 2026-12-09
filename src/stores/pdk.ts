/** Нормативы ПДК питьевой воды (СанПиН 1.2.3685-21) */
export interface PdkRule {
  min?: number;
  max?: number;
  label: string;
}

export const PDK_RULES: Record<string, PdkRule> = {
  nitrate_mgl: { max: 45, label: "ПДК ≤ 45 мг/л (СанПиН)" },
  ph: { min: 6.0, max: 9.0, label: "Норма 6.0–9.0 pH (СанПиН)" },
  hardness: { max: 7.0, label: "ПДК ≤ 7.0 °Ж (СанПиН)" },
  tds_mgl: { max: 1000, label: "ПДК ≤ 1000 мг/л (СанПиН)" },
  ec_us: { max: 1500, label: "Ориентир ≤ 1500 мкСм/см" },
};

export interface PdkCheckResult {
  violated: boolean;
  badge: string;
  title: string;
}

export function checkPdk(parameter: string, value: number): PdkCheckResult | null {
  const rule = PDK_RULES[parameter];
  if (!rule) return null;

  if (rule.max !== undefined && value > rule.max) {
    return {
      violated: true,
      badge: "> ПДК",
      title: `Превышение нормы: ${rule.label}`,
    };
  }
  if (rule.min !== undefined && value < rule.min) {
    return {
      violated: true,
      badge: "< нормы",
      title: `Ниже нормы: ${rule.label}`,
    };
  }
  return {
    violated: false,
    badge: "норма",
    title: rule.label,
  };
}
