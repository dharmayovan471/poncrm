import type { FeatureVector } from './feature-extractor.service';
import type { ScoreResult } from './scoring-engine.service';

/**
 * Turns a score plus its factors into one concrete next step.
 *
 * Deliberately rule-derived from the *same* factors the score already exposes,
 * so the recommendation can never contradict the reasons shown beside it. The
 * rules are ordered by urgency — the first match wins, because a screen that
 * lists six competing "next" actions has not actually recommended anything.
 */
export interface NextBestAction {
  action: string;
  reason: string;
}

export function nextBestActionForLead(vector: FeatureVector, result: ScoreResult): NextBestAction {
  const daysSinceActivity = vector.raw.daysSinceActivity as number | null;
  const daysSinceCreated = vector.raw.daysSinceCreated as number | null;
  const followUpTotal = Number(vector.raw.followUpTotal ?? 0);
  const followUpCompleted = Number(vector.raw.followUpCompleted ?? 0);
  const requirementCount = Number(vector.raw.requirementCount ?? 0);

  if (!vector.present.hasContactChannel) {
    return { action: 'Capture contact details', reason: 'No email or phone number recorded, so nobody can reach this lead' };
  }
  if (!vector.present.hasOwner) {
    return { action: 'Assign an owner', reason: 'Nobody is responsible for this lead yet' };
  }
  if (followUpTotal === 0) {
    return {
      action: 'Schedule the first follow-up',
      reason: daysSinceCreated === null ? 'No follow-up has been planned' : `Created ${daysSinceCreated} days ago with no follow-up planned`,
    };
  }
  if (followUpTotal > 0 && followUpCompleted === 0) {
    return { action: 'Complete the open follow-up', reason: `${followUpTotal} follow-up(s) scheduled, none completed yet` };
  }
  if (daysSinceActivity !== null && daysSinceActivity >= 14) {
    return { action: 'Call the customer', reason: `No recorded activity for ${daysSinceActivity} days` };
  }
  if (requirementCount === 0) {
    return { action: 'Capture the requirement', reason: 'No product requirement recorded, so the need is not yet defined' };
  }
  if (result.score >= 70) {
    return { action: 'Schedule a customer meeting', reason: 'Strong engagement and value — worth pushing toward a decision' };
  }
  return { action: 'Follow up with the customer', reason: 'Keep the conversation moving while interest is live' };
}

export function nextBestActionForOpportunity(vector: FeatureVector, result: ScoreResult): NextBestAction {
  const daysInStage = vector.raw.daysInStage as number | null;
  const daysToClosing = vector.raw.daysToClosing as number | null;
  const followUpTotal = Number(vector.raw.followUpTotal ?? 0);
  const requirementCount = Number(vector.raw.requirementCount ?? 0);

  if (daysToClosing !== null && daysToClosing < 0) {
    return {
      action: 'Re-confirm the closing date',
      reason: `Expected close was ${Math.abs(daysToClosing)} days ago and the deal is still open`,
    };
  }
  if (daysInStage !== null && daysInStage >= 21) {
    return { action: 'Contact the decision maker', reason: `Stuck in the same stage for ${daysInStage} days` };
  }
  if (!vector.present.hasOwner) {
    return { action: 'Assign an owner', reason: 'No salesperson is accountable for this deal' };
  }
  if (followUpTotal === 0) {
    return { action: 'Schedule a follow-up', reason: 'No follow-up planned on an open deal' };
  }
  if (requirementCount === 0) {
    return { action: 'Confirm the requirement', reason: 'No requirement recorded against this opportunity' };
  }
  if (daysToClosing !== null && daysToClosing <= 14) {
    return { action: 'Send the proposal', reason: `Expected to close in ${daysToClosing} days` };
  }
  if (result.score >= 70) {
    return { action: 'Push for commitment', reason: 'Deal is healthy — move it toward a decision' };
  }
  return { action: 'Follow up with the customer', reason: 'Keep momentum while the deal is open' };
}
