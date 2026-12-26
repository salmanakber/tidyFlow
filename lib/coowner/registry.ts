import type { z } from 'zod';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor, RiskTier, ToolResult } from './types';
import { readTools } from './tools/read';
import { writeTools } from './tools/write';
import { highRiskTools } from './tools/high-risk';
import { invoiceTools } from './tools/invoice';

export type ToolContext = {
  runtime: CoownerRuntime;
  actor: CoownerActor;
};

export type CoownerTool = {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
  capability: string;
  risk: RiskTier;
  reversible: boolean;
  proposeOnly?: boolean;
  execute: (ctx: ToolContext, args: Record<string, unknown>) => Promise<ToolResult>;
};

const TOOLS: CoownerTool[] = [...readTools, ...writeTools, ...highRiskTools, ...invoiceTools];

const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

export function listTools(): CoownerTool[] {
  return TOOLS;
}

export function getTool(name: string): CoownerTool | null {
  return BY_NAME.get(name) || null;
}

export function toolsForRole(allowedNames: string[]): CoownerTool[] {
  return TOOLS.filter((tool) => allowedNames.includes(tool.name));
}
