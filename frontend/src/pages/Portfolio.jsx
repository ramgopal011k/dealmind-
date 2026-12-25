import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Plus } from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import Dashboard from './Dashboard'
import Intelligence from './Intelligence'

export default function Portfolio() {
  const navigate = useNavigate()
  const { isDemo, path } = useConnection()

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">
              Portfolio
            </h1>
            {isDemo && <span className="sample-tag">Sample data</span>}
          </div>
          <p className="mt-1 text-[13.5px] text-ink-3">
            Pipeline charts, risk exposure, recurring Concerns, open Objections, and Memory Sync health.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link to={path('/deals')} className="btn btn-ghost">
            All deals
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
          <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-primary">
            <Plus className="size-4" aria-hidden="true" />
            New deal
          </button>
        </div>
      </div>

      <Dashboard embedded />
      <Intelligence embedded />
    </div>
  )
}
