/**
 * Structured 100-Point Investment Evaluation Scorecard parser (Section 11)
 * and markdown cleaner so the UI renders visual scorecard bars & trade cards
 * instead of raw JSON fences.
 */

import { z } from 'zod';

const ScorecardClassificationSchema = z.enum(['CORE', 'GROWTH', 'TACTICAL', 'SPECULATIVE']);
const ScorecardDecisionSchema = z.enum(['BUY', 'WAIT', 'HOLD', 'REDUCE', 'SELL', 'AVOID']);

export const ScorecardCategoriesSchema = z.object({
  businessQuality: z.number().min(0).max(20),
  valuation: z.number().min(0).max(15),
  earningsGrowth: z.number().min(0).max(15),
  technicalStrength: z.number().min(0).max(15),
  catalysts: z.number().min(0).max(10),
  marketConditions: z.number().min(0).max(10),
  riskReward: z.number().min(0).max(15),
});

export const InvestmentScorecardSchema = z.object({
  ticker: z.string().trim().min(1).max(24).transform((s) => s.toUpperCase()),
  name: z.string().trim().max(120).optional(),
  classification: ScorecardClassificationSchema.default('GROWTH'),
  decision: ScorecardDecisionSchema.default('WAIT'),
  categories: ScorecardCategoriesSchema,
  total: z.number().min(0).max(100).optional(),
  summary: z.string().trim().max(500).optional(),
});

export type InvestmentScorecard = z.infer<typeof InvestmentScorecardSchema> & {
  computedTotal: number;
  band: 'HIGH_PRIORITY' | 'POTENTIAL' | 'WATCHLIST' | 'AVOID';
};

export function classifyScoreBand(total: number): InvestmentScorecard['band'] {
  if (total >= 85) return 'HIGH_PRIORITY';
  if (total >= 75) return 'POTENTIAL';
  if (total >= 65) return 'WATCHLIST';
  return 'AVOID';
}

export function extractScorecards(markdown: string): InvestmentScorecard[] {
  const results: InvestmentScorecard[] = [];
  const regex = /```scorecard\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markdown)) !== null) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsedJson = JSON.parse(raw);
      const items = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      for (const item of items) {
        const parsed = InvestmentScorecardSchema.safeParse(item);
        if (parsed.success) {
          const c = parsed.data.categories;
          const computedTotal = Math.round(
            c.businessQuality +
              c.valuation +
              c.earningsGrowth +
              c.technicalStrength +
              c.catalysts +
              c.marketConditions +
              c.riskReward
          );
          results.push({
            ...parsed.data,
            computedTotal,
            band: classifyScoreBand(computedTotal),
          });
        }
      }
    } catch {
      // Ignore malformed JSON blocks cleanly
    }
  }
  return results;
}

/**
 * Remove raw ```trade-proposal``` and ```scorecard``` fences from visible prose
 * once they have been parsed into rich UI cards.
 */
export function stripStructuredBlocks(markdown: string): string {
  return markdown
    .replace(/```(?:trade-proposal|scorecard)\s*[\s\S]*?```/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
