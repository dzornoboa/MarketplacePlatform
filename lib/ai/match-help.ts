type MatchCandidate = {
  score: number
  opportunity: {
    id: string
    title: string
    sector: string
    country: string
    kind: string
    intent: string
    category: string | null
    tags: string[]
    minimum_ticket_usd: number | null
  }
}

const generic = new Set('show find recommend suggest match matches matching matchmaking best suitable relevant investment invest investor looking opportunities opportunity business businesses interested interest with about under between budget ticket size capital worth upto around please would which have should could what help want and the for not usd million billion thousand'.split(' '))

export function isMatchRequest(question: string) {
  return /\b(?:my (?:top |best )?matches|recommend (?:me )?(?:some )?(?:matches|opportunities)|(?:find|show|suggest)\b.{0,80}\b(?:matches|opportunities|businesses|deals)|match me|what can i invest in)\b/i.test(question)
}

export function matchSuggestions(question: string, candidates: MatchCandidate[]) {
  const usd = question.match(/(?:\bUSD\s*|US\$\s*|\$\s*)(\d[\d,]*(?:\.\d+)?)\s*(million|thousand|billion|[kmb]\b)?/i)
    ?? question.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(million|thousand|billion|[kmb]\b)?\s+USD\b/i)
  const multiplier = usd?.[2]?.[0].toLowerCase()
  const budget = usd ? Number(usd[1].replaceAll(',', '')) * (multiplier === 'b' ? 1e9 : multiplier === 'm' ? 1e6 : multiplier === 'k' || multiplier === 't' ? 1e3 : 1) : null
  const terms = [...new Set(question.toLowerCase().match(/[a-z]{3,}/g) ?? [])].filter(word => !generic.has(word))
  return candidates.flatMap(candidate => {
    const { opportunity } = candidate
    if (budget !== null && (opportunity.minimum_ticket_usd === null || opportunity.minimum_ticket_usd > budget)) return []
    const fields = [opportunity.title, opportunity.sector, opportunity.country, opportunity.kind, opportunity.intent, opportunity.category ?? '', ...opportunity.tags]
    const words = new Set(fields.join(' ').toLowerCase().match(/[a-z]{3,}/g) ?? [])
    const relevance = terms.filter(word => words.has(word)).length
    if (terms.length && !relevance) return []
    return [{ ...candidate, relevance }]
  }).sort((a, b) => b.relevance - a.relevance || b.score - a.score).slice(0, 3)
}
