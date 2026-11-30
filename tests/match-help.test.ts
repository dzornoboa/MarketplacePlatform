import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isMatchRequest, matchSuggestions } from '../lib/ai/match-help.ts'
import { findPages } from '../lib/ai/platform-map.ts'

const solar = { id: 'solar', title: 'Solar expansion', sector: 'Energy', country: 'Ghana', kind: 'investment', intent: 'raise_capital', category: null, tags: ['renewable'], minimum_ticket_usd: 200_000 }
const candidates = [
  { score: 80, opportunity: solar },
  { score: 95, opportunity: { ...solar, id: 'large', minimum_ticket_usd: 1_000_000 } },
  { score: 90, opportunity: { ...solar, id: 'unknown', minimum_ticket_usd: null } },
  { score: 99, opportunity: { ...solar, id: 'food', title: 'Food exports', sector: 'Agriculture', tags: [], minimum_ticket_usd: 100_000 } },
]

test('matching help filters by USD budget and interest and preserves score ordering otherwise', () => {
  assert.deepEqual(matchSuggestions('Show solar opportunities under USD 500k', candidates).map(m => m.opportunity.id), ['solar'])
  assert.deepEqual(matchSuggestions('Show my matches', candidates).map(m => m.opportunity.id), ['food', 'large', 'unknown'])
  assert.equal(matchSuggestions('Find mining opportunities', candidates).length, 0)
  assert.equal(isMatchRequest('Show solar opportunities under USD 500k'), true)
  assert.equal(isMatchRequest('How does matchmaking work?'), false)
})

test('staff FAQs respect audience and capability gates before ranking', () => {
  const question = 'How do I schedule a meeting?'
  assert.ok(findPages(question, ['public', 'member', 'staff']).some(page => page.href === '/admin/introductions'))
  assert.ok(!findPages(question, ['public', 'member', 'staff'], page => page.href !== '/admin/introductions').some(page => page.href === '/admin/introductions'))
  assert.ok(!findPages(question, ['public', 'member']).some(page => page.href.startsWith('/admin')))
})
