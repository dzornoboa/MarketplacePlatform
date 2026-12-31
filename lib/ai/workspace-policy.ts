export const WORKSPACE_TASKS = ['chat', 'profile', 'bio', 'news', 'report', 'summary'] as const
export type WorkspaceTask = (typeof WORKSPACE_TASKS)[number]

export const WORKSPACE_LABELS: Record<WorkspaceTask, string> = {
  chat: 'Ask WTC Accra AI',
  profile: 'Company profile',
  bio: 'Professional biography',
  news: 'News draft',
  report: 'Marketplace report',
  summary: 'Summary',
}

export function isWorkspaceTask(value: unknown): value is WorkspaceTask {
  return typeof value === 'string' && (WORKSPACE_TASKS as readonly string[]).includes(value)
}

/* Only questions connected to the Hub's business purpose belong in this tool.
 * This is a user-experience classifier, never an authorization boundary. */
export function outOfScope(question: string): boolean {
  const q = question.toLowerCase()
  const unrelated = /\b(recipe|cooking dinner|football score|celebrity gossip|dating advice|weather forecast|horoscope|movie review|song lyrics|joke about|medical diagnosis|write malware)\b/i.test(q)
  const relevant = /\b(wtc|marketplace|platform|invest|fund|business|trade|export|import|deal|company|member|profile|report|bio|news|project|partner|finance|meeting|opportunit|sector|verification)\b/i.test(q)
  return unrelated && !relevant
}

export const OUT_OF_SCOPE_REPLY = 'I am the WTC Accra Marketplace AI Assistant. I help with this platform, trade, investment, business opportunities, profiles, reports and related public business research. I cannot answer unrelated general questions here. For broader information, consult reputable external sources; for a business-related question, tell me how it connects to your WTC Accra activity.'

export function cleanDraft(text: string, max = 25000): string {
  return text.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').slice(0, max).trim()
}
