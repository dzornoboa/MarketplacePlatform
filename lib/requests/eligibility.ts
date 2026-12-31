/** Shared request lifecycle policy. Database triggers enforce the same rules.
 * Withdrawn is the only state that permits a new attempt. */
export type RequestDecision =
  | { allowed: true }
  | { allowed: false; reason: string }

export function requestDecision(
  requesterId: string,
  recipientId: string,
  priorStatuses: ReadonlyArray<string>,
): RequestDecision {
  if (!requesterId || !recipientId) return { allowed: false, reason: 'A valid member and recipient are required.' }
  if (requesterId === recipientId) return { allowed: false, reason: 'You cannot send a request to yourself or your own deal.' }
  if (priorStatuses.some(status => status !== 'withdrawn')) return { allowed: false, reason: 'You have already requested this member or deal. Track or withdraw the existing request instead of sending another.' }
  return { allowed: true }
}

export function maySubmitAgain(status: string | null | undefined): boolean {
  return status == null || status === 'withdrawn'
}
