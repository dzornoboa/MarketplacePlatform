import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/security/throttle'
import { readAccessState } from '@/lib/auth/guards'
import { findPages, type PlatformPage } from '@/lib/ai/platform-map'
import { isAdminRole, isStaffRole, marketplaceLockFor } from '@/lib/auth/access'
import { isMatchRequest, matchSuggestions } from '@/lib/ai/match-help'

export const dynamic = 'force-dynamic'

type Turn = { role: 'user' | 'assistant'; text: string }
type Reply = { answer: string; links: Array<{ href: string; title: string }>; escalate: boolean; source: 'rules' }

const staffPageCapabilities: Record<string, string[]> = {
  '/admin/verification': ['verification'],
  '/admin/users': ['users'],
  '/admin/opportunities': ['opportunities'],
  '/admin/deals': ['opportunities', 'verification'],
  '/admin/matching': ['matching'],
  '/admin/introductions': ['introductions', 'verification'],
  '/admin/subscriptions': ['finance'],
  '/admin/payments': ['finance'],
  '/admin/support': ['support'],
}

/* The floating helper. Answers "where do I…" and "how do I…" questions with
   links into the platform, personalised to the caller's access state. When
   it cannot help it offers to open a support request (see ?action=escalate). */
export async function POST(req: Request) {
  if (!(await allow('assistant', 40, 600))) return NextResponse.json({ ok: false, error: 'Too many requests. Please slow down.' }, { status: 429 })
  const body = await req.json().catch(() => ({})) as { question?: string; history?: Turn[]; action?: 'escalate'; subject?: string }
  if (typeof body.question === 'string' && body.question.length > 2000) return NextResponse.json({ ok: false, error: 'Question too long.' }, { status: 400 })
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  const userId = !claimsError && claimsData?.claims?.sub ? String(claimsData.claims.sub) : null

  if (body.action === 'escalate') {
    if (!userId) return NextResponse.json({ ok: false, error: 'Sign in to send a request to the team.' }, { status: 401 })
    const subject = (body.subject ?? 'Question from the AI helper').slice(0, 180)
    const transcript = (body.history ?? []).map(t => `${t.role === 'user' ? 'Member' : 'Helper'}: ${t.text}`).join('\n').slice(0, 4500)
    const { data: request, error } = await supabase.from('support_requests').insert({ user_id: userId, subject, category: 'general', priority: 'normal' }).select('id').single()
    if (error || !request) return NextResponse.json({ ok: false, error: error?.message ?? 'Could not open the request.' }, { status: 400 })
    const { error: transcriptError } = await supabase.from('support_messages')
      .insert({ support_request_id: request.id, author_id: userId, body: transcript || subject })
    if (transcriptError) {
      console.error('Could not save assistant escalation transcript', transcriptError.code)
      return NextResponse.json({
        ok: false,
        error: 'Your support request was opened, but the conversation could not be attached. Open Support and add your question to the request.',
        href: '/dashboard/support',
      }, { status: 500 })
    }
    return NextResponse.json({ ok: true, href: '/dashboard/support' })
  }

  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : ''
  if (!question) return NextResponse.json({ ok: false, error: 'Ask a question.' }, { status: 400 })

  const audience = ['public']
  let canOpen = (_page: PlatformPage) => true
  if (userId) {
    const [{ data: profile }, state] = await Promise.all([
      supabase.from('profiles').select('system_role,account_status,password_change_required').eq('id', userId).maybeSingle(),
      readAccessState(supabase),
    ])
    if (profile && !['suspended', 'disabled'].includes(profile.account_status) && !profile.password_change_required) {
      const role = profile.system_role
      audience.push('member')
      if (isStaffRole(role) && claimsData?.claims?.aal === 'aal2') {
        const { data } = await supabase.rpc('my_staff_capabilities')
        const capabilities = new Set(data ?? [])
        if (capabilities.size) {
          audience.push('staff')
          if (isAdminRole(role)) audience.push('admin')
          if (capabilities.has('content')) audience.push('editor')
          if (role === 'super_admin') audience.push('super_admin')
          canOpen = page => staffPageCapabilities[page.href]?.some(capability => capabilities.has(capability)) ?? true
        }
      }

      if (isMatchRequest(question) && (!isStaffRole(role) || /\bmy\b/i.test(question))) {
        const links = [
          { href: '/dashboard/matches', title: 'Open Matches' },
          { href: '/dashboard/mandate', title: 'Update your mandate or requirements' },
        ]
        if (!state || marketplaceLockFor(state, role).locked) {
          return NextResponse.json({ ok: true, answer: 'Open Matches to review what is available to your account. Protected listing details are available when your marketplace access is active.', links, escalate: false, source: 'rules' })
        }

        const { data: matches, error } = await supabase.from('matches')
          .select('opportunity_id,score').eq('user_id', userId).neq('status', 'dismissed')
          .order('score', { ascending: false }).order('id').limit(100)
        const ids = [...new Set((matches ?? []).map(match => match.opportunity_id))]
        const listings = ids.length ? await supabase.from('opportunities')
          .select('id,title,sector,country,kind,intent,category,tags,minimum_ticket_usd')
          .eq('status', 'published').in('id', ids) : { data: [], error: null }
        if (error || listings.error) {
          return NextResponse.json({ ok: true, answer: 'I could not load your recommendations right now. Open Matches or try again shortly.', links, escalate: false, source: 'rules' })
        }
        const byId = new Map((listings.data ?? []).map(item => [item.id, item]))
        const suggestions = matchSuggestions(question, (matches ?? []).flatMap(match => {
          const opportunity = byId.get(match.opportunity_id)
          return opportunity ? [{ score: match.score, opportunity }] : []
        }))
        const answer = suggestions.length
          ? ['Here are the closest results from your current matches:', ...suggestions.map(({ opportunity, score }) =>
              `• ${opportunity.title}: ${opportunity.sector}, ${opportunity.country} · ${opportunity.kind.replaceAll('_', ' ')} · match score ${score}/100${opportunity.minimum_ticket_usd === null ? '' : ` · minimum ticket USD ${opportunity.minimum_ticket_usd.toLocaleString('en-US')}`}`),
              'Open Matches to review the details or request an introduction.'].join('\n')
          : 'None of your current matches fit that search. Try a sector or country, and use a format like USD 500k for a maximum ticket size. Open Matches to refresh your recommendations or update your mandate.'
        const listingLinks = suggestions.map(({ opportunity }) => ({ href: `/opportunities/${opportunity.id}`, title: opportunity.title }))
        return NextResponse.json({ ok: true, answer, links: [...listingLinks, ...links], escalate: false, source: 'rules' })
      }
    }
  }

  const candidates = findPages(question, audience, canOpen)
  const links = candidates.map(page => ({ href: page.href, title: page.title }))
  const reply: Reply = candidates.length
    ? { answer: candidates.map(page => `• ${page.title} — ${page.summary}`).join('\n'), links, escalate: false, source: 'rules' }
    : { answer: 'I can help with WTC Accra Hub workflows, FAQs and matchmaking. I could not find a Hub answer for that question. You can contact the WTC Accra team for help.', links: [], escalate: true, source: 'rules' }
  return NextResponse.json({ ok: true, ...reply })
}
