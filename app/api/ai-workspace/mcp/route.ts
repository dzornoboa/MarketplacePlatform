import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/security/throttle'

export const dynamic = 'force-dynamic'
export const maxDuration = 35

type MCPTool = { name: string; description?: string; inputSchema?: unknown; annotations?: { readOnlyHint?: boolean } }
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status })
const safeEndpoint = (raw: string): boolean => {
  try {
    const url = new URL(raw)
    const hostname = url.hostname.toLowerCase()
    return url.protocol === 'https:' && url.port === '' && !url.username && !url.password &&
      !url.hash && !url.search &&
      /^[a-z0-9.-]+$/.test(hostname) && hostname.includes('.') &&
      !hostname.endsWith('.local') && !hostname.endsWith('.internal') &&
      !hostname.endsWith('.localhost') && !hostname.endsWith('.test') &&
      !hostname.endsWith('.example') && !/^\\d/.test(hostname) &&
      !hostname.includes('metadata') && hostname !== 'localhost'
  } catch { return false }
}
const configured = () => (process.env.AI_APPROVED_MCP_ENDPOINTS || '')
  .split(',').map(s => s.trim()).filter(safeEndpoint)
const approvedTools = () => new Set((process.env.AI_APPROVED_MCP_READONLY_TOOLS || '')
  .split(',').map(s => s.trim()).filter(Boolean))
export async function GET() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims?.sub) return fail('Sign in required.', 401)
  // Publish only approved URLs, never configured tokens.
  return NextResponse.json({ ok: true, endpoints: configured() }, { headers: { 'Cache-Control': 'no-store' } })
}

async function jsonRPC(url: string, key: string, payload: object, signal: AbortSignal, session?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-11-25',
  }
  if (key) headers.authorization = `Bearer ${key}`
  if (session) headers['Mcp-Session-Id'] = session
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal, redirect: 'error', cache: 'no-store' })
  if (!res.ok) throw new Error(`MCP server returned HTTP ${res.status}.`)
  const contentType = res.headers.get('content-type') || ''
  const body = (await res.text()).slice(0, 55000)
  let data: any
  if (contentType.includes('text/event-stream')) {
    const events = body.split(/\n\n+/)
    const frames = events.map(chunk => chunk.split(/\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('')).filter(Boolean)
    for (const frame of frames) {
      try { const parsed = JSON.parse(frame); if (parsed.result || parsed.error) { data = parsed; break } } catch {}
    }
  } else {
    try { data = JSON.parse(body) } catch { throw new Error('MCP returned an unsupported response format.') }
  }
  if (!data || data.error) throw new Error('MCP request was declined. Check provider access and approved tools.')
  return { result: data.result, session: res.headers.get('mcp-session-id') || session || '' }
}
export async function POST(request: Request) {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()
  const uid = !error && data?.claims?.sub ? String(data.claims.sub) : ''
  if (!uid) return fail('Sign in required.', 401)
  const { data: profile } = await supabase.from('profiles').select('system_role,account_status,password_change_required').eq('id', uid).maybeSingle()
  if (!profile || ['suspended', 'disabled'].includes(profile.account_status) || profile.password_change_required) return fail('Account unavailable.', 403)
  if (profile.system_role !== 'user' && data?.claims?.aal !== 'aal2') return fail('Staff MFA required.', 403)
  if (!(await allow('ai_mcp', 10, 600, uid))) return fail('Too many MCP requests.', 429)
  const input = await request.json().catch(() => null) as {
    endpoint?: unknown; token?: unknown; action?: unknown; tool?: unknown; arguments?: unknown
  } | null
  const endpoint = input && typeof input.endpoint === 'string' ? input.endpoint : ''
  const allowlist = configured()
  if (!endpoint || !allowlist.includes(endpoint) || !safeEndpoint(endpoint)) return fail('This MCP endpoint has not been approved by WTC Accra administrators.', 403)
  const token = typeof input?.token === 'string' ? input.token : ''
  if (token.length > 600 || /[\r\n]/.test(token)) return fail('Invalid connector token.', 400)
  if (input?.action !== 'list' && input?.action !== 'call') return fail('Unsupported MCP action.', 400)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 26000)
  try {
    const handshake = await jsonRPC(endpoint, token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'wtc-accra-ai-workspace', version: '1.0' },
    } }, controller.signal)
    const session = handshake.session
    // Notifications do not have a JSON-RPC response. Most servers allow
    // direct tool requests after initialize, while server sessions remain valid.
    const listed = await jsonRPC(endpoint, token, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, controller.signal, session)
    const all = (Array.isArray(listed.result?.tools) ? listed.result.tools : []) as MCPTool[]
    const manuallyApproved = approvedTools()
    const readonly = all.filter(t => manuallyApproved.has(t.name) && t.annotations?.readOnlyHint === true && /^[a-zA-Z][\w.\/-]{0,100}$/.test(t.name))
    if (input.action === 'list') return NextResponse.json({
      ok: true, tools: readonly.slice(0, 25).map(t => ({ name: t.name, description: (t.description || '').slice(0, 250), inputSchema: t.inputSchema })),
      blocked: all.length - readonly.length,
    })
    const name = typeof input.tool === 'string' ? input.tool : ''
    if (!readonly.some(t => t.name === name)) return fail('This MCP tool has not passed WTC Accra administrator approval and read-only verification.', 403)
    const args = input.arguments
    // Never auto-populate tool arguments with sensitive platform context.
    if (!args || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 3000) return fail('Tool arguments must be a small JSON object.', 400)
    const result = await jsonRPC(endpoint, token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }, controller.signal, session)
    return NextResponse.json({ ok: true, result: JSON.stringify(result.result).slice(0, 12000) }, {
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    })
  } catch (err) {
    console.warn('Approved MCP read failed:', err instanceof Error ? err.name : 'unknown')
    return fail('The MCP connection could not complete. Check the approved server, authorization and protocol support.', 502)
  } finally {
    clearTimeout(timeout)
  }
}
