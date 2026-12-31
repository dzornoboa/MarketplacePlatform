'use server'

import { moderationError } from '@/lib/ai/content-moderation'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { safeNextPath } from '@/lib/auth/redirects'
import { requestDecision } from '@/lib/requests/eligibility'

/* returnTo arrives in a form field, so it is treated as untrusted: only a path
   on this site is accepted, never an address that would carry the member off
   it. */
function back(path: string, key: 'error' | 'message', message: string) {
  const safe = safeNextPath(path, '/dashboard/network')
  return `${safe}${safe.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(message)}`
}

const INTENTS = new Set(['connect', 'invest', 'buy', 'partner'])

/* request_connection() is SECURITY DEFINER and does the copying: it notifies
   both members and every administrator, and queues an email to all of them
   carrying the deal summary and the process. A member cannot connect without
   that record being created. */
export async function requestConnection(formData: FormData) {
  const addressee = String(formData.get('addressee') ?? '')
  const intent = String(formData.get('intent') ?? 'connect')
  const opportunityId = String(formData.get('opportunityId') ?? '').trim() || null
  const note = String(formData.get('note') ?? '').trim()
  const returnTo = String(formData.get('returnTo') ?? '/dashboard/network')

  if (!addressee) redirect(back(returnTo, 'error', 'Choose a member to connect with.'))
  if (!INTENTS.has(intent)) redirect(back(returnTo, 'error', 'Choose a valid request type.'))
  if (note.length > 2000) redirect(back(returnTo, 'error', 'Keep your message under 2000 characters.'))

  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const requester = String(claims?.claims?.sub ?? '')
  if (!requester) redirect('/login')
  if (requester === addressee) redirect(back(returnTo, 'error', 'You cannot send a connection or investment request to yourself.'))
  const connectionCheck = supabase.from('connections')
    .select('requester_id,addressee_id,status')
    .or(`and(requester_id.eq.${requester},addressee_id.eq.${addressee}),and(requester_id.eq.${addressee},addressee_id.eq.${requester})`)
  const { data: requests, error: requestError } = await (opportunityId
    ? connectionCheck.eq('opportunity_id', opportunityId)
    : connectionCheck.is('opportunity_id', null))
  if (requestError) redirect(back(returnTo, 'error', 'Could not check the existing connection requests. Please try again.'))
  const [{ data: dealRequests, error: dealError }, { data: introductions, error: introError }] = opportunityId
    ? await Promise.all([
        supabase.from('expressions_of_interest').select('status').eq('opportunity_id', opportunityId).eq('applicant_id', requester),
        supabase.from('introductions').select('status').eq('opportunity_id', opportunityId).eq('requester_id', requester),
      ])
    : [{ data: [], error: null }, { data: [], error: null }]
  if (dealError || introError) redirect(back(returnTo, 'error', 'Could not check your existing deal requests. Please try again.'))
  const decision = requestDecision(requester, addressee, [
    ...(requests ?? []).map(r => r.status),
    ...(dealRequests ?? []).map(r => r.status),
    ...(introductions ?? []).map(r => r.status),
  ])
  if (!decision.allowed) redirect(back(returnTo, 'error', decision.reason))
  const screening = await moderationError('connection request', note, { localOnly: true })
  if (screening) redirect(back(returnTo, 'error', screening))
  const { data: requestId, error } = await supabase.rpc('request_connection', {
    addressee, connection_intent: intent, opportunity: opportunityId, note: note || null,
  })
  if (error || !requestId) redirect(back(returnTo, 'error', error?.message ?? 'Your request could not be saved. Please try again.'))

  const { data: request } = await supabase.from('connections').select('status').eq('id', requestId).maybeSingle()
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/members/[id]', 'page')
  revalidatePath('/dashboard/network')
  revalidatePath('/dashboard/feed')
  redirect(back(returnTo, 'message', request?.status === 'accepted'
    ? 'Connected. Both accounts are verified.'
    : 'Request received. Check Network for its current status.'))
}

export async function respondToConnection(formData: FormData) {
  const connectionId = String(formData.get('connectionId') ?? '')
  const decision = String(formData.get('decision') ?? '')
  const note = String(formData.get('responseNote') ?? '').trim()
  const returnTo = String(formData.get('returnTo') ?? '/dashboard/network')
  if (!connectionId || !['accept', 'decline', 'withdraw'].includes(decision)) {
    redirect(back(returnTo, 'error', 'Invalid response.'))
  }
  const supabase = await createClient()
  const screening = await moderationError('connection reply', note, { localOnly: true })
  if (screening) redirect(back(returnTo, 'error', screening))
  const { error } = await supabase.rpc('respond_to_connection', {
    connection_id: connectionId, decision, response_note: note || null,
  })
  if (error) redirect(back(returnTo, 'error', error.message))
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/members/[id]', 'page')
  revalidatePath('/dashboard/network')
  revalidatePath('/dashboard/feed')
  redirect(back(returnTo, 'message', decision === 'withdraw' ? 'Request withdrawn.' : 'Response recorded.'))
}

export async function toggleFollow(formData: FormData) {
  const target = String(formData.get('target') ?? '')
  const returnTo = String(formData.get('returnTo') ?? '/dashboard/network')
  if (!target) redirect(back(returnTo, 'error', 'Member not found.'))
  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const viewer = String(claims?.claims?.sub ?? '')
  if (!viewer) redirect('/login')
  if (viewer === target) redirect(back(returnTo, 'error', 'You cannot follow your own account.'))
  const { data, error } = await supabase.rpc('toggle_follow', { target_user: target })
  if (error) redirect(back(returnTo, 'error', error.message))
  revalidatePath('/dashboard/feed')
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/members/[id]', 'page')
  revalidatePath('/dashboard/network')
  redirect(back(returnTo, 'message', data ? 'Following. Their listings will appear in your feed.' : 'Unfollowed.'))
}

export async function remindConnection(formData: FormData) {
  const returnTo = String(formData.get('returnTo') ?? '/dashboard/network')
  const connectionId = String(formData.get('connectionId') ?? '')
  const supabase = await createClient()
  const { error } = await supabase.rpc('remind_connection', { connection_id: connectionId })
  if (error) redirect(back(returnTo, 'error', error.message))
  redirect(back(returnTo, 'message', 'Reminder sent to the recipient.'))
}
