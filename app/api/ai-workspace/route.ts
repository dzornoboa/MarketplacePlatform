import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/security/throttle'
import { OUT_OF_SCOPE_REPLY, cleanDraft, isWorkspaceTask, outOfScope } from '@/lib/ai/workspace-policy'
import { freePlatformAgent, type LocalAgentRecord } from '@/lib/ai/free-platform-agent'
import { generateWithUserKey, isModelProvider } from '@/lib/ai/user-model-provider'
import { prohibitedPlatformRequest, SAFE_REQUEST_REPLY } from '@/lib/ai/workspace-safety'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Turn = { role: 'user' | 'assistant'; text: string }
type Input = { task?: unknown; message?: unknown; history?: unknown; provider?: unknown; apiKey?: unknown; model?: unknown }
const deny = (message: string, status: number) => NextResponse.json({ ok: false, error: message }, { status })

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: auth, error: authError } = await supabase.auth.getClaims()
  const uid = !authError && auth?.claims?.sub ? String(auth.claims.sub) : ''
  if (!uid) return deny('Sign in to use the AI Workspace.', 401)
  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('id,full_name,job_title,country,city,participant_type,verification_status,account_status,password_change_required,system_role')
    .eq('id', uid).maybeSingle()
  if (profileError || !profile || profile.account_status === 'suspended' || profile.account_status === 'disabled' || profile.password_change_required) {
    return deny('This account is not eligible to use the AI Workspace.', 403)
  }
  if (profile.system_role !== 'user' && auth?.claims?.aal !== 'aal2') return deny('Staff must complete MFA to use the AI Workspace.', 403)
  if (!(await allow('ai_workspace', 16, 600, uid))) return deny('AI usage limit reached. Try again later.', 429)

  let input: Input
  try { input = await request.json() as Input } catch { return deny('Invalid request.', 400) }
  if (!isWorkspaceTask(input.task)) return deny('Choose a supported AI task.', 400)
  if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 3000) return deny('Describe your request in 1 to 3,000 characters.', 400)
  const message = input.message.trim()
  // Reject prohibited requests before retrieving platform records or calling a model.
  if (prohibitedPlatformRequest(message)) return NextResponse.json({ ok: true, answer: SAFE_REQUEST_REPLY, engine: 'safety', context: [] }, { headers: { 'Cache-Control': 'no-store' } })
  if (input.task === 'chat' && outOfScope(message)) {
    return NextResponse.json({ ok: true, answer: OUT_OF_SCOPE_REPLY, source: 'scope', context: [] })
  }
  // Every read is authenticated with the caller's Supabase session and RLS,
  // never with a service-role key. No other member's private data is supplied.
  const [{ data: memberships, error: membershipError }, { data: listings, error: listingsError }, { data: mandates, error: mandateError }] = await Promise.all([
    supabase.from('organization_members').select('organization_id,role').eq('user_id', uid).limit(8),
    supabase.from('opportunities').select('id,title,summary,sector,country,status,kind,intent,capital_required,currency').eq('owner_user_id', uid).order('created_at', { ascending: false }).limit(20),
    supabase.from('investor_mandates').select('title,sectors,geographies,ticket_min,ticket_max,currency,active').eq('user_id', uid).limit(8),
  ])
  if (membershipError || listingsError || mandateError) return deny('Unable to verify your authorized platform records. Try again.', 503)
  const orgIds = (memberships ?? []).map(m => m.organization_id)
  const { data: organizations, error: orgError } = orgIds.length
    ? await supabase.from('organizations').select('id,name,description,city,country,website,is_verified').in('id', orgIds).limit(8)
    : { data: [], error: null }
  if (orgError) return deny('Unable to verify your organization records.', 503)

  const sources: string[] = ['Your signed-in WTC Accra member profile']
  if (organizations?.length) sources.push('Organizations you belong to')
  if (listings?.length) sources.push('Your own opportunity listings')
  if (mandates?.length) sources.push('Your own investment mandates')

  // Build the one, deliberately narrow record shared with the native agent
  // and optionally a user-selected provider. No service-role client is used.
  const platformRecord: LocalAgentRecord = {
    profile: {
      full_name: profile.full_name, job_title: profile.job_title, country: profile.country,
      participant_type: profile.participant_type, verification_status: profile.verification_status,
    },
    organizations: (organizations ?? []).map(o => ({
      name: o.name, description: o.description, country: o.country, city: o.city, website: o.website,
    })),
    own_listings: (listings ?? []).map(o => ({
      title: o.title, summary: o.summary, sector: o.sector, country: o.country,
      status: o.status, intent: o.intent, capital_required: o.capital_required, currency: o.currency,
    })),
    own_mandates: (mandates ?? []).map(m => ({
      title: m.title, sectors: m.sectors ?? [], geographies: m.geographies ?? [],
      ticket_min: m.ticket_min, ticket_max: m.ticket_max, currency: m.currency, active: m.active,
    })),
  }

  const history: Turn[] = Array.isArray(input.history)
    ? input.history.filter((t): t is Turn => t && typeof t === 'object' && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.length <= 2000).slice(-8)
    : []
  // The native agent is free and always available. A paid or free-tier
  // model provider is explicitly opt-in and uses only the user's own key.
  let answer: string
  let engine = 'native-free'
  if (input.provider == null || input.provider === 'native-free') {
    answer = freePlatformAgent(input.task, message, platformRecord)
  } else {
    if (!isModelProvider(input.provider) || typeof input.apiKey !== 'string') {
      return deny('Choose a supported provider and enter its API key.', 400)
    }
    try {
      answer = await generateWithUserKey({
        provider: input.provider, key: input.apiKey,
        model: typeof input.model === 'string' ? input.model : undefined,
        task: input.task, query: message, history, record: platformRecord,
      })
      engine = input.provider
    } catch (err) {
      // Users can immediately switch back to the free agent.
      return deny(err instanceof Error ? err.message : 'The selected AI provider is unavailable.', 502)
    }
  }
  return NextResponse.json({ ok: true, answer: cleanDraft(answer), task: input.task, engine, context: sources }, {
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })

}
