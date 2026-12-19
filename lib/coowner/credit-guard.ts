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
    tight ? 2 : input.meeting ? 2 : 4
  );
  const maxTokens = Math.min(
    input.settings.maxTokensPerTurn,
    tight ? 480 : input.voice || input.meeting ? 700 : 1100
  );
  const note = input.budget.exceeded
    ? 'Monthly credits are used up. Stay brief, use read tools only, and do not start extra work.'
    : tight
      ? 'Credits are running low. Answer the question briefly and avoid extra tool calls.'
      : 'Keep the reply short. Use a tool only when the answer needs a fact.';
  return { maxIterations, maxTokens, forceLite: tight, note };
}

export function toolCallKey(name: string, args: unknown): string {
  return `${name}:${JSON.stringify(args || {})}`;
}
