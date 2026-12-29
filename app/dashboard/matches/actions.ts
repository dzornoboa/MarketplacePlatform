'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

const ALLOWED = new Set(['shortlisted', 'contacted', 'dismissed'])

/* A member may move their own match through the pipeline. private.protect_match_fields()
   stops them editing the score or rationale the trade desk set. */
export async function updateMatchStatus(formData: FormData) {
  const matchId = String(formData.get('matchId') ?? '')
  const status = String(formData.get('status') ?? '')
  if (!matchId || !ALLOWED.has(status)) {
    redirect(`/dashboard/matches?error=${encodeURIComponent('Invalid match update.')}`)
  }
  const supabase = await createClient()
  const { error } = await supabase.from('matches')
    .update({ status: status as 'shortlisted' }).eq('id', matchId)
  if (error) redirect(`/dashboard/matches?error=${encodeURIComponent(error.message)}`)
  revalidatePath('/dashboard/matches')
  redirect(`/dashboard/matches?message=${encodeURIComponent('Match updated.')}`)
}

/** Explicit refresh instead of mutating data on every GET request. */
export async function refreshMatches() {
  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  if (!claims?.claims?.sub) redirect('/login')
  const { error } = await supabase.rpc('refresh_my_matches')
  if (error) {
    // Do not leak backend policy/function details into a member-facing error.
    redirect('/dashboard/matches?error=' + encodeURIComponent('Recommendations could not be recalculated. Your existing matches are still available; WTC Accra support can investigate if this continues.'))
  }
  revalidatePath('/dashboard/matches')
  redirect('/dashboard/matches?message=' + encodeURIComponent('Recommendations refreshed.'))
}
