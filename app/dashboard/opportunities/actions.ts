'use server'

import { safeNextPath } from '@/lib/auth/redirects'

import { moderationError } from '@/lib/ai/content-moderation'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requestDecision } from '@/lib/requests/eligibility'
import { dealCategories, categoryTag } from '@/lib/deals/categories'
import { investmentBandForUsd, investmentBandTag } from '@/lib/deals/investment-bands'
import { convertCurrency } from '@/lib/fx/server'

function to(path: string, key: 'error' | 'message', message: string) {
  return `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(message)}`
}

const KINDS = new Set(['investment', 'trade', 'procurement', 'partnership'])
const INTENTS = new Set(['seeking_investment', 'offering_investment', 'offering_supply', 'seeking_supply', 'partnership'])

function optionalNumber(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function containsDirectContact(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  const contactNumber = /\b(?:phone|telephone|tel|mobile|whatsapp|contact|call|text)\s*[:\-]?\s*\+?[0-9][0-9 ()\-.]{6,}[0-9]\b/i
  const directLink = /(?:wa\.me\/|api\.whatsapp\.com\/|mailto:|tel:|t\.me\/)/i
  return email.test(text) || contactNumber.test(text) || directLink.test(text)
}

function rejectDirectContact(path: string, values: string[]) {
  if (values.some(containsDirectContact)) {
    redirect(to(path, 'error', 'Do not place email addresses, telephone numbers, WhatsApp links or other direct contact details in a listing. WTC Accra releases contact access only after an approved request.'))
  }
}

/* Creates a draft. RLS (opportunities_insert_verified_owner) independently
   re-checks verification, the posting switch and the participant type. */
export async function createOpportunity(formData: FormData) {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const title = String(formData.get('title') ?? '').trim()
  const summary = String(formData.get('summary') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const category = String(formData.get('category') ?? '').trim()
  const sector = String(formData.get('sector') ?? '').trim()
  const country = String(formData.get('country') ?? '').trim()
  const countryCode = String(formData.get('countryCode') ?? '').trim().toUpperCase()
  const city = String(formData.get('city') ?? '').trim()
  const kind = String(formData.get('kind') ?? '')
  const intent = String(formData.get('intent') ?? '')
  const currency = String(formData.get('currency') ?? 'USD').trim().toUpperCase()
  const deadline = String(formData.get('deadline') ?? '').trim()
  const userTags = String(formData.get('tags') ?? '').split(',').map(t => t.trim()).filter(t => t && !/^(?:category|investment-band):/i.test(t))
  // Searchable investment-size tags are assigned from the verified USD amount below.
  const tags = [...new Set([`category:${categoryTag(category)}`, ...userTags])].slice(0, 11)

  if (title.length < 5 || title.length > 180) redirect(to('/dashboard/opportunities/new', 'error', 'Title must be between 5 and 180 characters.'))
  if (summary.length < 20 || summary.length > 700) redirect(to('/dashboard/opportunities/new', 'error', 'Summary must be between 20 and 700 characters.'))
  if (description.length < 50) redirect(to('/dashboard/opportunities/new', 'error', 'Description must be at least 50 characters.'))
  if (!(dealCategories as readonly string[]).includes(category)) redirect(to('/dashboard/opportunities/new', 'error', 'Select a valid deal category.'))
  if (!sector || !country || !/^[A-Z]{2}$/.test(countryCode)) redirect(to('/dashboard/opportunities/new', 'error', 'Select a valid country.'))
  if (!KINDS.has(kind)) redirect(to('/dashboard/opportunities/new', 'error', 'Select an opportunity type.'))
  if (!INTENTS.has(intent)) redirect(to('/dashboard/opportunities/new', 'error', 'Select what you are posting as.'))
  if (!/^[A-Z]{3}$/.test(currency)) redirect(to('/dashboard/opportunities/new', 'error', 'Currency must be a 3-letter code such as USD or GHS.'))
  rejectDirectContact('/dashboard/opportunities/new', [title, summary, description, ...userTags])

  const screening = await moderationError('new opportunity', [title, summary, description, sector, country, city, ...userTags].join('\n'), { allowUnavailable: true })
  if (screening) redirect(to('/dashboard/opportunities/new', 'error', screening))

  const capitalRequired = optionalNumber(formData.get('capitalRequired'))
  const minimumTicket = optionalNumber(formData.get('minimumTicket'))
  const capitalUsd = await convertCurrency(capitalRequired, currency, 'USD')
  const ticketUsd = await convertCurrency(minimumTicket, currency, 'USD')
  const fxRate = capitalUsd?.rate ?? ticketUsd?.rate ?? (currency === 'USD' ? 1 : null)
  const usdCapital = capitalUsd?.converted ?? (currency === 'USD' ? capitalRequired : null)
  const band = kind === 'investment' ? investmentBandForUsd(usdCapital) : null
  const selectedBand = String(formData.get('investmentBand') ?? '')
  if (selectedBand && selectedBand !== band) redirect(to('/dashboard/opportunities/new', 'error', 'The selected investment size tier does not match the converted USD capital amount. Adjust the amount or choose automatic classification.'))
  if (band) tags.push(investmentBandTag(band))

  const { data, error } = await supabase.from('opportunities').insert({
    owner_user_id: String(userId),
    title, summary, description, category, sector, country, country_code: countryCode,
    city: city || null,
    kind: kind as 'investment' | 'trade' | 'procurement' | 'partnership',
    intent: intent as 'seeking_investment',
    capital_required: capitalRequired,
    minimum_ticket: minimumTicket,
    capital_required_usd: capitalUsd?.converted ?? (currency === 'USD' ? capitalRequired : null),
    minimum_ticket_usd: ticketUsd?.converted ?? (currency === 'USD' ? minimumTicket : null),
    fx_rate_to_usd: fxRate,
    fx_rate_at: fxRate ? new Date().toISOString() : null,
    currency,
    deadline: deadline || null,
    tags,
    status: 'draft',
  }).select('id').single()

  if (error || !data) redirect(to('/dashboard/opportunities/new', 'error', error?.message ?? 'Unable to save the opportunity.'))
  revalidatePath('/dashboard/opportunities')
  redirect(to('/dashboard/opportunities', 'message', 'Draft saved. Submit it when you are ready for WTC Accra review.'))
}

/* Draft -> submitted. submit_opportunity() writes the status event and
   notifies the trade desk. */
export async function submitOpportunity(formData: FormData) {
  const id = String(formData.get('opportunityId') ?? '')
  if (!id) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))
  const supabase = await createClient()
  const { data: listing } = await supabase.from('opportunities')
    .select('title,summary,description,sector,country,city,tags').eq('id', id).maybeSingle()
  if (!listing) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))
  const screening = await moderationError('opportunity submission', Object.values(listing).flat().join('\n'), { allowUnavailable: true })
  if (screening) redirect(to('/dashboard/opportunities', 'error', screening))
  const { error } = await supabase.rpc('submit_opportunity', { opportunity_id: id })
  if (error) redirect(to('/dashboard/opportunities', 'error', error.message))
  revalidatePath('/dashboard/opportunities')
  redirect(to('/dashboard/opportunities', 'message', 'Submitted for WTC Accra review.'))
}

/* A deal request is created as 'submitted', which the owner cannot see until
   WTC Accra processes it. The database keeps the historic table/function names
   for compatibility, while all member-facing terminology uses Deal/Deals. */
export async function expressInterest(formData: FormData) {
  const opportunityId = String(formData.get('opportunityId') ?? '')
  const message = String(formData.get('message') ?? '').trim()
  const returnTo = safeNextPath(String(formData.get('returnTo') ?? ''), '/dashboard/opportunities')
  if (!opportunityId) redirect(to(returnTo, 'error', 'Opportunity not found.'))
  if (message.length < 20 || message.length > 3000) redirect(to(returnTo, 'error', 'Your deal request must be between 20 and 3000 characters.'))

  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const requesterId = String(claims?.claims?.sub ?? '')
  if (!requesterId) redirect('/login')
  const { data: listing, error: listingError } = await supabase.from('opportunities')
    .select('owner_user_id,status').eq('id', opportunityId).maybeSingle()
  if (listingError || !listing || listing.status !== 'published') redirect(to(returnTo, 'error', 'This deal is not available for requests.'))
  const [
    { data: prior, error: priorError },
    { data: linkedConnections, error: connectionsError },
    { data: introductions, error: introductionsError },
  ] = await Promise.all([
    supabase.from('expressions_of_interest').select('status').eq('opportunity_id', opportunityId).eq('applicant_id', requesterId),
    supabase.from('connections').select('status').eq('opportunity_id', opportunityId).eq('requester_id', requesterId),
    supabase.from('introductions').select('status').eq('opportunity_id', opportunityId).eq('requester_id', requesterId),
  ])
  if (priorError || connectionsError || introductionsError) redirect(to(returnTo, 'error', 'Could not verify your previous requests. Please try again.'))
  const decision = requestDecision(requesterId, listing.owner_user_id, [
    ...(prior ?? []).map(p => p.status),
    ...(linkedConnections ?? []).map(p => p.status),
    ...(introductions ?? []).map(p => p.status),
  ])
  if (!decision.allowed) redirect(to(returnTo, 'error', decision.reason))

  const screening = await moderationError('deal request', message, { localOnly: true })
  if (screening) redirect(to(returnTo, 'error', screening))
  const { error } = await supabase.rpc('submit_deal_request', {
    opportunity_id: opportunityId,
    request_message: message,
  })
  if (error) redirect(to(returnTo, 'error', error.message))

  revalidatePath('/dashboard/interests')
  revalidatePath('/dashboard/opportunities')
  revalidatePath('/dashboard/feed')
  revalidatePath(returnTo)
  redirect(to(returnTo, 'message', 'Deal request submitted. WTC Accra will review it before any direct connection or contact details are released.'))
}

export async function respondToInterest(formData: FormData) {
  const id = String(formData.get('eoiId') ?? '')
  const decision = String(formData.get('decision') ?? '')
  const note = String(formData.get('ownerNote') ?? '').trim()
  if (!id || !['accept', 'decline'].includes(decision)) redirect(to('/dashboard/interests', 'error', 'Invalid response.'))
  const supabase = await createClient()
  const { error } = await supabase.rpc('respond_to_deal_request', {
    deal_id: id,
    decision,
    response_note: note || null,
  })
  if (error) redirect(to('/dashboard/interests', 'error', error.message))
  revalidatePath('/dashboard/interests')
  revalidatePath('/dashboard/deal-rooms')
  redirect(to('/dashboard/interests', 'message', decision === 'accept' ? 'Deal connected. The monitored Deal Room is now available.' : 'Deal request declined.'))
}

/* Saved opportunities are a private shortlist — RLS scopes both the insert and
   the read to the member's own rows. */
export async function toggleSaved(formData: FormData) {
  const opportunityId = String(formData.get('opportunityId') ?? '')
  const saved = String(formData.get('saved') ?? '') === '1'
  const returnTo = safeNextPath(String(formData.get('returnTo') ?? ''), '/dashboard/opportunities')
  if (!opportunityId) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { error } = saved
    ? await supabase.from('saved_opportunities').delete()
        .eq('user_id', String(userId)).eq('opportunity_id', opportunityId)
    : await supabase.from('saved_opportunities')
        .upsert({ user_id: String(userId), opportunity_id: opportunityId }, { onConflict: 'user_id,opportunity_id', ignoreDuplicates: true })

  if (error) redirect(to(returnTo, 'error', error.message))
  revalidatePath('/dashboard/opportunities')
  revalidatePath('/dashboard/saved')
  revalidatePath('/dashboard/feed')
  revalidatePath('/dashboard')
  revalidatePath(returnTo)
  redirect(to(returnTo, 'message', saved ? 'Removed from your shortlist.' : 'Saved to your shortlist.'))
}

/* Editing an existing listing. RLS only permits this while the listing is a
   draft or has changes requested; the protect trigger independently blocks
   status, rating and review fields. Without this the changes-requested loop was
   dead — a reviewer could ask for changes the owner had no way to make. */
export async function updateOpportunity(formData: FormData) {
  const id = String(formData.get('opportunityId') ?? '')
  if (!id) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))
  const target = `/dashboard/opportunities/${id}/edit`

  const title = String(formData.get('title') ?? '').trim()
  const summary = String(formData.get('summary') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const category = String(formData.get('category') ?? '').trim()
  const sector = String(formData.get('sector') ?? '').trim()
  const city = String(formData.get('city') ?? '').trim()
  const region = String(formData.get('region') ?? '').trim()
  const country = String(formData.get('country') ?? '').trim()
  const countryCode = String(formData.get('countryCode') ?? '').trim().toUpperCase()
  const kind = String(formData.get('kind') ?? '')
  const intent = String(formData.get('intent') ?? '')
  const currency = String(formData.get('currency') ?? 'USD').trim().toUpperCase()
  const deadline = String(formData.get('deadline') ?? '').trim()

  if (title.length < 5 || title.length > 180) redirect(to(target, 'error', 'Title must be between 5 and 180 characters.'))
  if (summary.length < 20 || summary.length > 700) redirect(to(target, 'error', 'Summary must be between 20 and 700 characters.'))
  if (description.length < 50) redirect(to(target, 'error', 'Description must be at least 50 characters.'))
  if (!(dealCategories as readonly string[]).includes(category)) redirect(to(target, 'error', 'Select a valid deal category.'))
  if (!sector || !country || !/^[A-Z]{2}$/.test(countryCode)) redirect(to(target, 'error', 'Select a valid country.'))
  if (!KINDS.has(kind)) redirect(to(target, 'error', 'Select an opportunity type.'))
  if (!INTENTS.has(intent)) redirect(to(target, 'error', 'Select what you are posting as.'))
  if (!/^[A-Z]{3}$/.test(currency)) redirect(to(target, 'error', 'Currency must be a 3-letter code such as USD or GHS.'))

  const userTags = String(formData.get('tags') ?? '').split(',').map(t => t.trim()).filter(t => t && !/^(?:category|investment-band):/i.test(t))
  rejectDirectContact(target, [title, summary, description, ...userTags])

  const supabase = await createClient()
  const capitalRequired = optionalNumber(formData.get('capitalRequired'))
  const minimumTicket = optionalNumber(formData.get('minimumTicket'))
  const capitalUsd = await convertCurrency(capitalRequired, currency, 'USD')
  const ticketUsd = await convertCurrency(minimumTicket, currency, 'USD')
  const fxRate = capitalUsd?.rate ?? ticketUsd?.rate ?? (currency === 'USD' ? 1 : null)
  const tags = [...new Set([`category:${categoryTag(category)}`, ...userTags])].slice(0, 11)
  const band = kind === 'investment' ? investmentBandForUsd(capitalUsd?.converted ?? (currency === 'USD' ? capitalRequired : null)) : null
  if (band) tags.push(investmentBandTag(band))
  const screening = await moderationError('opportunity edit', [title, summary, description, sector, country, city, region, ...userTags].join('\n'), { allowUnavailable: true })
  if (screening) redirect(to(target, 'error', screening))
  const { error } = await supabase.from('opportunities').update({
    title, summary, description, category, sector, country, country_code: countryCode,
    city: city || null,
    region: region || null,
    kind: kind as 'investment',
    intent: intent as 'seeking_investment',
    capital_required: capitalRequired,
    minimum_ticket: minimumTicket,
    capital_required_usd: capitalUsd?.converted ?? (currency === 'USD' ? capitalRequired : null),
    minimum_ticket_usd: ticketUsd?.converted ?? (currency === 'USD' ? minimumTicket : null),
    fx_rate_to_usd: fxRate,
    fx_rate_at: fxRate ? new Date().toISOString() : null,
    currency,
    deadline: deadline || null,
    tags,
    status: 'draft', review_note: null, // a rejected/changes-requested listing goes back to draft once edited
  }).eq('id', id)

  if (error) redirect(to(target, 'error', error.message))
  revalidatePath('/dashboard/opportunities')
  redirect(to('/dashboard/opportunities', 'message', 'Listing updated. Submit it when you are ready for review.'))
}

/* Pulls a submitted or published listing back to draft so the owner can
   edit or remove it. withdraw_opportunity() checks ownership and status. */
export async function withdrawOpportunity(formData: FormData) {
  const id = String(formData.get('opportunityId') ?? '')
  if (!id) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))
  const supabase = await createClient()
  const { error } = await supabase.rpc('withdraw_opportunity', { opportunity_id: id })
  if (error) redirect(to('/dashboard/opportunities', 'error', error.message))
  revalidatePath('/dashboard/opportunities'); revalidatePath('/opportunities')
  redirect(to('/dashboard/opportunities', 'message', 'Listing withdrawn to draft. Edit it or delete it below.'))
}

/* Deletes a listing that is not live. RLS only allows the owner to delete
   drafts, changes-requested and rejected listings. */
export async function deleteOpportunity(formData: FormData) {
  const id = String(formData.get('opportunityId') ?? '')
  if (!id) redirect(to('/dashboard/opportunities', 'error', 'Opportunity not found.'))
  const supabase = await createClient()
  const { data, error } = await supabase.from('opportunities').delete().eq('id', id).select('id')
  if (error) redirect(to('/dashboard/opportunities', 'error', error.message))
  if (!data?.length) redirect(to('/dashboard/opportunities', 'error', 'Only draft, changes-requested or rejected listings can be deleted. Withdraw a live listing first.'))
  revalidatePath('/dashboard/opportunities')
  redirect(to('/dashboard/opportunities', 'message', 'Listing deleted.'))
}

/* A participant pulls a deal that has not been decided yet (submitted or with the owner). */
export async function withdrawDeal(formData: FormData) {
  const id = String(formData.get('eoiId') ?? '')
  if (!id) redirect(to('/dashboard/interests', 'error', 'Deal request not found.'))
  const supabase = await createClient()
  const { error } = await supabase.rpc('withdraw_deal_request', { deal_id: id })
  if (error) redirect(to('/dashboard/interests', 'error', error.message))
  revalidatePath('/dashboard/interests')
  revalidatePath('/dashboard/opportunities')
  revalidatePath('/dashboard/feed')
  redirect(to('/dashboard/interests', 'message', 'Deal request withdrawn. You may request the same deal again.'))
}
