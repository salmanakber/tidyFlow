import type { BudgetSnapshot } from './types';
import type { CoownerPlatformSettings } from './platform-settings';

export function friendlyTurnLimits(input: {
  settings: CoownerPlatformSettings;
  budget: Pick<BudgetSnapshot, 'warning' | 'exceeded' | 'percent'>;
  voice?: boolean;
  meeting?: boolean;
}): { maxIterations: number; maxTokens: number; forceLite: boolean; note: string } {
  const tight = input.budget.exceeded || input.budget.warning || input.budget.percent >= 80;
  const maxIterations = Math.min(
    input.settings.maxToolIterations,
    tight ? 2 : 3
  );
  const maxTokens = Math.min(
    input.settings.maxTokensPerTurn,
    tight ? 160 : input.voice || input.meeting ? 180 : 640
  );
  const note = input.budget.exceeded
    ? 'Monthly credits are used up. Stay brief, use read tools only, and do not start extra work.'
    : tight
      ? 'Credits are running low. Answer the question briefly and avoid extra tool calls.'
      : input.voice || input.meeting
        ? 'Speak like a colleague in the room. Use a tool first when the owner asks you to change or check something, then answer in one to three short spoken sentences. No markdown. Do not read a report.'
        : 'Keep the reply short. Use a tool only when the answer needs a fact.';
  return { maxIterations, maxTokens, forceLite: tight, note };
}

export function turnOutputBudgetReached(tokensOut: number, maxTokens: number, iterations: number): boolean {
  return tokensOut >= maxTokens * Math.max(1, iterations);
}

export function toolCallKey(name: string, args: unknown): string {
  return `${name}:${JSON.stringify(args || {})}`;
}
