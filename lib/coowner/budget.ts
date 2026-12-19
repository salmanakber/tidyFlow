import type { BudgetSnapshot } from './types';

/** Output tokens cost more credits than input, matching typical provider pricing. */
export function creditsFromTokens(tokensIn: number, tokensOut: number): number {
  const input = Math.max(0, Math.floor(tokensIn || 0));
  const output = Math.max(0, Math.floor(tokensOut || 0));
  return input + output * 2;
}

/**
 * Rough estimated cents for Groq/Gemini-class models.
 * 1 credit ≈ 0.01 cent so a 10_000 credit month is about $1 of model spend
 * at this coarse rate. Display uses the percent meter, not this estimate.
 */
export function estimateCostCents(tokensIn: number, tokensOut: number): number {
  const credits = creditsFromTokens(tokensIn, tokensOut);
  return Math.max(0, Math.ceil(credits / 100));
}

export function monthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function startOfUtcMonth(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function evaluateBudget(input: {
  creditsUsed: number;
  creditLimit: number;
  costCentsUsed: number;
  budgetCents: number;
  platformAiRequestsAllowed?: boolean;
}): BudgetSnapshot {
  const creditLimit = Math.max(0, input.creditLimit || 0);
  const creditsUsed = Math.max(0, input.creditsUsed || 0);
  const percent = creditLimit <= 0 ? 100 : Math.min(999, (creditsUsed / creditLimit) * 100);
  const exceeded =
    creditLimit <= 0 ||
    creditsUsed >= creditLimit ||
    (input.budgetCents > 0 && input.costCentsUsed >= input.budgetCents) ||
    input.platformAiRequestsAllowed === false;

  return {
    creditsUsed,
    creditLimit,
    costCentsUsed: Math.max(0, input.costCentsUsed || 0),
    budgetCents: Math.max(0, input.budgetCents || 0),
    percent,
    warning: !exceeded && percent >= 80,
    exceeded,
    platformAiRequestsAllowed: input.platformAiRequestsAllowed !== false,
  };
}

export function isReadRisk(risk: string): boolean {
  return risk === 'read';
}
