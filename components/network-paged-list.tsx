'use client'

import { Children, useEffect, useState, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  label: string
  variant: 'cards' | 'history' | 'members'
  pageSize?: number
}

/** Independent, accessible pagination for each Network section.
 * Unlike the generic 40-item paginator, this keeps short account lists tidy. */
export function NetworkPagedList({ children, label, variant, pageSize = 8 }: Props) {
  const items = Children.toArray(children)
  const [page, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const activePage = Math.min(page, totalPages)
  const from = (activePage - 1) * pageSize
  useEffect(() => { if (page > totalPages) setPage(totalPages) }, [page, totalPages])

  const changePage = (next: number) => {
    setPage(Math.max(1, Math.min(totalPages, next)))
  }

  return <div className="network-paginated">
    <div className={variant === 'history' ? 'network-history-list' : variant === 'members' ? 'network-member-grid' : 'network-request-grid'}>
      {items.slice(from, from + pageSize)}
    </div>
    {totalPages > 1 && <nav className="network-page-nav" aria-label={label + ' pages'}>
      <p className="network-page-summary">Showing {from + 1}–{Math.min(from + pageSize, items.length)} of {items.length}</p>
      <div className="network-page-actions">
        <button type="button" className="button button-outline" disabled={activePage === 1} onClick={() => changePage(activePage - 1)}>Previous</button>
        <label className="network-page-jump">Page
          <select aria-label={label + ' page'} value={String(activePage)} onChange={e => changePage(Number(e.target.value))}>
            {Array.from({ length: totalPages }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} of {totalPages}</option>)}
          </select>
        </label>
        <button type="button" className="button button-outline" disabled={activePage === totalPages} onClick={() => changePage(activePage + 1)}>Next</button>
      </div>
    </nav>}
  </div>
}
