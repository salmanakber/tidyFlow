export type CoownerAgentView = {
  id: number
  name: string
  role: string
  roleLabel: string
  tone: string
  status: string
  authorityPreset: string
  colorPalette: [string, string, string]
  avatarUrl?: string | null
  phoneStatus: string
  monthlyCreditLimit: number
  monthlyBudgetCents: number
  rolePrompt?: string | null
  gender?: "male" | "female"
  language?: string
  avatarType?: "photo" | "stork" | "orb" | "3d_builtin" | "3d_custom" | "realistic"
  avatarRef?: string | null
  avatarOptions?: Record<string, unknown> | null
  readAloudDefault?: boolean
  starterChips: string[]
  stats?: { actionsToday: number; awaiting: number; budgetPercent: number }
  connector?: boolean
}

export type CoownerStatus = {
  enabled: boolean
  voiceEnabled?: boolean
  agents?: CoownerAgentView[]
  pendingApprovals?: number
  presence?: string
  needsSetup?: boolean
  maxAgents?: number
  planCredits?: number
  planTier?: string
  planBlocked?: boolean
  liveMinutes?: {
    includedMinutes: number
    usedMinutes: number
    remainingMinutes: number
    remainingSeconds: number
    extraSeconds: number
    exceeded: boolean
    packs?: Array<{ id: string; minutes: number; amountCents: number; label: string }>
  } | null
}

export type ChatItem =
  | { kind: "user" | "assistant"; id: string; text: string; streaming?: boolean; switchAgentId?: number; speakerAgentId?: number; switchOfferId?: number }
  | { kind: "tool"; id: string; tool: string; summary?: string; running: boolean; reason?: string }
  | {
      kind: "approval"
      id: string
      approvalId: number
      tool: string
      reason?: string
      args?: Record<string, unknown>
      decided?: "approved" | "declined"
    }
