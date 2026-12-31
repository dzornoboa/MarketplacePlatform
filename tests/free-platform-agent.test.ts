import test from 'node:test'
import assert from 'node:assert/strict'
import { freePlatformAgent, type LocalAgentRecord } from '../lib/ai/free-platform-agent.ts'
import { isModelProvider } from '../lib/ai/user-model-provider.ts'

const profile: LocalAgentRecord = {
  profile: { full_name: 'Example Account', job_title: 'Director', country: 'Ghana', participant_type: 'investor', verification_status: 'verified' },
  organizations: [{ name: 'Example Enterprise', description: 'Food logistics and storage', country: 'Ghana', city: 'Accra' }],
  own_listings: [
    { title: 'Food storage initiative', summary: 'Cold chain project', sector: 'Agriculture', country: 'Ghana', status: 'published', intent: 'seeking_investment', capital_required: 2000000, currency: 'USD' },
    { title: 'Investment offer', summary: 'Capital available', sector: 'Energy', country: 'Ghana', status: 'published', intent: 'offering_investment', capital_required: 4000000, currency: 'USD' },
  ],
  own_mandates: [{ title: 'Investment mandate', sectors: ['Agriculture'], geographies: ['Ghana'], ticket_min: 500000, ticket_max: 5000000, currency: 'USD', active: true }],
}
test('free agent creates fact-grounded profile without external model key', () => {
  const result = freePlatformAgent('profile', 'Write a company profile', profile)
  assert.match(result, /Example Enterprise/)
  assert.match(result, /Food logistics and storage/)
  assert.match(result, /Published opportunities: 2/)
})
test('free agent distinguishes business seeking and investor offering deals', () => {
  const result = freePlatformAgent('report', 'Create report', profile)
  assert.match(result, /Published Business Deals \(seeking capital\): 1/)
  assert.match(result, /Published Investor Deals \(offering capital\): 1/)
})
test('unrelated requests receive a scope boundary', () => {
  assert.match(freePlatformAgent('chat', 'Give me a recipe for cooking dinner', profile), /Marketplace AI Assistant/)
})
test('user provider choices are explicit, no hidden paid model', () => {
  assert.equal(isModelProvider('groq'), true)
  assert.equal(isModelProvider('gemini'), true)
  assert.equal(isModelProvider('openai'), true)
  assert.equal(isModelProvider('anthropic'), true)
  assert.equal(isModelProvider('native-free'), false)
})
