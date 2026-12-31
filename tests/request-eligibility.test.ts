import test from 'node:test'
import assert from 'node:assert/strict'
import { maySubmitAgain, requestDecision } from '../lib/requests/eligibility.ts'

test('self requests cannot be made for an investment or a deal', () => {
  assert.equal(requestDecision('member', 'member', []).allowed, false)
  assert.equal(requestDecision('', 'member', []).allowed, false)
})

test('one active request only: duplicate statuses are rejected', () => {
  for (const status of ['submitted', 'under_review', 'accepted', 'requested', 'approved', 'introduced', 'pending', 'declined', 'completed']) {
    assert.equal(requestDecision('investor', 'business', [status]).allowed, false, status)
    assert.equal(maySubmitAgain(status), false, status)
  }
})

test('withdrawn requests alone permit a fresh request', () => {
  assert.equal(requestDecision('investor', 'business', []).allowed, true)
  assert.equal(requestDecision('investor', 'business', ['withdrawn']).allowed, true)
  assert.equal(requestDecision('investor', 'business', ['withdrawn', 'withdrawn']).allowed, true)
  assert.equal(maySubmitAgain('withdrawn'), true)
  assert.equal(maySubmitAgain(null), true)
  assert.equal(requestDecision('investor', 'business', ['withdrawn', 'pending']).allowed, false)
})
