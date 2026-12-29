'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

/** Scrolls within the thread, not the page. The indicator appears briefly
 * when history is scrollable and reappears on interaction or new messages. */
export function DealMessageViewport({ children, latestId }: { children: ReactNode; latestId: string | null }) {
  const viewport = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [hasHistory, setHasHistory] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const [showCue, setShowCue] = useState(false)
  const initialized = useRef(false)

  const refresh = useCallback(() => {
    const el = viewport.current
    if (!el) return
    const overflow = el.scrollHeight > el.clientHeight + 4
    setHasHistory(overflow)
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 32)
  }, [])

  const hint = useCallback(() => {
    setShowCue(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setShowCue(false), 3200)
  }, [])

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    // Initial visit starts with newest messages; later updates leave readers
    // viewing older messages in place unless already at the bottom.
    const wasAtBottom = !initialized.current || el.scrollHeight - el.scrollTop - el.clientHeight < 40
    if (wasAtBottom) el.scrollTop = el.scrollHeight
    initialized.current = true
    refresh()
    if (el.scrollHeight > el.clientHeight + 4) hint()
  }, [latestId, refresh, hint])

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh)
    if (observer) observer.observe(el)
    return () => { observer?.disconnect(); if (hideTimer.current) clearTimeout(hideTimer.current) }
  }, [refresh])

  return <div className="deal-scroll-frame">
    <div ref={viewport} className="deal-messages deal-messages-scroll" role="log" aria-label="Deal room message history" aria-live="polite" onScroll={() => { refresh(); hint() }} onPointerEnter={() => { refresh(); hint() }}>
      {children}
    </div>
    {hasHistory && <button type="button" className={`deal-scroll-cue${showCue ? ' deal-scroll-cue-visible' : ''}`} aria-label={atBottom ? 'Scroll to earlier messages' : 'Scroll to newest messages'} title={atBottom ? 'Earlier messages' : 'Newest messages'} onFocus={hint} onClick={() => { const el = viewport.current; if (!el) return; el.scrollTo({ top: atBottom ? 0 : el.scrollHeight, behavior: 'smooth' }); hint() }}>
      {atBottom ? '↑' : '↓'} <span className="sr-only">{atBottom ? 'Earlier' : 'Latest'}</span>
    </button>}
  </div>
}

/** Grows until the composer reaches a comfortable part of the viewport. */
export function DealMessageComposer() {
  const input = useRef<HTMLTextAreaElement>(null)
  const resize = useCallback(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }, [])
  return <textarea ref={input} name="body" rows={2} maxLength={5000} required onInput={resize} className="deal-compose-input" placeholder="Write a message to everyone in this room…" aria-label="Deal room message" />
}
