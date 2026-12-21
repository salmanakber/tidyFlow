"use client"

import AgentPortrait from "./AgentPortrait"
import type { CoownerAgentView } from "./types"

export default function AgentStage({
  agent,
}: {
  agent: CoownerAgentView
  presence?: string
  pulseKey?: number
  speakTarget?: boolean
}) {
  return <AgentPortrait name={agent.name} avatarUrl={agent.avatarUrl} palette={agent.colorPalette} />
}

export async function speakAvatarClip(_blob: Blob, _userGesture: boolean, _readAloud: boolean) {
  return false
}

export function stopAvatarSpeech() {
  /* Talking portraits are off. Speech uses the normal audio player. */
}
