import { NextResponse } from 'next/server'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/security/throttle'
import { cleanDraft } from '@/lib/ai/workspace-policy'

export const dynamic = 'force-dynamic'

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const b of bytes) {
    crc ^= b
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** Minimal Office Open XML ZIP writer (store mode, no additional dependency).
 * All document content is XML escaped; no macros, images or external links. */
function zip(entries: Array<[string, string]>) {
  const enc = new TextEncoder()
  const local: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const u16 = (v: DataView, pos: number, n: number) => v.setUint16(pos, n, true)
  const u32 = (v: DataView, pos: number, n: number) => v.setUint32(pos, n >>> 0, true)
  for (const [name, text] of entries) {
    const filename = enc.encode(name), content = enc.encode(text), crc = checksum(content)
    const lh = new Uint8Array(30 + filename.length)
    const lv = new DataView(lh.buffer)
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800)
    u32(lv, 14, crc); u32(lv, 18, content.length); u32(lv, 22, content.length)
    u16(lv, 26, filename.length); lh.set(filename, 30)
    local.push(lh, content)
    const ch = new Uint8Array(46 + filename.length)
    const cv = new DataView(ch.buffer)
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800)
    u32(cv, 16, crc); u32(cv, 20, content.length); u32(cv, 24, content.length)
    u16(cv, 28, filename.length); u32(cv, 42, offset); ch.set(filename, 46)
    central.push(ch); offset += lh.length + content.length
  }
  const csize = central.reduce((n, x) => n + x.length, 0)
  const footer = new Uint8Array(22), dv = new DataView(footer.buffer)
  u32(dv, 0, 0x06054b50); u16(dv, 8, entries.length); u16(dv, 10, entries.length)
  u32(dv, 12, csize); u32(dv, 16, offset)
  const parts = [...local, ...central, footer]
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0))
  let cursor = 0
  for (const part of parts) { out.set(part, cursor); cursor += part.length }
  return out
}

function wordDoc(title: string, body: string, generatedAt: string): Uint8Array {
  const paragraphs = [title, 'WTC Accra Marketplace | AI-assisted draft | ' + generatedAt, ...body.split('\n')]
    .map((line, i) => `<w:p><w:pPr>${i === 0 ? '<w:pStyle w:val="Title"/>' : ''}</w:pPr><w:r><w:t xml:space="preserve">${esc(line || ' ')}</w:t></w:r></w:p>`).join('')
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr/></w:body></w:document>`
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', doc],
  ])
}

async function pdfDoc(title: string, body: string, generatedAt: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const W = 595, H = 842, margin = 52, lineHeight = 16
  let page = pdf.addPage([W, H])
  let y = H - margin
  const write = (s: string, size = 10, header = false) => {
    if (y < 70) { page = pdf.addPage([W, H]); y = H - margin }
    const font = header ? bold : regular
    const safe = s.replace(/[^\x20-\x7E]/g, '?')
    page.drawText(safe || ' ', { x: margin, y, size, font, color: rgb(0.08, 0.22, 0.37) })
    y -= header ? 25 : lineHeight
  }
  write('WTC ACCRA MARKETPLACE', 13, true)
  write(title.slice(0, 75), 16, true)
  write('AI-assisted draft | ' + generatedAt, 9)
  y -= 12
  for (const raw of body.split('\n')) {
    if (!raw.trim()) { y -= 8; continue }
    const words = raw.trim().split(/\s+/)
    let line = ''
    for (const word of words) {
      const safeWord = word.replace(/[^\x20-\x7E]/g, '?')
      const next = line ? line + ' ' + safeWord : safeWord
      if (regular.widthOfTextAtSize(next, 10) > W - margin * 2 && line) { write(line); line = safeWord }
      else line = next
      if (line.length > 110) { write(line.slice(0, 105)); line = line.slice(105) }
    }
    if (line) write(line)
  }
  return pdf.save()
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: auth, error } = await supabase.auth.getClaims()
  const id = !error && auth?.claims?.sub ? String(auth.claims.sub) : null
  if (!id) return fail('Sign in to export AI drafts.', 401)
  const { data: profile } = await supabase.from('profiles').select('account_status,password_change_required,system_role').eq('id', id).maybeSingle()
  if (!profile || ['disabled','suspended'].includes(profile.account_status) || profile.password_change_required) return fail('Account unavailable.', 403)
  if (profile.system_role !== 'user' && auth?.claims?.aal !== 'aal2') return fail('Staff MFA required.', 403)
  if (!(await allow('ai_export', 20, 600, id))) return fail('Too many exports. Try again later.', 429)
  const payload = await req.json().catch(() => null) as { title?: unknown; content?: unknown; format?: unknown } | null
  if (!payload || typeof payload.title !== 'string' || typeof payload.content !== 'string' || !['pdf','docx'].includes(String(payload.format))) return fail('Invalid export format or content.', 400)
  const title = cleanDraft(payload.title, 100) || 'Marketplace Report'
  const text = cleanDraft(payload.content, 25000)
  if (!text) return fail('Document is empty.', 400)
  const now = new Date().toISOString().slice(0, 10)
  const bytes = payload.format === 'docx' ? wordDoc(title, text, now) : await pdfDoc(title, text, now)
  const ext = payload.format === 'docx' ? 'docx' : 'pdf'
  return new Response(Buffer.from(bytes), { headers: {
    'Content-Type': ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
    'Content-Disposition': `attachment; filename="wtc-accra-ai-draft-${now}.${ext}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  } })
}
