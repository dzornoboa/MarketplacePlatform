import assert from 'node:assert/strict'
import test from 'node:test'
import { WORKSPACE_TASKS, isWorkspaceTask, outOfScope, cleanDraft, OUT_OF_SCOPE_REPLY } from '../lib/ai/workspace-policy.ts'

test('workspace supports only authorized task categories', () => {
  for (const task of WORKSPACE_TASKS) assert.equal(isWorkspaceTask(task), true)
  for (const task of ['delete_user','confirm_payment','approve_deal','admin','search_web',null,4]) assert.equal(isWorkspaceTask(task), false)
})

test('unrelated questions are redirected but trade and investment questions are accepted', () => {
  assert.equal(outOfScope('Can you give me a recipe for cooking dinner?'), true)
  assert.equal(outOfScope('Help me with export trade licensing for a food business'), false)
  assert.equal(outOfScope('Please summarize my investment mandate and listings'), false)
  assert.match(OUT_OF_SCOPE_REPLY, /WTC Accra Marketplace/)
})

test('drafts are bounded and null bytes removed', () => {
  assert.equal(cleanDraft('  Hello\u0000\r\n world  '), 'Hello\n world')
  assert.equal(cleanDraft('x'.repeat(300), 50).length, 50)
})
