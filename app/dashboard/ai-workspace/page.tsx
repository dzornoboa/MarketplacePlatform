import { requireUserProfile } from '@/lib/auth/guards'
import { AiWorkspace } from '@/components/ai-workspace'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'WTC Accra AI Workspace' }

export default async function AiWorkspacePage() {
  await requireUserProfile()
  return <div className="page-stack">
    <div>
      <p className="eyebrow">WTC Accra Marketplace</p>
      <h1>AI Workspace</h1>
      <p className="muted">Ask platform questions, create business profiles and biographies, summarize your marketplace activity and draft reports or news. Edit the result before exporting a PDF or Word document.</p>
    </div>
    <AiWorkspace />
  </div>
}
