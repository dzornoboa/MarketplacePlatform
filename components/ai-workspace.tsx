'use client'

import { useEffect, useRef, useState } from 'react'
import { WORKSPACE_LABELS, type WorkspaceTask } from '@/lib/ai/workspace-policy'

type Turn = { role: 'user' | 'assistant'; text: string }
const options: WorkspaceTask[] = ['chat', 'profile', 'bio', 'news', 'report', 'summary']
const prompts: Record<WorkspaceTask, string> = {
  chat: 'Ask about your listings, membership, verification, matches, or WTC Accra workflows…',
  profile: 'Create a professional company profile using my organization information.',
  bio: 'Write a professional biography for my WTC Accra marketplace profile.',
  news: 'Draft an article about my business opportunity. Do not invent dates, events or sources.',
  report: 'Prepare a concise report about my own published listings and investment mandate.',
  summary: 'Summarize the current information about my company, listings and investment interests.',
}

export function AiWorkspace() {
  const [task, setTask] = useState<WorkspaceTask>('chat')
  const [message, setMessage] = useState('')
  const [history, setHistory] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState('WTC Accra Marketplace Draft')
  const [sources, setSources] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const threadRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (task !== 'chat') { setHistory([]); setDraft(''); setSources([]) }
    setError('')
    setMessage('')
    setTitle(WORKSPACE_LABELS[task])
  }, [task])
  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' })
  }, [history])

  const generate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const question = message.trim()
    if (!question || pending) return
    setError(''); setPending(true)
    try {
      const res = await fetch('/api/ai-workspace', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task, message: question, history: task === 'chat' ? history.slice(-8) : [] }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || 'The AI service could not respond.')
      if (task === 'chat') {
        setHistory(old => [...old, { role: 'user' as const, text: question }, { role: 'assistant' as const, text: String(data.answer) }].slice(-30))
      }
      setDraft(data.answer)
      setSources(data.context || [])
      setMessage('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI request failed.')
    } finally { setPending(false) }
  }

  const exportDoc = async (format: 'pdf' | 'docx') => {
    if (!draft.trim() || exporting) return
    setExporting(true); setError('')
    try {
      const result = await fetch('/api/ai-workspace/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content: draft, format }),
      })
      if (!result.ok) { const data = await result.json(); throw new Error(data.error || 'Export failed.') }
      const blob = await result.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `wtc-accra-ai-draft.${format}`
      document.body.appendChild(link)
      link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { setError(e instanceof Error ? e.message : 'Export failed.') }
    finally { setExporting(false) }
  }

  return <div className="ai-workspace-layout">
    <section className="card ai-workspace-panel">
      <h2>What would you like to create?</h2>
      <div className="ai-workspace-tasks" role="group" aria-label="AI task">
        {options.map(option => <button key={option} type="button" className={`button ${task === option ? 'button-primary' : 'button-outline'}`} aria-pressed={task === option} onClick={() => setTask(option)}>{WORKSPACE_LABELS[option]}</button>)}
      </div>
      {task === 'chat' && history.length > 0 && <div className="ai-workspace-thread" ref={threadRef} role="log" aria-label="AI conversation">
        {history.map((turn, i) => <div key={i} className={`ai-workspace-turn ai-workspace-turn-${turn.role}`}><strong>{turn.role === 'user' ? 'You' : 'WTC Accra AI'}</strong><p>{turn.text}</p></div>)}
      </div>}
      <form onSubmit={generate} className="form-stack">
        <label htmlFor="ai-workspace-prompt">{task === 'chat' ? 'Your question' : 'Instructions for your draft'}</label>
        <textarea id="ai-workspace-prompt" rows={5} maxLength={3000} value={message} onChange={e => setMessage(e.target.value)} placeholder={prompts[task]} required />
        <div className="button-row">
          <button type="submit" className="button button-primary" disabled={pending || !message.trim()}>{pending ? 'Generating…' : task === 'chat' ? 'Send question' : 'Generate draft'}</button>
          {task === 'chat' && history.length > 0 && <button className="button button-outline" type="button" onClick={() => { setHistory([]); setDraft(''); setSources([]) }}>Clear conversation</button>}
        </div>
      </form>
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      <p className="field-help">Your request and selected permitted platform records are sent to the configured AI provider to generate a response. Avoid entering personal secrets or confidential third-party information. The assistant cannot publish, approve deals, send messages or perform payments. Live internet research is not yet connected.</p>
    </section>

    <section className="card ai-workspace-output">
      <div className="review-head">
        <div><p className="eyebrow">AI Content Studio</p><h2>Preview and edit</h2></div>
      </div>
      <label htmlFor="ai-workspace-title">Document title</label>
      <input id="ai-workspace-title" value={title} maxLength={100} onChange={e => setTitle(e.target.value)} />
      <label htmlFor="ai-workspace-draft">Editable generated content</label>
      <textarea id="ai-workspace-draft" className="ai-workspace-editor" rows={18} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Generate a response or document to see it here. You can edit it before exporting." />
      {sources.length > 0 && <p className="field-help">Platform context: {sources.join(' · ')}. Verify every fact before sharing.</p>}
      <div className="button-row">
        <button type="button" className="button button-outline" disabled={!draft.trim() || exporting} onClick={() => exportDoc('pdf')}>Download PDF</button>
        <button type="button" className="button button-outline" disabled={!draft.trim() || exporting} onClick={() => exportDoc('docx')}>Download Word (.docx)</button>
        <button type="button" className="button button-outline" disabled={!draft.trim()} onClick={() => void navigator.clipboard.writeText(draft)}>Copy text</button>
      </div>
      <p className="field-help">AI-assisted draft · Not a verified marketplace report or official WTC Accra statement until reviewed and approved.</p>
    </section>
  </div>
}
