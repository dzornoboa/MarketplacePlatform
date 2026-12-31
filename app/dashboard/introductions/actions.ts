'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requestDecision } from '@/lib/requests/eligibility'

const back = (key: 'error' | 'message', msg: string) => `/dashboard/introductions?${key}=${encodeURIComponent(msg)}`

/* A member requests access to a matched deal. WTC Accra reviews the request
   before a direct connection opens; approved requests receive a monitored Deal Room. */
export async function requestIntroduction(formData: FormData) {
  const opportunityId = String(formData.get('opportunityId') ?? '').trim()
  const note = String(formData.get('note') ?? '').trim()
  if (!opportunityId) redirect(back('error', 'Choose the deal you want access to.'))
  if (note.length > 2000) redirect(back('error', 'Keep the note under 2000 characters.'))
  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const requester = String(claims?.claims?.sub ?? '')
  if (!requester) redirect('/login')
  const [
    { data: opportunity, error: lookupError },
    { data: requests, error: requestsError },
    { data: dealRequests, error: dealError },
    { data: linkedConnections, error: connectionError },
  ] = await Promise.all([
    supabase.from('opportunities').select('owner_user_id').eq('id', opportunityId).maybeSingle(),
    supabase.from('introductions').select('status').eq('requester_id', requester).eq('opportunity_id', opportunityId),
    supabase.from('expressions_of_interest').select('status').eq('applicant_id', requester).eq('opportunity_id', opportunityId),
    supabase.from('connections').select('status').eq('requester_id', requester).eq('opportunity_id', opportunityId),
  ])
  // An investor may only see a teaser while WTC Accra controls the listing details.
  // The database request_introduction function must perform the final owner check.
  if (lookupError || requestsError || dealError || connectionError) redirect(back('error', 'Could not verify this deal or your previous requests. Please try again.'))
  if (opportunity?.owner_user_id === requester) redirect(back('error', 'You cannot request an introduction to your own deal.'))
  const decision = requestDecision(requester, opportunity?.owner_user_id ?? 'hidden-owner', [
    ...(requests ?? []).map(r => r.status),
    ...(dealRequests ?? []).map(r => r.status),
    ...(linkedConnections ?? []).map(r => r.status),
  ])
  if (!decision.allowed) redirect(back('error', decision.reason))
  const { error } = await supabase.rpc('request_introduction', { opportunity_id: opportunityId, request_note: note || null })
  if (error) redirect(back('error', error.message))
  revalidatePath('/dashboard/introductions')
  redirect(back('message', 'Access request received. WTC Accra will review it, notify the monitored team and update the status here.'))
}


export async function withdrawIntroduction(formData: FormData) {
  const introductionId = String(formData.get('introductionId') ?? '').trim()
  if (!introductionId) redirect(back('error','Access request not found.'))
  const supabase = await createClient()
  const { error } = await supabase.rpc('withdraw_introduction', { introduction_id: introductionId })
  if (error) redirect(back('error',error.message))
  revalidatePath('/dashboard/introductions')
  revalidatePath('/dashboard/matches')
  revalidatePath('/admin/introductions')
  redirect(back('message','Access request withdrawn.'))
}
