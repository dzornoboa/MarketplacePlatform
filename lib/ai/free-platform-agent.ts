import { PLATFORM_PAGES, PLATFORM_FACTS, findPages } from '@/lib/ai/platform-map'
import { OUT_OF_SCOPE_REPLY, outOfScope, type WorkspaceTask } from '@/lib/ai/workspace-policy'

export type LocalAgentRecord = {
  profile: { full_name: string | null; job_title: string | null; country: string | null; participant_type: string | null; verification_status: string | null }
  organizations: Array<{ name: string; description: string | null; country: string | null; city: string | null; website?: string | null }>
  own_listings: Array<{ title: string; summary: string; sector: string; country: string; status: string; intent: string; capital_required: number | null; currency: string }>
  own_mandates: Array<{ title: string; sectors: string[]; geographies: string[]; ticket_min: number | null; ticket_max: number | null; currency: string; active: boolean }>
}

const groupCount = (items: string[]): string =>
  [...new Set(items)].slice(0, 10).join(', ') || 'Not provided'

const dollars = (value: number | null, currency: string) =>
  value != null && Number.isFinite(value) ? `${currency} ${value.toLocaleString('en-US')}` : 'Not specified'

export function freePlatformAgent(task: WorkspaceTask, query: string, record: LocalAgentRecord): string {
  if (task === 'chat' && outOfScope(query)) return OUT_OF_SCOPE_REPLY
  const p = record.profile
  const org = record.organizations[0]
  const active = record.own_listings.filter(o => o.status === 'published')
  const draft = record.own_listings.filter(o => o.status !== 'published')
  const seeking = active.filter(o => o.intent === 'seeking_investment')
  const investing = active.filter(o => o.intent === 'offering_investment')
  const sectors = groupCount(active.map(o => o.sector).filter(Boolean))
  const header = 'WTC ACCRA MARKETPLACE — PLATFORM-BASED DRAFT'
  const overview = [
    `Account: ${p.full_name || 'Member'}`,
    `Participant category: ${p.participant_type || 'Not specified'}`,
    `Verification: ${p.verification_status || 'Not recorded'}`,
    `Country: ${p.country || 'Not provided'}`,
    `Organizations linked: ${record.organizations.length}`,
    `Your published listings: ${active.length}`,
    `Other listing statuses: ${draft.length}`,
    `Your saved investment mandates: ${record.own_mandates.length}`,
  ]
  const listingDetails = active.slice(0, 15).map((o, i) =>
    `${i + 1}. ${o.title} — ${o.sector}, ${o.country}. ${o.intent === 'seeking_investment' ? 'Business Deal (funding sought)' : o.intent === 'offering_investment' ? 'Investor Deal (funding offered)' : 'Marketplace opportunity'}. Stated value: ${dollars(o.capital_required, o.currency)}.`
  )
  if (task === 'profile') {
    return [
      header, '', `${org?.name || p.full_name || 'Business'} — Company Profile (Draft)`, '',
      'Company Overview',
      org?.description || 'Please add your company description, operations, history and products before publishing.',
      '', 'Company Information',
      `Organization: ${org?.name || 'Not supplied'}`,
      `Location: ${[org?.city, org?.country].filter(Boolean).join(', ') || p.country || 'Not supplied'}`,
      `Website: ${org?.website || 'Not supplied'}`,
      '', 'Marketplace Activity',
      `Published opportunities: ${active.length}`,
      `Sectors: ${sectors}`,
      '', 'Selected Listings', ...listingDetails,
      '', 'Editorial Note: Verify company claims and descriptions before sharing. No financial performance or certifications are inferred.',
    ].join('\n')
  }
  if (task === 'bio') {
    return [
      header, '', 'Professional Biography — Draft', '',
      `${p.full_name || '[Full name]'} is listed on the WTC Accra Marketplace as ${p.job_title || '[professional title]'}.`,
      `Country: ${p.country || '[country]'}.`,
      org ? `Associated organization: ${org.name}.` : 'Add an organization and professional achievements to complete this profile.',
      '', 'Professional Focus',
      `Marketplace interests and sectors: ${sectors}.`,
      `Recorded investment mandates: ${record.own_mandates.length}.`,
      '', 'To complete: provide verified years of experience, qualifications, achievements and preferred professional tone.',
    ].join('\n')
  }
  if (task === 'report') {
    return [
      header, '', 'Member Activity Report (Limited Scope)', `Generated: ${new Date().toISOString().slice(0, 10)}`,
      '', ...overview, '', 'Funding and Investment Activities',
      `Published Business Deals (seeking capital): ${seeking.length}`,
      `Published Investor Deals (offering capital): ${investing.length}`,
      'The stated amounts below are not summed across currencies and do not represent verified completed transactions.',
      '', 'Published Listings', ...(listingDetails.length ? listingDetails : ['No published listings were returned for this account.']),
      '', 'Investment Mandates',
      ...record.own_mandates.map(m => `• ${m.title} — ${m.sectors.join(', ') || 'no sectors'}, ${dollars(m.ticket_min, m.currency)} to ${dollars(m.ticket_max, m.currency)}.`),
      '', 'Limitations',
      'This report covers only your authorized account records and is not a platform-wide financial audit, verified closing report or investment recommendation.',
    ].join('\n')
  }
  if (task === 'summary') {
    return [
      header, '', 'Your WTC Accra Marketplace Summary', '',
      ...overview, '', 'Sector Focus', sectors,
      '', 'Recent Published Opportunities', ...(listingDetails.length ? listingDetails.slice(0, 5) : ['No published opportunities returned.']),
      '', 'Suggested Next Actions',
      'Review your profile, verify your organization if required, and explore the Matches and Listings sections.',
      'This summary uses the currently available account records, not external research.',
    ].join('\n')
  }
  if (task === 'news') {
    const current = active[0]
    return [
      header, '', 'News / Marketplace Announcement — Draft for Editorial Review',
      '', 'Suggested headline',
      current ? `${org?.name || p.full_name || 'Marketplace Member'} shares ${current.title} on WTC Accra Marketplace` : 'An update from our WTC Accra Marketplace participation',
      '', 'Article Draft',
      current ? `${org?.name || p.full_name || 'A marketplace member'} has listed the opportunity “${current.title}” on the WTC Accra Marketplace. The listing relates to the ${current.sector} sector in ${current.country}. ${current.summary}` : 'This announcement requires a verified business event, an approved opportunity or information from the member. No specific news event is currently recorded.',
      '', 'Information to Verify Before Publication',
      'Event date, authorized quote, verified figures, contact person, partner permissions and publication approval.',
      '', 'This is a draft, not a published news article. No live internet fact-checking was performed.',
    ].join('\n')
  }

  const q = query.toLowerCase()
  if (/\b(report|summary|summari[sz]e|overview|statistics|kpi|my data)\b/i.test(q)) return freePlatformAgent('summary', query, record)
  if (/\b(my company|organization|organisation|profile|biograph|bio)\b/i.test(q)) return [
    `${p.full_name || 'Member'} — ${p.participant_type || 'member'}; account verification: ${p.verification_status || 'unknown'}.`,
    ...record.organizations.map(o => `Organization: ${o.name}. ${o.description || 'No description provided.'}`),
    `You have ${active.length} published listings and ${record.own_mandates.length} saved mandates.`,
    'Choose Company profile or Professional biography to prepare a document.',
  ].join('\n')
  if (/\b(match|invest|deal|fund|opportunit|listing|sector)\b/i.test(q)) return [
    `Based on your own WTC Accra Marketplace records, you have ${active.length} published opportunities and ${record.own_mandates.length} investment mandates.`,
    ...listingDetails.slice(0, 8),
    'To search other permitted public listings or qualified matches, open /dashboard/opportunities or /dashboard/matches. This free agent does not access confidential deals or generate speculative matches.',
  ].join('\n')
  const relevant = findPages(q, ['public', 'member'])
  if (relevant.length) return ['Here are the most relevant WTC Accra Marketplace pages:', ...relevant.map(page => `${page.title}: ${page.summary} — ${page.href}`), '', 'For an account-specific answer, ask about your listings, profile, organizations or mandates.'].join('\n')
  return [
    'I am the free WTC Accra Marketplace assistant. I can answer based on the platform guide and your permitted account records.',
    `Account: ${p.full_name || 'member'}; ${active.length} published opportunities, ${record.own_mandates.length} mandates.`,
    '', 'You can ask about memberships, investment listings, opportunities, verification, introductions, Deal Rooms, or request a profile, report or news draft.',
    '', PLATFORM_FACTS.slice(0, 650),
    '', 'For more conversational writing, you may optionally connect your own model API key. The free assistant remains usable without one.',
  ].join('\n')
}
