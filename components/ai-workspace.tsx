'use client'

import { useEffect, useRef, useState } from 'react'
import { WORKSPACE_LABELS, type WorkspaceTask } from '@/lib/ai/workspace-policy'
import type { ModelProvider } from '@/lib/ai/user-model-provider'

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
  const [engine, setEngine] = useState<'native-free' | ModelProvider>('native-free')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [mcpEndpoints, setMcpEndpoints] = useState<string[]>([])
  const [mcpEndpoint, setMcpEndpoint] = useState('')
  const [mcpToken, setMcpToken] = useState('')
  const [mcpTools, setMcpTools] = useState<Array<{ name: string; description?: string }>>([])
  const [mcpSelected, setMcpSelected] = useState('')
  const [mcpArguments, setMcpArguments] = useState('{}')
  const [mcpResult, setMcpResult] = useState('')
  const [mcpBusy, setMcpBusy] = useState(false)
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
    void fetch('/api/ai-workspace/mcp', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then(r => { if (r?.ok && Array.isArray(r.endpoints)) setMcpEndpoints(r.endpoints) })
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (task !== 'chat') { setHistory([]); setDraft(''); setSources([]) }
    setError('')
    setMessage('')
    setTitle(WORKSPACE_LABELS[task])
  }, [task])
  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' })
  }, [history])

  const queryMcp = async (action: 'list' | 'call') => {
    if (!mcpEndpoint || mcpBusy) return
    setMcpBusy(true); setError('')
    try {
      let args: object = {}
      if (action === 'call') {
        const parsed = JSON.parse(mcpArguments)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('MCP tool arguments must be a JSON object.')
        args = parsed
      }
      const response = await fetch('/api/ai-workspace/mcp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: mcpEndpoint, token: mcpToken, action, tool: mcpSelected, arguments: args }),
      })
      const data = await response.json()
      if (!response.ok || !data.ok) throw new Error(data.error || 'MCP request failed.')
      if (action === 'list') { setMcpTools(data.tools ?? []); setMcpSelected(''); setMcpResult(`Found ${data.tools?.length ?? 0} approved read-only tools. ${data.blocked ?? 0} other tools excluded.`) }
      else setMcpResult(String(data.result || 'No tool output.'))
    } catch (err) { setError(err instanceof Error ? err.message : 'MCP request failed.') }
    finally { setMcpBusy(false) }
  }

  const generate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const question = message.trim()
    if (!question || pending) return
    if (engine !== 'native-free' && !apiKey.trim()) { setError('Enter your provider API key or choose Free Platform Agent.'); return }
    setError(''); setPending(true)
    try {
      const res = await fetch('/api/ai-workspace', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task, message: question, history: task === 'chat' ? history.slice(-8) : [], provider: engine, apiKey: engine === 'native-free' ? undefined : apiKey.trim(), model: modelName.trim() || undefined }),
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
      <details className="ai-provider-settings">
        <summary>AI Engine & Connections — Free by default</summary>
        <div className="form-stack" style={{ paddingTop: 12 }}>
          <label htmlFor="ai-engine">Agent mode</label>
          <select id="ai-engine" value={engine} onChange={e => { setEngine(e.target.value as typeof engine); setApiKey(''); setModelName('') }}>
            <option value="native-free">WTC Accra Free Platform Agent — no API key</option>
            <option value="groq">Groq — use your own API key (free tier may be available)</option>
            <option value="gemini">Google Gemini — use your own API key (free tier may be available)</option>
            <option value="openai">OpenAI API — use your own API key</option>
            <option value="anthropic">Anthropic API — use your own API key</option>
          </select>
          {engine !== 'native-free' && <>
            <label htmlFor="ai-key">Your provider API key (used for this session only)</label>
            <input id="ai-key" type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="Paste your provider API key" />
            <label htmlFor="ai-model">Model ID (optional)</label>
            <input id="ai-model" type="text" maxLength={90} value={modelName} onChange={e => setModelName(e.target.value)} placeholder="Use provider's default model" />
            <p className="field-help">Your API key stays in this browser page's memory and is sent only with each generation request to the server, which forwards it to your selected provider. It is not saved in your Marketplace account. Provider fees and limits are yours; a ChatGPT subscription is not an OpenAI API key.</p>
          </>}
          <h3>Connect approved MCP tools</h3>
          {mcpEndpoints.length === 0
            ? <p className="field-help">No external MCP endpoints are approved yet. A WTC Accra administrator can add trusted Streamable HTTP URLs using AI_APPROVED_MCP_ENDPOINTS. Arbitrary MCP endpoints and ChatGPT account plugins cannot be connected directly for security reasons.</p>
            : <>
              <label htmlFor="ai-mcp-endpoint">Approved MCP server</label>
              <select id="ai-mcp-endpoint" value={mcpEndpoint} onChange={e => { setMcpEndpoint(e.target.value); setMcpTools([]); setMcpSelected('') }}>
                <option value="">Select an approved connector</option>
                {mcpEndpoints.map(url => <option key={url} value={url}>{url}</option>)}
              </select>
              <label htmlFor="ai-mcp-key">MCP access token (if required)</label>
              <input id="ai-mcp-key" type="password" value={mcpToken} autoComplete="off" onChange={e => setMcpToken(e.target.value)} />
              <button type="button" className="button button-outline" disabled={!mcpEndpoint || mcpBusy} onClick={() => void queryMcp('list')}>{mcpBusy ? 'Connecting…' : 'Connect & List Read-only Tools'}</button>
              {mcpTools.length > 0 && <>
                <label htmlFor="ai-mcp-tool">Read-only tool</label>
                <select id="ai-mcp-tool" value={mcpSelected} onChange={e => setMcpSelected(e.target.value)}>
                  <option value="">Select tool</option>
                  {mcpTools.map(tool => <option key={tool.name} value={tool.name}>{tool.name} — {tool.description?.slice(0, 80)}</option>)}
                </select>
                <label htmlFor="ai-mcp-args">Tool arguments (JSON object)</label>
                <textarea id="ai-mcp-args" value={mcpArguments} onChange={e => setMcpArguments(e.target.value)} rows={3} />
                <button type="button" className="button button-outline" disabled={!mcpSelected || mcpBusy} onClick={() => void queryMcp('call')}>{mcpBusy ? 'Running…' : 'Run Read-only Tool'}</button>
              </>}
              {mcpResult && <textarea readOnly aria-label="MCP tool output" rows={5} value={mcpResult} />}
              <p className="field-help">MCP tools run only when you explicitly click. Tool outputs are not automatically sent to your AI model. Only administrator-approved, explicitly read-only tools are permitted.</p>
            </>}
        </div>
      </details>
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
      <p className="field-help">The free Platform Agent works without sending data to a model provider. When you opt into another provider, your request and permitted account data are sent to that provider. Avoid entering personal secrets or confidential third-party information. The assistant cannot publish, approve deals, send messages or perform payments. Live internet research is not included in the free agent.</p>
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
