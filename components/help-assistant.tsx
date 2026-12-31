'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

type Turn = { role: 'user' | 'assistant'; text: string; links?: Array<{ href: string; title: string }>; escalate?: boolean }

const STAFF_SUGGESTIONS = ['How do I review matches?', 'How do I schedule a meeting?', 'How do I review a listing?', 'Where is the support desk?']
const SUGGESTIONS = ['How do I get verified?', 'Where do I pay for my plan?', 'How do I post a listing?', 'Why is the marketplace locked?', 'How do deal requests work?']

/* The help conversation. The button that opens it belongs to the floating dock,
   which also carries the language button and can be dragged, so this component
   renders the panel only. */
export function HelpAssistant({ signedIn = false, staffConsole = false, onClose }: { signedIn?: boolean; staffConsole?: boolean; onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([{ role: 'assistant', text: 'Hi! Ask me where to find anything on WTC Accra Hub, or how something works.' }])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const log = useRef<HTMLDivElement>(null)

  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' }) }, [turns])

  const ask = async (question: string) => {
    if (!question.trim() || busy) return
    setQ(''); setBusy(true)
    const history = turns.filter(t => t.text).map(t => ({ role: t.role, text: t.text }))
    setTurns(t => [...t, { role: 'user', text: question }])
    try {
      const r = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, history }) })
      const j = await r.json()
      setTurns(t => [...t, j.ok ? { role: 'assistant', text: j.answer, links: j.links, escalate: j.escalate } : { role: 'assistant', text: j.error ?? 'Something went wrong.' }])
    } catch { setTurns(t => [...t, { role: 'assistant', text: 'I could not reach the assistant. Try again in a moment.' }]) }
    setBusy(false)
  }

  const escalate = async () => {
    if (busy) return
    setBusy(true)
    const lastQ = [...turns].reverse().find(t => t.role === 'user')?.text ?? 'Question from the AI helper'
    const r = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'escalate', subject: lastQ.slice(0, 120), history: turns.map(t => ({ role: t.role, text: t.text })) }) })
    const j = await r.json()
    setTurns(t => [...t, { role: 'assistant', text: j.ok ? 'Sent to the WTC Accra team. They will reply under Support.' : (j.error ?? 'Could not send.'), links: j.ok || j.href === '/dashboard/support' ? [{ href: '/dashboard/support', title: 'Open Support' }] : [] }])
    setBusy(false)
  }

  return <section id="help-assistant" className="helper-panel" aria-label="Help assistant">
    <header className="helper-head"><span>WTC Accra helper</span><button type="button" onClick={onClose} aria-label="Close">×</button></header>
    {signedIn && <div className="helper-links" style={{ padding: '8px 14px' }}><Link href="/dashboard/ai-workspace">Open AI Workspace · reports, bios, news, PDF and Word →</Link></div>}
    <div className="helper-log" ref={log}>
      {turns.map((t, i) => <div key={i} className={`helper-msg helper-msg-${t.role === 'user' ? 'user' : 'bot'}`}>
        <span>{t.text}</span>
        {t.links && t.links.length > 0 && <div className="helper-links">{t.links.map(l => <Link key={l.href} href={l.href}>{l.title} →</Link>)}</div>}
        {t.escalate && signedIn && <div className="helper-links"><button type="button" className="button button-outline" onClick={escalate} disabled={busy}>Send this to the WTC Accra team</button></div>}
        {t.escalate && !signedIn && <div className="helper-links"><Link href="/login">Sign in to contact the team →</Link><Link href="/contact">Contact page →</Link></div>}
      </div>)}
      {busy && <div className="helper-msg helper-msg-bot">Thinking…</div>}
    </div>
    {turns.length <= 1 && <div className="helper-suggest">{(staffConsole ? STAFF_SUGGESTIONS : signedIn ? ['Show my matches', ...SUGGESTIONS] : SUGGESTIONS).map(s => <button key={s} type="button" onClick={() => ask(s)}>{s}</button>)}</div>}
    <form className="helper-form" onSubmit={e => { e.preventDefault(); ask(q) }}>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask a question…" aria-label="Your question" />
      <button type="submit" disabled={busy || !q.trim()}>Ask</button>
    </form>
  </section>
}
