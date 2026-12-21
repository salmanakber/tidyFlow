import { getOrCreateCompanyGuardrails } from './company-settings';
import { requireCompanyId } from './scope';

export async function companyPauseState(companyId: number) {
  let guardrails;
  try {
    guardrails = await getOrCreateCompanyGuardrails(requireCompanyId(companyId));
  } catch {
    return {
      emergencyPaused: false,
      autonomousEnabled: false,
      backgroundAiEnabled: false,
      meetingVoicePaused: false,
      collaborationPaused: false,
      pauseReason: null,
    };
  }
  return {
    emergencyPaused: guardrails.emergencyPaused,
    autonomousEnabled: guardrails.autonomousEnabled && !guardrails.emergencyPaused,
    backgroundAiEnabled: guardrails.backgroundAiEnabled && !guardrails.emergencyPaused,
    meetingVoicePaused: guardrails.meetingVoicePaused || guardrails.emergencyPaused,
    collaborationPaused: guardrails.collaborationPaused || guardrails.emergencyPaused,
    pauseReason:
      guardrails.pauseReason ||
      (guardrails.emergencyPaused
        ? 'AI Workforce is paused. New actions, delegation, and automatic approvals are stopped.'
        : !guardrails.autonomousEnabled
          ? 'Autonomous work is off until an owner turns it on.'
          : null),
  };
}
