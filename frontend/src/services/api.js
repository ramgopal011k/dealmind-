import { createClient } from '@supabase/supabase-js'

export const API_CONFIG_ERROR =
  'API base URL is not configured for this production build. Set VITE_API_BASE_URL (or an empty value for same-origin hosting) and rebuild.'

export function resolveApiConfig(env = import.meta.env) {
  const raw = env?.VITE_API_BASE_URL
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/\/$/, '')
    return { apiBase: trimmed, configured: true, error: null }
  }
  if (env?.PROD) {
    return { apiBase: '', configured: false, error: API_CONFIG_ERROR }
  }
  return { apiBase: 'http://localhost:8000', configured: true, error: null }
}

const apiConfig = resolveApiConfig()
export const API_BASE = apiConfig.apiBase
export const apiConfigured = apiConfig.configured
export const apiConfigError = apiConfig.error

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const authConfigured = Boolean(supabaseUrl && supabaseKey)
let supabase

function authClient() {
  if (!authConfigured) throw new ApiError('Sign-in is not configured. You can still explore the sample demo.', 503)
  supabase ??= createClient(supabaseUrl, supabaseKey)
  return supabase.auth
}

export class ApiError extends Error {
  constructor(message, status, { resetsAt = null, retryAfter = null, bucket = null, limit = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.resetsAt = resetsAt
    this.retryAfter = retryAfter
    this.bucket = bucket
    this.limit = limit
  }
}

const messages = {
  401: 'Your session has ended. Please sign in again.',
  403: 'Your account does not have access to this workspace. Contact your workspace owner.',
  404: 'The requested record could not be found.',
  422: 'Please check the information you entered and try again.',
  429: 'Too many requests. Wait a moment and try again.',
  502: 'DealMind could not verify the AI response. Please try again.',
  503: 'DealMind is temporarily unavailable. Please try again shortly.',
}

export function subscribeSession(onSession) {
  if (!authConfigured) {
    onSession(null)
    return () => {}
  }
  const auth = authClient()
  const { data: { subscription } } = auth.onAuthStateChange((event, session) => onSession(session, event))
  void auth.startAutoRefresh()
  return () => {
    subscription.unsubscribe()
    void auth.stopAutoRefresh()
  }
}

export async function getAuthConfig() {
  if (!apiConfigured) return { self_signup: false, error: apiConfigError }
  const fallback = import.meta.env.VITE_ALLOW_SELF_SIGNUP === 'true'
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 5000)
  try {
    const res = await fetch(`${API_BASE}/api/auth/config`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
    })
    if (!res.ok) return { self_signup: fallback }
    const data = await res.json()
    return { self_signup: Boolean(data?.self_signup) }
  } catch {
    return { self_signup: fallback }
  } finally {
    clearTimeout(timer)
  }
}

export async function signUp({ email, password, fullName, companyName }) {
  const redirectTo = `${window.location.origin}/login`
  const { data, error } = await authClient().signUp({
    email,
    password,
    options: {
      emailRedirectTo: redirectTo,
      data: {
        full_name: fullName.trim(),
        ...(companyName.trim() ? { company_name: companyName.trim() } : {}),
      },
    },
  })
  if (error) {
    if (error.status === 429) throw new ApiError(messages[429], 429)
    if (error.code === 'weak_password') throw new ApiError('Choose a stronger password (at least 12 characters).', error.status)
    throw new ApiError('Unable to create account. Check your details and try again.', error.status)
  }
  return { hasSession: Boolean(data?.session) }
}

export async function requestPasswordReset(email) {
  const redirectTo = `${window.location.origin}/reset-password`
  const { error } = await authClient().resetPasswordForEmail(email, { redirectTo })
  if (error && error.status === 429) {
    throw new ApiError(messages[429], 429)
  }
  if (error) {
    throw new ApiError('Unable to request a password reset right now. Please try again later.', error.status)
  }
}

export async function signIn(email, password) {
  const { error } = await authClient().signInWithPassword({ email, password })
  if (error) {
    throw new ApiError(
      error.status === 429 ? messages[429] : 'Unable to sign in. Check your email and password and try again.',
      error.status,
    )
  }
}

export async function signOut() {
  const { error } = await authClient().signOut({ scope: 'local' })
  if (error) throw new ApiError('Could not sign out. Please try again.', error.status)
}

export async function updatePassword(password) {
  const { error } = await authClient().updateUser({ password })
  if (error) {
    throw new ApiError(
      error.code === 'weak_password' ? 'Choose a stronger password.' : 'Could not save the password. Try a fresh setup link.',
      error.status,
    )
  }
}

function detectBrowserTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof tz === 'string' && tz.trim() ? tz.trim() : 'UTC'
  } catch {
    return 'UTC'
  }
}

async function request(path, userId, { method = 'GET', body, timeout = 20000 } = {}) {
  if (!apiConfigured) throw new ApiError(apiConfigError, 503)
  const { data: { session }, error } = await authClient().getSession()
  if (error || !session || session.user.id !== userId) throw new ApiError(messages[401], 401)

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        'X-Workspace-Timezone': detectBrowserTimezone(),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: ctrl.signal,
    })
    if (!res.ok) {
      let detail = null
      let resetsAt = null
      let retryAfter = null
      let bucket = null
      let limit = null
      if (res.status === 429) {
        const retryHeader = res.headers?.get?.('Retry-After')
        if (retryHeader !== null && retryHeader !== undefined && retryHeader !== '') {
          const parsed = Number(retryHeader)
          if (Number.isFinite(parsed) && parsed >= 0) retryAfter = Math.ceil(parsed)
        }
        try {
          const payload = await res.json()
          if (typeof payload?.detail === 'string' && payload.detail.trim()) detail = payload.detail
          if (typeof payload?.resets_at === 'string' && payload.resets_at.trim()) resetsAt = payload.resets_at
          if (typeof payload?.bucket === 'string' && payload.bucket.trim()) bucket = payload.bucket
          if (Number.isFinite(Number(payload?.limit))) limit = Number(payload.limit)
        } catch {
          // Non-JSON 429 response; fall back to default copy.
        }
      }
      throw new ApiError(
        detail || messages[res.status] || 'DealMind could not complete the request.',
        res.status,
        { resetsAt, retryAfter, bucket, limit },
      )
    }
    return await res.json()
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error.name === 'AbortError') throw new ApiError('The request timed out. Please try again.', 0)
    throw new ApiError('Cannot reach DealMind. Check your connection and try again.', 0)
  } finally {
    clearTimeout(timer)
  }
}

export function getAccount(userId) {
  return request('/api/me', userId)
}

const arr = (data, ...keys) => {
  if (Array.isArray(data)) return data
  for (const k of keys) if (Array.isArray(data?.[k])) return data[k]
  if (Array.isArray(data?.data)) return data.data
  return []
}

const first = (obj, ...keys) => {
  for (const k of keys) if (obj?.[k] !== undefined && obj?.[k] !== null) return obj[k]
  return undefined
}

export function normalizeDeal(raw = {}) {
  return {
    id: String(first(raw, 'id', 'deal_id', '_id', 'uuid') ?? ''),
    company: first(raw, 'company', 'company_name', 'name', 'account') ?? 'Untitled deal',
    value: Number(first(raw, 'value', 'deal_value', 'amount', 'value_inr') ?? 0),
    currency: first(raw, 'currency') ?? 'INR',
    stage: first(raw, 'stage', 'deal_stage') ?? 'Discovery',
    status: first(raw, 'status', 'deal_status') ?? 'New',
    recordedStatus: first(raw, 'recordedStatus', 'recorded_status') ?? null,
    owner: first(raw, 'owner', 'owner_name', 'assigned_to') ?? 'Unassigned',
    ownerId: first(raw, 'ownerId', 'owner_id') ?? null,
    industry: first(raw, 'industry', 'sector') ?? '—',
    location: first(raw, 'location', 'region') ?? '—',
    employees: first(raw, 'employees', 'company_size') ?? '—',
    website: first(raw, 'website', 'domain') ?? '',
    summary: first(raw, 'summary', 'description', 'notes') ?? '',
    healthScore: (() => {
      const rawHealth = first(raw, 'healthScore', 'health_score')
      if (rawHealth === undefined || rawHealth === null || rawHealth === '') return null
      const parsed = Number(rawHealth)
      return Number.isFinite(parsed) ? parsed : null
    })(),
    createdAt: first(raw, 'createdAt', 'created_at') ?? null,
    lastInteractionAt:
      first(raw, 'lastInteractionAt', 'last_interaction_at', 'last_activity_at', 'updated_at') ?? null,
    interactionCount: Number(first(raw, 'interactionCount', 'interaction_count') ?? 0),
    openObjections: Number(first(raw, 'openObjections', 'open_objections') ?? 0),
    openConcerns: Number(first(raw, 'openConcerns', 'open_concerns') ?? 0),
    openCommitments: Number(first(raw, 'openCommitments', 'open_commitments') ?? 0),
    overdueOursCommitments: Number(first(raw, 'overdueOursCommitments', 'overdue_ours_commitments') ?? 0),
    overdueTheirsCommitments: Number(first(raw, 'overdueTheirsCommitments', 'overdue_theirs_commitments') ?? 0),
    nextOverdueOursLabel: first(raw, 'nextOverdueOursLabel', 'next_overdue_ours_label') ?? null,
    nextOverdueTheirsLabel: first(raw, 'nextOverdueTheirsLabel', 'next_overdue_theirs_label') ?? null,
    riskLevel: first(raw, 'riskLevel', 'risk_level') ?? null,
  }
}

export function normalizeInteraction(raw = {}) {
  return {
    id: String(first(raw, 'id', 'interaction_id', '_id') ?? ''),
    dealId: String(first(raw, 'dealId', 'deal_id') ?? ''),
    type: (first(raw, 'type', 'interaction_type', 'kind') ?? 'note').toLowerCase(),
    date: first(raw, 'date', 'occurred_at', 'created_at', 'timestamp') ?? new Date().toISOString(),
    title: first(raw, 'title', 'subject') ?? '',
    content: first(raw, 'content', 'notes', 'summary', 'body', 'text') ?? '',
    author: first(raw, 'author', 'created_by', 'user') ?? '',
    duration: first(raw, 'duration', 'duration_minutes') ?? null,
    tags: first(raw, 'tags') ?? [],
    memoryStatus: (
      first(raw, 'memory_sync_status', 'memorySyncStatus', 'memoryStatus', 'memory_status', 'sync_status') ??
      'not_configured'
    ).toLowerCase(),
    company: first(raw, 'company', 'company_name') ?? null,
  }
}

const signalSourceIds = (raw = {}) => {
  const list = first(raw, 'sourceInteractionIds', 'source_interaction_ids', 'evidence')
  if (Array.isArray(list) && list.length) return list.map(String)
  const single = first(raw, 'sourceInteractionId', 'source_interaction_id')
  return single ? [String(single)] : []
}

const normalizeContact = (raw = {}) => ({
  id: String(first(raw, 'id', '_id') ?? ''),
  name: first(raw, 'name', 'full_name') ?? '',
  email: first(raw, 'email') ?? null,
  companyName: first(raw, 'companyName', 'company_name') ?? null,
  title: first(raw, 'title') ?? null,
  phone: first(raw, 'phone') ?? null,
  role: first(raw, 'role') ?? null,
  linkedAt: first(raw, 'linkedAt', 'linked_at') ?? null,
})

const normalizeConcern = (raw = {}) => ({
  id: String(first(raw, 'id', '_id') ?? ''),
  label: first(raw, 'label', 'title', 'concern', 'text') ?? '',
  detail: first(raw, 'detail', 'description', 'summary') ?? '',
  quote: first(raw, 'quote', 'verbatim_quote', 'snippet') ?? '',
  category: first(raw, 'category', 'type') ?? 'general',
  severity: (first(raw, 'severity', 'level') ?? 'medium').toLowerCase(),
  status: (first(raw, 'status') ?? 'open').toLowerCase(),
  contactId: first(raw, 'contactId', 'contact_id') ?? null,
  contactName: first(raw, 'contactName', 'contact_name') ?? null,
  ownerId: first(raw, 'ownerId', 'owner_id') ?? null,
  owner: first(raw, 'owner_name', 'owner') ?? '',
  dueDate: first(raw, 'dueDate', 'due_date') ?? null,
  raisedAt: first(raw, 'raisedAt', 'raised_at', 'created_at') ?? null,
  updatedAt: first(raw, 'updatedAt', 'updated_at') ?? null,
  sourceInteractionIds: signalSourceIds(raw),
})

const normalizeObjection = (raw = {}) => ({
  id: String(first(raw, 'id', '_id') ?? ''),
  label: first(raw, 'label', 'title', 'objection', 'text') ?? '',
  detail: first(raw, 'detail', 'description', 'summary') ?? '',
  quote: first(raw, 'quote', 'verbatim_quote', 'snippet') ?? '',
  severity: (first(raw, 'severity', 'level') ?? 'high').toLowerCase(),
  status: (first(raw, 'status') ?? 'open').toLowerCase(),
  contactId: first(raw, 'contactId', 'contact_id') ?? null,
  contactName: first(raw, 'contactName', 'contact_name') ?? null,
  raisedAt: first(raw, 'raisedAt', 'raised_at', 'created_at') ?? null,
  updatedAt: first(raw, 'updatedAt', 'updated_at') ?? null,
  ownerId: first(raw, 'ownerId', 'owner_id') ?? null,
  owner: first(raw, 'owner_name', 'owner') ?? '',
  dueDate: first(raw, 'dueDate', 'due_date') ?? null,
  sourceInteractionIds: signalSourceIds(raw),
})

const normalizeCommitment = (raw = {}) => ({
  id: String(first(raw, 'id', '_id') ?? ''),
  dealId: String(first(raw, 'dealId', 'deal_id') ?? ''),
  direction: (first(raw, 'direction') ?? 'ours').toLowerCase(),
  status: (first(raw, 'status') ?? 'open').toLowerCase(),
  label: first(raw, 'label', 'title') ?? '',
  detail: first(raw, 'detail', 'description') ?? '',
  quote: first(raw, 'quote', 'verbatim_quote', 'snippet') ?? '',
  ownerId: first(raw, 'ownerId', 'owner_id') ?? null,
  owner: first(raw, 'owner_name', 'owner') ?? '',
  contactId: first(raw, 'contactId', 'contact_id') ?? null,
  contactName: first(raw, 'contactName', 'contact_name') ?? null,
  dueDate: first(raw, 'dueDate', 'due_date') ?? null,
  sourceInteractionId: String(first(raw, 'sourceInteractionId', 'source_interaction_id') ?? ''),
  createdAt: first(raw, 'createdAt', 'created_at') ?? null,
  updatedAt: first(raw, 'updatedAt', 'updated_at') ?? null,
})

export function normalizeDealDetail(raw = {}) {
  return {
    ...normalizeDeal(raw),
    interactions: arr(raw, 'interactions', 'timeline').map(normalizeInteraction),
    concerns: arr(raw, 'concerns', 'customer_concerns').map(normalizeConcern),
    objections: arr(raw, 'objections', 'unresolved_objections').map(normalizeObjection),
    commitments: arr(raw, 'commitments').map(normalizeCommitment),
    contacts: arr(raw, 'contacts').map(normalizeContact),
    unrecognizedSpeakers: Array.isArray(first(raw, 'unrecognizedSpeakers', 'unrecognized_speakers'))
      ? first(raw, 'unrecognizedSpeakers', 'unrecognized_speakers').map(String)
      : [],
  }
}

export function normalizeBriefing(raw = {}) {
  const r = raw.briefing ?? raw.data ?? raw
  return {
    generatedAt: first(r, 'generatedAt', 'generated_at') ?? new Date().toISOString(),
    generationMode: first(r, 'generationMode', 'generation_mode') ?? 'ai',
    status: first(r, 'status') ?? 'ready',
    isStale: Boolean(first(r, 'isStale', 'is_stale') ?? false),
    riskLevel: first(r, 'riskLevel', 'risk_level') ?? null,
    headline: first(r, 'headline', 'title', 'summary') ?? '',
    customerOverview: first(r, 'customerOverview', 'customer_overview', 'overview') ?? '',
    previousConcerns: (first(r, 'previousConcerns', 'previous_concerns', 'concerns') ?? []).map((c) =>
      typeof c === 'string'
        ? { label: c, detail: '', sourceInteractionIds: [] }
        : {
            label: first(c, 'label', 'title', 'concern') ?? '',
            detail: first(c, 'detail', 'description') ?? '',
            severity: first(c, 'severity') ?? 'medium',
            status: first(c, 'status') ?? 'open',
            quote: first(c, 'quote', 'verbatim_quote', 'snippet') ?? '',
            sourceInteractionIds: first(c, 'sourceInteractionIds', 'source_interaction_ids') ?? [],
          },
    ),
    recentDevelopments: (first(r, 'recentDevelopments', 'recent_developments', 'developments') ?? []).map(
      (d) => (typeof d === 'string' ? d : first(d, 'text', 'summary', 'label') ?? ''),
    ),
    unresolvedObjections: (first(r, 'unresolvedObjections', 'unresolved_objections', 'objections') ?? []).map(
      (o) =>
        typeof o === 'string'
          ? { label: o, sourceInteractionIds: [] }
          : {
              label: first(o, 'label', 'title', 'objection') ?? '',
              quote: first(o, 'quote', 'verbatim_quote', 'snippet') ?? '',
              sourceInteractionIds: first(o, 'sourceInteractionIds', 'source_interaction_ids') ?? [],
            },
    ),
    commitments: (first(r, 'commitments') ?? []).map(normalizeCommitment),
    suggestedQuestions: first(r, 'suggestedQuestions', 'suggested_questions', 'questions') ?? [],
    recommendations: first(r, 'recommendations', 'actions') ?? [],
    references: (first(r, 'references', 'supportingInteractions', 'evidence') ?? []).map((ref) => {
      if (typeof ref === 'string') return { interactionId: ref, quote: '', date: null, type: null, contactId: null, contactName: null }
      return {
        interactionId: String(first(ref, 'interactionId', 'interaction_id', 'id') ?? ''),
        quote: first(ref, 'quote', 'snippet', 'content') ?? '',
        date: first(ref, 'date', 'occurred_at') ?? null,
        type: first(ref, 'type') ?? null,
        contactId: first(ref, 'contactId', 'contact_id') ?? null,
        contactName: first(ref, 'contactName', 'contact_name') ?? null,
      }
    }),
  }
}

function normalizeAnswer(raw = {}) {
  const r = raw.data ?? raw
  return {
    answer: first(r, 'answer', 'response', 'text', 'message', 'content') ?? '',
    evidence: (first(r, 'evidence', 'sources', 'citations', 'supportingInteractions') ?? []).map((e) => {
      if (typeof e === 'string') return { interactionId: e, snippet: '', date: null, type: null, contactId: null, contactName: null }
      return {
        interactionId: String(first(e, 'interactionId', 'interaction_id', 'id') ?? ''),
        snippet: first(e, 'snippet', 'quote', 'content', 'text') ?? '',
        date: first(e, 'date', 'occurred_at') ?? null,
        type: first(e, 'type') ?? null,
        contactId: first(e, 'contactId', 'contact_id') ?? null,
        contactName: first(e, 'contactName', 'contact_name') ?? null,
      }
    }),
    confidence: first(r, 'confidence') ?? null,
  }
}

/* ------------------------------------------------------------- endpoints */

const qs = (params = {}) => {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.set(k, v)
  })
  const str = search.toString()
  return str ? `?${str}` : ''
}

export function workspaceApi(userId) {
  const call = (path, options) => request(path, userId, options)

  async function getDashboard() {
    const data = await call('/api/dashboard')
    const metricsRaw = data.metrics ?? data.stats ?? data
    const deals = arr(data, 'deals', 'recentDeals', 'recent_deals').map(normalizeDeal)
    return {
      metrics: {
        totalDeals: Number(first(metricsRaw, 'totalDeals', 'total_deals', 'total') ?? deals.length),
        pipelineValue: Number(first(metricsRaw, 'pipelineValue', 'pipeline_value', 'pipeline') ?? 0),
        atRiskDeals: Number(first(metricsRaw, 'atRiskDeals', 'at_risk_deals', 'at_risk') ?? 0),
        valueAtRisk:
          first(metricsRaw, 'valueAtRisk', 'value_at_risk') !== undefined
            ? Number(first(metricsRaw, 'valueAtRisk', 'value_at_risk'))
            : null,
        recentActivity: Number(first(metricsRaw, 'recentActivity', 'recent_activity', 'activity') ?? 0),
        wonValue: Number(first(metricsRaw, 'wonValue', 'won_value') ?? 0),
      },
      deals,
      priorityDeals:
        'priorityDeals' in data || 'priority_deals' in data
          ? arr(data, 'priorityDeals', 'priority_deals').map((entry) => ({
              ...normalizeDeal(entry?.deal ?? entry),
              reasons: Array.isArray(entry?.reasons)
                ? entry.reasons
                    .map((r) => (typeof r === 'string' ? r : r?.label ?? ''))
                    .filter(Boolean)
                : [],
            }))
          : null,
      interactions: arr(data, 'interactions', 'recentInteractions', 'recent_interactions').map(
        normalizeInteraction,
      ),
      pipeline: arr(data, 'pipeline', 'stages').map((s) => ({
        stage: first(s, 'stage', 'name') ?? '',
        count: Number(first(s, 'count', 'deals') ?? 0),
        value: Number(first(s, 'value', 'total') ?? 0),
      })),
    }
  }

  async function getDeals({ search = '' } = {}) {
    const data = await call(`/api/deals${qs({ search })}`)
    return arr(data, 'deals', 'items', 'results').map(normalizeDeal)
  }

  async function getDeal(id) {
    const data = await call(`/api/deals/${encodeURIComponent(id)}`)
    return normalizeDealDetail(data.deal ?? data.data ?? data)
  }

  async function createDeal(payload) {
    const body = {
      company: payload.company,
      value: Number(payload.value),
      stage: payload.stage,
      status: payload.status,
    }
    const data = await call('/api/deals', { method: 'POST', body })
    return normalizeDeal(data.deal ?? data.data ?? data)
  }

  async function updateDeal(id, payload) {
    const data = await call(`/api/deals/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    })
    return normalizeDealDetail(data.deal ?? data.data ?? data)
  }

  async function updateConcern(dealId, concernId, payload) {
    const data = await call(
      `/api/deals/${encodeURIComponent(dealId)}/concerns/${encodeURIComponent(concernId)}`,
      { method: 'PATCH', body: payload },
    )
    return normalizeConcern(data.concern ?? data.data ?? data)
  }

  async function updateObjection(dealId, objectionId, payload) {
    const data = await call(
      `/api/deals/${encodeURIComponent(dealId)}/objections/${encodeURIComponent(objectionId)}`,
      { method: 'PATCH', body: payload },
    )
    return normalizeObjection(data.objection ?? data.data ?? data)
  }

  async function updateCommitment(dealId, commitmentId, payload) {
    const data = await call(
      `/api/deals/${encodeURIComponent(dealId)}/commitments/${encodeURIComponent(commitmentId)}`,
      { method: 'PATCH', body: payload },
    )
    return normalizeCommitment(data.commitment ?? data.data ?? data)
  }

  async function updateWorkspaceTimezone(timezone) {
    return call('/api/workspace/timezone', {
      method: 'PATCH',
      body: { timezone },
    })
  }

  async function getInteractions(dealId) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/interactions`)
    return arr(data, 'interactions', 'items', 'timeline').map(normalizeInteraction)
  }

  async function addInteraction(dealId, payload) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/interactions`, {
      method: 'POST',
      body: {
        type: payload.type,
        title: payload.title,
        content: payload.content,
      },
    })
    return normalizeInteraction(data.interaction ?? data.data ?? data)
  }

  async function getDealDiff(dealId) {
    return call(`/api/deals/${encodeURIComponent(dealId)}/diff`)
  }

  async function uploadTranscript(dealId, { file = null, content = '', filename = 'transcript.txt', type = 'call', title = '' } = {}) {
    if (file) {
      const { data: { session }, error } = await authClient().getSession()
      if (error || !session || session.user.id !== userId) throw new ApiError(messages[401], 401)
      const form = new FormData()
      form.append('file', file)
      form.append('interaction_type', type === 'meeting' ? 'meeting' : 'call')
      if (title) form.append('title', title)
      const res = await fetch(`${API_BASE}/api/deals/${encodeURIComponent(dealId)}/transcripts`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          'X-Workspace-Timezone': detectBrowserTimezone(),
        },
        body: form,
        cache: 'no-store',
      })
      if (!res.ok) {
        let detail = null
        try {
          const payload = await res.json()
          if (typeof payload?.detail === 'string' && payload.detail.trim()) detail = payload.detail
        } catch {
          // ignore
        }
        throw new ApiError(detail || messages[res.status] || 'Could not upload transcript.', res.status)
      }
      return normalizeInteraction(await res.json())
    }
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/transcripts`, {
      method: 'POST',
      body: {
        interaction_type: type === 'meeting' ? 'meeting' : 'call',
        title,
        content,
        filename,
      },
    })
    return normalizeInteraction(data)
  }

  const AI_REQUEST_TIMEOUT_MS = 130000

  async function getBrief(dealId) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/brief`)
    return normalizeBriefing(data)
  }

  async function generateBriefing(dealId) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/briefing`, {
      method: 'POST',
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
    return normalizeBriefing(data)
  }

  async function askDealMind(dealId, question) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/ask`, {
      method: 'POST',
      body: { question },
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
    return normalizeAnswer(data)
  }

  async function getIntelligence() {
    const data = await call('/api/intelligence')
    const syncRaw = first(data, 'memorySync', 'memory_sync')
    return {
      deals: arr(data, 'deals').map(normalizeDeal),
      concerns: arr(data, 'concerns').map(normalizeConcern),
      objections: arr(data, 'objections').map(normalizeObjection),
      interactions: arr(data, 'interactions').map(normalizeInteraction),
      memorySync: syncRaw
        ? {
            synced: Number(syncRaw.synced ?? 0),
            pending: Number(syncRaw.pending ?? 0),
            failed: Number(syncRaw.failed ?? 0),
            notConfigured: Number(first(syncRaw, 'notConfigured', 'not_configured') ?? 0),
          }
        : null,
    }
  }

  async function getNudges() {
    const data = await call('/api/nudges')
    const items = arr(data, 'items').map((raw) => ({
      id: String(first(raw, 'id') ?? ''),
      kind: first(raw, 'kind') ?? 'stale_deal',
      dealId: String(first(raw, 'dealId', 'deal_id') ?? ''),
      companyName: first(raw, 'companyName', 'company_name') ?? 'Deal',
      title: first(raw, 'title') ?? '',
      detail: first(raw, 'detail') ?? '',
      severity: first(raw, 'severity') ?? 'medium',
      occurredAt: first(raw, 'occurredAt', 'occurred_at') ?? null,
    }))
    return {
      staleDays: Number(first(data, 'staleDays', 'stale_days') ?? 14),
      count: Number(first(data, 'count') ?? items.length),
      items,
    }
  }

  async function getContacts({ search = '' } = {}) {
    const data = await call(`/api/contacts${qs({ search })}`)
    return arr(data, 'contacts', 'items').map(normalizeContact)
  }

  async function createContact(payload) {
    const data = await call('/api/contacts', { method: 'POST', body: payload })
    return normalizeContact(data.contact ?? data.data ?? data)
  }

  async function updateContact(contactId, payload) {
    const data = await call(`/api/contacts/${encodeURIComponent(contactId)}`, {
      method: 'PATCH',
      body: payload,
    })
    return normalizeContact(data.contact ?? data.data ?? data)
  }

  async function getDealContacts(dealId) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/contacts`)
    return arr(data, 'contacts', 'items').map(normalizeContact)
  }

  async function linkDealContact(dealId, payload) {
    const data = await call(`/api/deals/${encodeURIComponent(dealId)}/contacts`, {
      method: 'POST',
      body: payload,
    })
    return normalizeContact(data.contact ?? data.data ?? data)
  }

  async function unlinkDealContact(dealId, contactId) {
    const { data: { session }, error } = await authClient().getSession()
    if (error || !session || session.user.id !== userId) throw new ApiError(messages[401], 401)
    const res = await fetch(
      `${API_BASE}/api/deals/${encodeURIComponent(dealId)}/contacts/${encodeURIComponent(contactId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      },
    )
    if (!res.ok) {
      throw new ApiError(messages[res.status] || 'Could not unlink contact.', res.status)
    }
  }

  return {
    getDashboard,
    getDeals,
    getDeal,
    createDeal,
    updateDeal,
    updateConcern,
    updateObjection,
    updateCommitment,
    updateWorkspaceTimezone,
    getInteractions,
    addInteraction,
    getDealDiff,
    uploadTranscript,
    getBrief,
    generateBriefing,
    askDealMind,
    getIntelligence,
    getNudges,
    getContacts,
    createContact,
    updateContact,
    getDealContacts,
    linkDealContact,
    unlinkDealContact,
  }
}
