import type { BudgetSnapshot } from './types';

/** About 100 weighted tokens use 1 credit. Output tokens count double. */
export const TOKENS_PER_CREDIT = 100;

export function creditsFromTokens(tokensIn: number, tokensOut: number): number {
  const input = Math.max(0, Math.floor(tokensIn || 0));
  const output = Math.max(0, Math.floor(tokensOut || 0));
  const weighted = input + output * 2;
  if (weighted <= 0) return 0;
  return Math.max(1, Math.ceil(weighted / TOKENS_PER_CREDIT));
}

/**
 * Rough estimated cents for Groq/Gemini-class models.
 * Display uses the percent meter, not this estimate.
 */
export function estimateCostCents(tokensIn: number, tokensOut: number): number {
  const credits = creditsFromTokens(tokensIn, tokensOut);
  return Math.max(0, Math.ceil(credits / 10));
}

export function forecastMonthCredits(creditsUsed: number, activeDays: number, daysInMonth: number): number {
  const used = Math.max(0, creditsUsed || 0);
  const days = Math.max(1, Math.floor(activeDays || 0));
  const monthDays = Math.max(1, Math.floor(daysInMonth || 0));
  return Math.round((used / days) * monthDays);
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
