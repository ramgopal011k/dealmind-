import { Link } from 'react-router-dom'
import { useConnection } from '../lib/useConnection'
import { Compass } from 'lucide-react'
import { EmptyState } from '../components/primitives'

export default function NotFound() {
  const { path } = useConnection()
  return (
    <div className="mx-auto max-w-xl pt-12">
      <div className="card">
        <EmptyState
          icon={Compass}
          title="Page not found"
          description="The route you followed does not exist in this build."
          action={
            <Link to={path('/')} className="btn btn-primary">
              Back to dashboard
            </Link>
          }
        />
      </div>
    </div>
  )
}
