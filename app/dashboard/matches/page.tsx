import { requireUserProfile } from '@/lib/auth/guards'
import { humanize } from '@/lib/auth/access'
import { money, date } from '@/lib/format'
import { BrandCircle } from '@/components/brand'
import { updateMatchStatus, refreshMatches } from './actions'
import { requestIntroduction } from '../introductions/actions'
import { SubmitButton } from '@/components/submit-button'

export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function MatchesPage({ searchParams }: Props) {
  const { supabase, profile } = await requireUserProfile()
  const params = await searchParams
  const error = typeof params.error === 'string' ? params.error : null
  const message = typeof params.message === 'string' ? params.message : null

  // Never mutate matching records during a page read: failed/slow refreshes must not
  // break the dashboard or obscure previously saved matches.
  const { data: matches, error: matchesError } = await supabase.from('matches').select('*').eq('user_id', profile.id).order('score', { ascending: false })
  const oppIds = [...new Set((matches ?? []).map(m => m.opportunity_id))]
  const [{ data: opportunities, error: opportunitiesError }, { data: teasers, error: teasersError }] = oppIds.length
    ? await Promise.all([supabase.from('opportunities').select('*').in('id', oppIds), supabase.rpc('public_listing_teasers', { max_rows: 200 })])
    : [{ data: [], error: null }, { data: [], error: null }]
  const oppById = new Map((opportunities ?? []).map(o => [o.id, o]))
  // Without marketplace access RLS hides the listing; the teaser still names it.
  const teaserById = new Map((teasers ?? []).map(t => [t.id, t]))
  const { data: myIntroductions } = await supabase.from('introductions')
    .select('opportunity_id,status,created_at').eq('requester_id', profile.id)
    .order('created_at', { ascending: true })
  const introductionByDeal = new Map((myIntroductions ?? []).map(r => [r.opportunity_id, r.status]))
  const live = (matches ?? []).filter(m => m.status !== 'dismissed')
  const dismissed = (matches ?? []).filter(m => m.status === 'dismissed')

  return <div className="page-stack">
    <div>
      <p className="eyebrow">Curated for you</p>
      <h1>Matches</h1>
      <p className="muted">Published opportunities scored automatically against your investment mandate or buying requirements (sector, geography and ticket size), plus any the WTC Accra trade desk adds by hand. Direct connection stays locked until you request access and WTC Accra approves it.</p>
    </div>
    {error && <div className="alert alert-error">{error}</div>}
    {message && <div className="alert alert-success">{message}</div>}

    {matchesError && <p className="alert alert-error" role="alert">Recommendations could not be loaded right now. Please retry later.</p>}
    <form action={refreshMatches} className="match-refresh-form"><p className="field-help">Recommendations are based on your saved mandate and approved opportunities.</p><SubmitButton pendingLabel="Refreshing…" className="button button-outline">Refresh recommendations</SubmitButton></form>
    {(opportunitiesError || teasersError) && <p className="alert alert-error" role="alert">Some listing details could not be loaded. Refresh the page to try again.</p>}

    {live.length === 0 && !matchesError
      ? <section className="card empty-state">
          <BrandCircle />
          <h2>No matches yet</h2>
          <p>Add an investment mandate or buying requirement and matches are generated automatically as listings are published.</p>
          <a className="button button-primary" href="/dashboard/mandate">Set your mandate</a>
        </section>
      : live.length > 0 && <div className="opportunity-list">{live.map(match => {
          const opportunity = oppById.get(match.opportunity_id)
          const teaser = teaserById.get(match.opportunity_id)
          return <article className="card opportunity-card" key={match.id}>
            <div className="opportunity-head">
              <div>
                <span className={`status-dot status-match-${match.status}`}>{humanize(match.status)}</span>
                <h3><a href={`/opportunities/${match.opportunity_id}`}>{opportunity?.title ?? teaser?.title ?? 'Opportunity'}</a></h3>
                {opportunity
                  ? <p className="muted">{opportunity.sector} · {opportunity.city ? `${opportunity.city}, ` : ''}{opportunity.country} · {humanize(opportunity.kind)}</p>
                  : teaser && <p className="muted">{teaser.sector} · {teaser.country} · {humanize(teaser.kind)} · <a className="arrow-link" href="/dashboard/billing">subscribe to see the figures and bid →</a></p>}
              </div>
              <div className="opportunity-figures">
                <strong>{match.score}<small>/100</small></strong>
                <span>Match score</span>
              </div>
            </div>
            {(opportunity?.summary ?? teaser?.teaser) && <p>{opportunity?.summary ?? teaser?.teaser}</p>}
            {match.rationale && <p className="field-help">Why this was matched: {match.rationale}</p>}
            {opportunity && <dl className="detail-grid detail-grid-two">
              <div><dt>Capital required</dt><dd>{money(opportunity.capital_required, opportunity.currency)}</dd></div>
              <div><dt>Deadline</dt><dd>{date(opportunity.deadline)}</dd></div>
            </dl>}
            <div className="button-row">
              {opportunity?.owner_user_id === profile.id
                ? <span className="field-help">Your own listing · cannot request access</span>
                : introductionByDeal.has(match.opportunity_id) && introductionByDeal.get(match.opportunity_id) !== 'withdrawn'
                ? <span className="field-help">Access request: {humanize(introductionByDeal.get(match.opportunity_id))}. Track or withdraw it under Introductions.</span>
                : <form action={requestIntroduction}>
                    <input type="hidden" name="opportunityId" value={match.opportunity_id} />
                    <input type="hidden" name="note" value={match.rationale ? `Matched by WTC Accra: ${match.rationale}` : 'I would like WTC Accra to unlock this matched connection.'} />
                    <SubmitButton pendingLabel="Requesting…">{introductionByDeal.get(match.opportunity_id) === 'withdrawn' ? 'Request Access Again' : 'Request Match Access'}</SubmitButton>
                  </form>}
              <form action={updateMatchStatus}>
                <input type="hidden" name="matchId" value={match.id} />
                {match.status !== 'shortlisted' && <button className="button button-outline" name="status" value="shortlisted">Shortlist</button>}
                <button className="button button-danger" name="status" value="dismissed">Dismiss</button>
              </form>
            </div>
          </article>
        })}</div>}

    {dismissed.length > 0 && <section className="card">
      <h2>Dismissed ({dismissed.length})</h2>
      <div className="history-list">{dismissed.map(match => <div key={match.id}>
        <strong>{oppById.get(match.opportunity_id)?.title ?? teaserById.get(match.opportunity_id)?.title ?? 'Opportunity'}</strong>
        <span>Score {match.score}</span>
      </div>)}</div>
    </section>}
  </div>
}
