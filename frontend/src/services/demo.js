/**
 * Demo data + a local "AI" engine.
 *
 * Used by the public demo route. Everything the UI shows from this file is
 * clearly labelled as demo data in the interface. Mutations
 * (create deal, add interaction) persist to localStorage so the demo survives
 * a refresh.
 */

const STORAGE_KEY = 'dealmind.demo.v3'

const iso = (daysAgo, hour = 10, minute = 0) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

const money = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)

export const SAMPLE_ONBOARDING_NOTE = {
  company: 'Acme Technologies',
  title: 'Discovery call — Priya Nair, Sandeep Rao',
  type: 'meeting',
  content:
    'Priya Nair (VP Engineering) and Sandeep Rao (Security Lead) walked through the current renewal process. 60 engineers, renewals tracked in spreadsheets; three renewals were missed last quarter. Priya wants a single view of renewal risk and an owner for every account. Sandeep joined late and asked whether customer data ever leaves our environment.',
}

export const samplePortfolio = () => ({
  deals: [
    {
      id: 'deal-acme',
      company: 'Acme Technologies',
      value: 1500000,
      currency: 'INR',
      stage: 'Proposal',
      status: 'At Risk',
      owner: 'Rhea Kapoor',
      industry: 'Enterprise SaaS',
      location: 'Bengaluru, IN',
      employees: '480 employees',
      website: 'acmetech.in',
      createdAt: iso(64),
      healthScore: 42,
      summary:
        'Security review and a Q1 budget freeze are holding up a ₹15,00,000 proposal. Champion is warm but procurement will not move without compliance evidence.',
    },
    {
      id: 'deal-northwind',
      company: 'Northwind Logistics',
      value: 2250000,
      currency: 'INR',
      stage: 'Negotiation',
      status: 'On Track',
      owner: 'Rhea Kapoor',
      industry: 'Logistics',
      location: 'Pune, IN',
      employees: '1,900 employees',
      website: 'northwind.co.in',
      createdAt: iso(88),
      healthScore: 78,
      summary:
        'Legal is reviewing redlines. Multi-year term agreed verbally; waiting on a signature from the CFO.',
    },
    {
      id: 'deal-vertex',
      company: 'Vertex Health',
      value: 980000,
      currency: 'INR',
      stage: 'Discovery',
      status: 'At Risk',
      owner: 'Arjun Mehta',
      industry: 'Healthcare',
      location: 'Hyderabad, IN',
      employees: '620 employees',
      website: 'vertexhealth.in',
      createdAt: iso(31),
      healthScore: 34,
      summary:
        'Original champion moved teams. No active executive sponsor and the security questionnaire is unanswered.',
    },
    {
      id: 'deal-lumen',
      company: 'Lumen Retail Group',
      value: 3100000,
      currency: 'INR',
      stage: 'Negotiation',
      status: 'On Track',
      owner: 'Rhea Kapoor',
      industry: 'Retail',
      location: 'Mumbai, IN',
      employees: '6,400 employees',
      website: 'lumenretail.com',
      createdAt: iso(102),
      healthScore: 84,
      summary:
        'Pilot converted 3 of 5 regional teams. Commercials agreed in principle; rollout sequencing is the last open item.',
    },
    {
      id: 'deal-kestrel',
      company: 'Kestrel Financial',
      value: 1840000,
      currency: 'INR',
      stage: 'Proposal',
      status: 'Stalled',
      owner: 'Dev Sharma',
      industry: 'Financial Services',
      location: 'Gurugram, IN',
      employees: '2,300 employees',
      website: 'kestrelfin.com',
      createdAt: iso(57),
      healthScore: 51,
      summary:
        'Proposal sent three weeks ago, no response. Buying committee asked for a data-processing agreement and went quiet.',
    },
    {
      id: 'deal-halcyon',
      company: 'Halcyon Energy',
      value: 1275000,
      currency: 'INR',
      stage: 'Proposal',
      status: 'At Risk',
      owner: 'Arjun Mehta',
      industry: 'Energy',
      location: 'Ahmedabad, IN',
      employees: '3,100 employees',
      website: 'halcyonenergy.in',
      createdAt: iso(46),
      healthScore: 46,
      summary:
        'Compressed renewal cycle. Buyer wants a per-site price but the proposal is seat-based.',
    },
    {
      id: 'deal-orbit',
      company: 'Orbit Manufacturing',
      value: 650000,
      currency: 'INR',
      stage: 'Closed Won',
      status: 'Won',
      owner: 'Dev Sharma',
      industry: 'Manufacturing',
      location: 'Coimbatore, IN',
      employees: '840 employees',
      website: 'orbitmfg.in',
      createdAt: iso(74),
      healthScore: 92,
      summary: 'Signed 12-month contract. Onboarding starts next week.',
    },
    {
      id: 'deal-saffron',
      company: 'Saffron Media',
      value: 420000,
      currency: 'INR',
      stage: 'Discovery',
      status: 'New',
      owner: 'Dev Sharma',
      industry: 'Media',
      location: 'New Delhi, IN',
      employees: '210 employees',
      website: 'saffronmedia.in',
      createdAt: iso(9),
      healthScore: 60,
      summary: 'Inbound from a webinar. First discovery call booked for next week.',
    },
  ],

  interactions: [
    {
      id: 'INT-1041',
      dealId: 'deal-acme',
      type: 'call',
      date: iso(50, 11),
      duration: 42,
      author: 'Rhea Kapoor',
      title: SAMPLE_ONBOARDING_NOTE.title,
      content: SAMPLE_ONBOARDING_NOTE.content,
      memoryStatus: 'synced',
      tags: ['discovery', 'security'],
    },
    {
      id: 'INT-1042',
      dealId: 'deal-acme',
      type: 'email',
      date: iso(41, 16),
      author: 'Rhea Kapoor',
      title: 'Security questionnaire (SIG Lite) received',
      content:
        'Sandeep sent back the SIG Lite questionnaire. Two hard requirements: data residency must be in India (Mumbai region), and we must provide SOC 2 Type II plus ISO 27001 evidence before their legal review. He also asked for the latest third-party penetration test summary and the sub-processor list.',
      memoryStatus: 'synced',
      tags: ['security', 'compliance'],
    },
    {
      id: 'INT-1043',
      dealId: 'deal-acme',
      type: 'meeting',
      date: iso(33, 15),
      duration: 35,
      author: 'Rhea Kapoor',
      title: 'Solution demo — procurement joined',
      content:
        'Demoed renewal risk scoring and the account timeline. Priya reacted well to the risk score. Procurement (Nikhil Shetty) asked for a 12-month termination-for-convenience clause and said any AI feature that trains on their data is a blocker. We confirmed no training on customer data.',
      memoryStatus: 'synced',
      tags: ['demo', 'procurement', 'legal'],
    },
    {
      id: 'INT-1044',
      dealId: 'deal-acme',
      type: 'note',
      date: iso(26, 9),
      author: 'Rhea Kapoor',
      title: 'Security review stalled',
      content:
        'Followed up with Sandeep. Legal will not start review until the pen-test summary and DPA redlines are in his inbox. He is the single gate for compliance sign-off — no workaround. DPA redlines still with our legal team.',
      memoryStatus: 'synced',
      tags: ['security', 'blocker'],
    },
    {
      id: 'INT-1045',
      dealId: 'deal-acme',
      type: 'call',
      date: iso(15, 17),
      duration: 18,
      author: 'Rhea Kapoor',
      title: 'Priya: purchase postponed to Q1 FY27',
      content:
        'Priya called to say new vendor spend is frozen until the Q1 FY27 budget is approved in February. She wants to revisit the purchase then but does not want to lose the evaluation. She asked whether a small pilot could be carved out of the current budget.',
      memoryStatus: 'synced',
      tags: ['budget', 'postponement'],
    },
    {
      id: 'INT-1046',
      dealId: 'deal-acme',
      type: 'email',
      date: iso(6, 12),
      author: 'Rhea Kapoor',
      title: 'Champion confirms a 10-seat pilot path',
      content:
        'Priya confirmed a 10-seat pilot could be approved from the existing budget if we can show a 6-week ROI model and a fixed scope. She needs the one-pager before her 18 Dec budget review with the CFO.',
      memoryStatus: 'pending',
      tags: ['pilot', 'champion', 'budget'],
    },
    {
      id: 'INT-1047',
      dealId: 'deal-acme',
      type: 'note',
      date: iso(2, 18),
      author: 'Rhea Kapoor',
      title: 'Internal — Q4 board coverage',
      content:
        'CFO wants pipeline coverage for the Q4 board deck. Acme is the only path to keeping this logo this quarter. If the pilot does not start in December it slips to FY27 and coverage drops below 3x.',
      memoryStatus: 'failed',
      tags: ['internal', 'forecast'],
    },

    {
      id: 'INT-2011',
      dealId: 'deal-northwind',
      type: 'meeting',
      date: iso(12, 14),
      duration: 50,
      author: 'Rhea Kapoor',
      title: 'Redline review with legal',
      content:
        'Northwind legal accepted the liability cap and the 3-year term. Two open points: payment terms (they want net-60) and a mutual audit right. CFO sign-off expected after the redlines return.',
      memoryStatus: 'synced',
      tags: ['legal', 'negotiation'],
    },
    {
      id: 'INT-2012',
      dealId: 'deal-northwind',
      type: 'email',
      date: iso(4, 10),
      author: 'Rhea Kapoor',
      title: 'Redlines v3 sent',
      content:
        'Sent redlines v3 with net-45 and a capped audit right. Asked for a signature date before the quarter closes.',
      memoryStatus: 'synced',
      tags: ['legal'],
    },
    {
      id: 'INT-2021',
      dealId: 'deal-vertex',
      type: 'call',
      date: iso(22, 11),
      duration: 26,
      author: 'Arjun Mehta',
      title: 'Discovery — Dr. Iyer, Head of Ops',
      content:
        'Vertex wants renewal visibility across 9 clinics. Dr. Iyer is the sponsor but has no budget authority. Security questionnaire was promised two weeks ago and has not arrived.',
      memoryStatus: 'synced',
      tags: ['discovery'],
    },
    {
      id: 'INT-2022',
      dealId: 'deal-vertex',
      type: 'note',
      date: iso(8, 16),
      author: 'Arjun Mehta',
      title: 'Champion changed teams',
      content:
        'Dr. Iyer moved to a regional role. No replacement sponsor identified. Two follow-ups unanswered.',
      memoryStatus: 'pending',
      tags: ['champion', 'risk'],
    },
    {
      id: 'INT-2031',
      dealId: 'deal-lumen',
      type: 'meeting',
      date: iso(9, 13),
      duration: 45,
      author: 'Rhea Kapoor',
      title: 'Pilot readout — 3 of 5 regions',
      content:
        'Pilot readout: 3 of 5 regional teams hit the adoption target. Lumen wants the remaining two regions in phase two. Commercials agreed at ₹31,00,000 for 18 months.',
      memoryStatus: 'synced',
      tags: ['pilot', 'commercial'],
    },
    {
      id: 'INT-2032',
      dealId: 'deal-lumen',
      type: 'email',
      date: iso(3, 9),
      author: 'Rhea Kapoor',
      title: 'Rollout sequencing options',
      content:
        'Sent two rollout options. They prefer starting with the two underperforming regions to prove the fix before full rollout.',
      memoryStatus: 'synced',
      tags: ['rollout'],
    },
    {
      id: 'INT-2041',
      dealId: 'deal-kestrel',
      type: 'email',
      date: iso(24, 15),
      author: 'Dev Sharma',
      title: 'Proposal sent — no response',
      content:
        'Proposal sent to the buying committee. They asked for a data-processing agreement and then went quiet. Two chasers sent.',
      memoryStatus: 'synced',
      tags: ['proposal', 'silence'],
    },
    {
      id: 'INT-2042',
      dealId: 'deal-kestrel',
      type: 'note',
      date: iso(11, 17),
      author: 'Dev Sharma',
      title: 'Compliance wants a DPA annex',
      content:
        'Their compliance team needs a DPA annex covering data retention and sub-processors. We have the standard DPA but not the annex.',
      memoryStatus: 'pending',
      tags: ['compliance'],
    },
    {
      id: 'INT-2051',
      dealId: 'deal-halcyon',
      type: 'meeting',
      date: iso(14, 10),
      duration: 30,
      author: 'Arjun Mehta',
      title: 'Pricing review — per-site model requested',
      content:
        'Halcyon runs 14 sites and wants a per-site price, not per-seat. Their renewal window closes in 3 weeks. Procurement will compare against their incumbent.',
      memoryStatus: 'synced',
      tags: ['pricing', 'procurement'],
    },
    {
      id: 'INT-2061',
      dealId: 'deal-orbit',
      type: 'note',
      date: iso(21, 12),
      author: 'Dev Sharma',
      title: 'Contract signed',
      content:
        '12-month contract signed for ₹6,50,000. Kickoff scheduled. Reference call agreed for next quarter.',
      memoryStatus: 'synced',
      tags: ['closed-won'],
    },
    {
      id: 'INT-2071',
      dealId: 'deal-saffron',
      type: 'email',
      date: iso(9, 14),
      author: 'Dev Sharma',
      title: 'Inbound from webinar',
      content:
        'Saffron Media requested a demo after the renewal-risk webinar. 210 employees, 40 sales seats. Discovery call booked.',
      memoryStatus: 'synced',
      tags: ['inbound'],
    },
  ],

  concerns: [
    {
      id: 'con-acme-1',
      dealId: 'deal-acme',
      label: 'Security & compliance sign-off',
      detail:
        'Sandeep Rao requires SOC 2 Type II, ISO 27001 and the latest pen-test summary before legal review starts.',
      category: 'security',
      severity: 'critical',
      status: 'open',
      raisedAt: iso(41),
      sourceInteractionIds: ['INT-1042', 'INT-1044'],
    },
    {
      id: 'con-acme-2',
      dealId: 'deal-acme',
      label: 'Data residency in India',
      detail: 'Customer data must stay in the Mumbai region; no offshore processing.',
      category: 'security',
      severity: 'high',
      status: 'open',
      raisedAt: iso(41),
      sourceInteractionIds: ['INT-1042'],
    },
    {
      id: 'con-acme-3',
      dealId: 'deal-acme',
      label: 'Budget frozen until Q1 FY27',
      detail:
        'New vendor spend is frozen until February. A 10-seat pilot can be carved out of the existing budget.',
      category: 'budget',
      severity: 'critical',
      status: 'open',
      raisedAt: iso(15),
      sourceInteractionIds: ['INT-1045', 'INT-1046'],
    },
    {
      id: 'con-acme-4',
      dealId: 'deal-acme',
      label: 'Procurement contract terms',
      detail: 'Nikhil Shetty wants a 12-month termination-for-convenience clause.',
      category: 'commercial',
      severity: 'medium',
      status: 'open',
      raisedAt: iso(33),
      sourceInteractionIds: ['INT-1043'],
    },
    {
      id: 'con-vertex-1',
      dealId: 'deal-vertex',
      label: 'No executive sponsor',
      detail: 'Original champion moved teams; no replacement with budget authority identified.',
      category: 'champion',
      severity: 'critical',
      status: 'open',
      raisedAt: iso(8),
      sourceInteractionIds: ['INT-2022'],
    },
    {
      id: 'con-kestrel-1',
      dealId: 'deal-kestrel',
      label: 'DPA annex outstanding',
      detail: 'Compliance needs a retention and sub-processor annex; silence for 3 weeks.',
      category: 'compliance',
      severity: 'high',
      status: 'open',
      raisedAt: iso(11),
      sourceInteractionIds: ['INT-2042'],
    },
    {
      id: 'con-halcyon-1',
      dealId: 'deal-halcyon',
      label: 'Per-site pricing requested',
      detail: 'Buyer wants a per-site price across 14 sites instead of per-seat licensing.',
      category: 'commercial',
      severity: 'high',
      status: 'open',
      raisedAt: iso(14),
      sourceInteractionIds: ['INT-2051'],
    },
    {
      id: 'con-northwind-1',
      dealId: 'deal-northwind',
      label: 'Payment terms net-60',
      detail: 'Legal asked for net-60; we proposed net-45.',
      category: 'commercial',
      severity: 'low',
      status: 'open',
      raisedAt: iso(12),
      sourceInteractionIds: ['INT-2011', 'INT-2012'],
    },
  ],

  objections: [
    {
      id: 'obj-acme-1',
      dealId: 'deal-acme',
      label: 'No legal review without SOC 2 Type II + ISO 27001 evidence',
      status: 'open',
      raisedAt: iso(41),
      owner: 'Rhea Kapoor',
      sourceInteractionIds: ['INT-1042', 'INT-1044'],
    },
    {
      id: 'obj-acme-2',
      dealId: 'deal-acme',
      label: 'Needs 12-month termination for convenience',
      status: 'open',
      raisedAt: iso(33),
      owner: 'Legal',
      sourceInteractionIds: ['INT-1043'],
    },
    {
      id: 'obj-acme-3',
      dealId: 'deal-acme',
      label: 'Will not approve spend while vendor budget is frozen',
      status: 'open',
      raisedAt: iso(15),
      owner: 'Priya Nair',
      sourceInteractionIds: ['INT-1045'],
    },
    {
      id: 'obj-acme-4',
      dealId: 'deal-acme',
      label: 'No AI training on customer data',
      status: 'resolved',
      raisedAt: iso(33),
      resolvedAt: iso(33),
      owner: 'Rhea Kapoor',
      sourceInteractionIds: ['INT-1043'],
    },
    {
      id: 'obj-vertex-1',
      dealId: 'deal-vertex',
      label: 'Security questionnaire not returned',
      status: 'open',
      raisedAt: iso(22),
      owner: 'Arjun Mehta',
      sourceInteractionIds: ['INT-2021'],
    },
    {
      id: 'obj-halcyon-1',
      dealId: 'deal-halcyon',
      label: 'Seat-based pricing does not fit a 14-site estate',
      status: 'open',
      raisedAt: iso(14),
      owner: 'Arjun Mehta',
      sourceInteractionIds: ['INT-2051'],
    },
    {
      id: 'obj-kestrel-1',
      dealId: 'deal-kestrel',
      label: 'DPA annex must be signed before committee review',
      status: 'open',
      raisedAt: iso(11),
      owner: 'Dev Sharma',
      sourceInteractionIds: ['INT-2042'],
    },
  ],
  contacts: [
    {
      id: 'con-person-priya',
      name: 'Priya Nair',
      email: 'priya.nair@acmetech.in',
      companyName: 'Acme Technologies',
      title: 'VP Engineering',
      phone: null,
    },
    {
      id: 'con-person-sandeep',
      name: 'Sandeep Rao',
      email: 'sandeep.rao@acmetech.in',
      companyName: 'Acme Technologies',
      title: 'Security Lead',
      phone: null,
    },
    {
      id: 'con-person-nikhil',
      name: 'Nikhil Shetty',
      email: 'nikhil.shetty@acmetech.in',
      companyName: 'Acme Technologies',
      title: 'Procurement Lead',
      phone: null,
    },
  ],
  dealContacts: [
    { dealId: 'deal-acme', contactId: 'con-person-priya', role: 'Champion' },
    { dealId: 'deal-acme', contactId: 'con-person-sandeep', role: 'Security Gate' },
    { dealId: 'deal-acme', contactId: 'con-person-nikhil', role: 'Procurement' },
  ],
})

/* ------------------------------------------------------------------ store */

let cache = null

function load() {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      cache = JSON.parse(raw)
      cache.briefs ??= {}
      cache.contacts ??= samplePortfolio().contacts
      cache.dealContacts ??= samplePortfolio().dealContacts
      return cache
    }
  } catch {
    /* ignore corrupt storage */
  }
  cache = { ...samplePortfolio(), briefs: {} }
  save(cache)
  return cache
}

const normDemoText = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const normDemoEmail = (v) => {
  const s = String(v ?? '').trim().toLowerCase()
  return s || null
}

function getLinkedDemoContacts(dealId, db) {
  return (db.dealContacts ?? [])
    .filter((dc) => dc.dealId === dealId)
    .map((dc) => {
      const contact = (db.contacts ?? []).find((c) => c.id === dc.contactId)
      return contact ? { ...contact, role: dc.role ?? null } : null
    })
    .filter(Boolean)
}

const GENERIC_DEMO_SPEAKER = /^(speaker\s*\d*|participant\s*\d*|host|me|you|i|we|customer|prospect|client|unknown|rep|sales|agent|note|email|call|meeting)$/i

function demoUnrecognizedSpeakers(interactions, linkedContacts) {
  const seen = new Map()
  for (const interaction of interactions) {
    for (const line of String(interaction.content ?? '').split('\n')) {
      const match = line.match(/^\s*([A-Za-z][A-Za-z .'-]{0,48}?)\s*:/)
      if (!match) continue
      const label = match[1].trim().replace(/\s+/g, ' ')
      if (!label || GENERIC_DEMO_SPEAKER.test(label) || label.split(' ').length > 4) continue
      const norm = normDemoText(label)
      const isLinked = linkedContacts.some((c) => normDemoText(c.name) === norm)
      if (!isLinked && !seen.has(norm)) seen.set(norm, label)
    }
  }
  return [...seen.values()]
}

function save(next) {
  cache = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* storage may be unavailable — demo still works in memory */
  }
}

export function resetDemoData() {
  cache = { ...samplePortfolio(), briefs: {} }
  save(cache)
}

const delay = (ms = 260) => new Promise((r) => setTimeout(r, ms))
const uid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`

const byDateDesc = (a, b) => new Date(b.date) - new Date(a.date)

function dealWithMeta(deal, db) {
  const interactions = db.interactions.filter((i) => i.dealId === deal.id).sort(byDateDesc)
  return {
    ...deal,
    lastInteractionAt: interactions[0]?.date ?? deal.createdAt,
    interactionCount: interactions.length,
    openObjections: db.objections.filter((o) => o.dealId === deal.id && o.status === 'open').length,
    openConcerns: db.concerns.filter((c) => c.dealId === deal.id && c.status === 'open').length,
  }
}

/* ---------------------------------------------------------------- queries */

export const demo = {
  async dashboard() {
    await delay()
    const db = load()
    const deals = db.deals.map((d) => dealWithMeta(d, db))
    const openDeals = deals.filter((d) => !['Closed Won', 'Closed Lost'].includes(d.stage))
    const interactions = [...db.interactions].sort(byDateDesc)

    const weekAgo = Date.now() - 7 * 864e5
    const atRiskList = deals.filter((d) => d.status === 'At Risk')
    const priorityDeals = [...deals]
      .filter((d) => ['At Risk', 'Stalled'].includes(d.status))
      .sort((a, b) => (b.openObjections ?? 0) - (a.openObjections ?? 0) || b.value - a.value)
      .slice(0, 8)
      .map((d) => ({
        ...d,
        reasons: db.objections
          .filter((o) => o.dealId === d.id && o.status === 'open')
          .slice(0, 2)
          .map((o) => o.label),
      }))
    return {
      metrics: {
        totalDeals: deals.length,
        pipelineValue: openDeals.reduce((sum, d) => sum + d.value, 0),
        atRiskDeals: atRiskList.length,
        valueAtRisk: atRiskList.reduce((sum, d) => sum + d.value, 0),
        recentActivity: interactions.filter((i) => new Date(i.date).getTime() >= weekAgo).length,
        wonValue: deals.filter((d) => d.stage === 'Closed Won').reduce((s, d) => s + d.value, 0),
      },
      deals: deals.sort((a, b) => new Date(b.lastInteractionAt) - new Date(a.lastInteractionAt)),
      priorityDeals,
      interactions: interactions.slice(0, 6).map((i) => ({
        ...i,
        company: deals.find((d) => d.id === i.dealId)?.company ?? 'Unknown',
      })),
      pipeline: ['Discovery', 'Proposal', 'Negotiation', 'Closed Won'].map((stage) => {
        const items = deals.filter((d) => d.stage === stage)
        return { stage, count: items.length, value: items.reduce((s, d) => s + d.value, 0) }
      }),
    }
  },

  async listDeals({ search = '' } = {}) {
    await delay(180)
    const db = load()
    const q = search.trim().toLowerCase()
    return db.deals
      .map((d) => dealWithMeta(d, db))
      .filter((d) => !q || d.company.toLowerCase().includes(q) || d.owner.toLowerCase().includes(q))
      .sort((a, b) => new Date(b.lastInteractionAt) - new Date(a.lastInteractionAt))
  },

  async getDeal(id) {
    await delay(200)
    const db = load()
    const deal = db.deals.find((d) => d.id === id)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    const interactions = db.interactions.filter((i) => i.dealId === id).sort(byDateDesc)
    const contacts = getLinkedDemoContacts(id, db)
    return {
      ...dealWithMeta(deal, db),
      interactions,
      concerns: db.concerns.filter((c) => c.dealId === id),
      objections: db.objections.filter((o) => o.dealId === id),
      contacts,
      unrecognizedSpeakers: demoUnrecognizedSpeakers(interactions, contacts),
    }
  },

  async createDeal(body) {
    await delay(420)
    const db = load()
    const deal = {
      id: uid('deal'),
      company: body.company,
      value: Number(body.value) || 0,
      currency: 'INR',
      stage: body.stage || 'Discovery',
      status: body.status || 'New',
      owner: body.owner || 'Rhea Kapoor',
      industry: body.industry || '',
      location: '',
      employees: '',
      createdAt: new Date().toISOString(),
      healthScore: 60,
      summary: body.summary || '',
    }
    db.deals.unshift(deal)
    save(db)
    return dealWithMeta(deal, db)
  },

  async updateDeal(id, body) {
    await delay(260)
    const db = load()
    const deal = db.deals.find((d) => d.id === id)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    if (body.company_name !== undefined || body.company !== undefined) {
      deal.company = String(body.company_name ?? body.company).trim()
    }
    if (body.deal_value !== undefined || body.value !== undefined) {
      deal.value = Number(body.deal_value ?? body.value) || 0
    }
    if (body.stage !== undefined) deal.stage = body.stage
    if (body.status !== undefined) deal.status = body.status
    if (body.industry !== undefined) deal.industry = body.industry ?? ''
    if (body.location !== undefined) deal.location = body.location ?? ''
    if (body.employees !== undefined) deal.employees = body.employees ?? ''
    if (body.website !== undefined) deal.website = body.website ?? ''
    if (body.summary !== undefined) deal.summary = body.summary ?? ''
    if (body.health_score !== undefined || body.healthScore !== undefined) {
      const nextHealth = body.health_score !== undefined ? body.health_score : body.healthScore
      deal.healthScore = nextHealth === null || nextHealth === '' ? null : Number(nextHealth)
    }
    deal.updatedAt = new Date().toISOString()
    save(db)
    return {
      ...dealWithMeta(deal, db),
      recordedStatus: deal.status,
      interactions: db.interactions.filter((i) => i.dealId === id).sort(byDateDesc),
      concerns: db.concerns.filter((c) => c.dealId === id),
      objections: db.objections.filter((o) => o.dealId === id),
    }
  },

  async updateConcern(dealId, concernId, body) {
    await delay(180)
    const db = load()
    const concern = db.concerns.find((c) => c.dealId === dealId && c.id === concernId)
    if (!concern) {
      const err = new Error('Concern not found')
      err.status = 404
      throw err
    }
    if (body.status !== undefined) concern.status = body.status
    if (body.label !== undefined) concern.label = body.label
    if (body.detail !== undefined) concern.detail = body.detail
    if (body.owner_id !== undefined || body.owner !== undefined) concern.owner = body.owner ?? concern.owner ?? ''
    if (body.due_date !== undefined || body.dueDate !== undefined) {
      concern.dueDate = body.due_date !== undefined ? body.due_date : body.dueDate
    }
    concern.updatedAt = new Date().toISOString()
    save(db)
    return { ...concern }
  },

  async updateObjection(dealId, objectionId, body) {
    await delay(180)
    const db = load()
    const objection = db.objections.find((o) => o.dealId === dealId && o.id === objectionId)
    if (!objection) {
      const err = new Error('Objection not found')
      err.status = 404
      throw err
    }
    if (body.status !== undefined) objection.status = body.status
    if (body.label !== undefined) objection.label = body.label
    if (body.detail !== undefined) objection.detail = body.detail
    if (body.owner_id !== undefined || body.owner !== undefined) {
      objection.owner = body.owner ?? objection.owner ?? ''
    }
    if (body.due_date !== undefined || body.dueDate !== undefined) {
      objection.dueDate = body.due_date !== undefined ? body.due_date : body.dueDate
    }
    objection.updatedAt = new Date().toISOString()
    if (body.status === 'resolved') objection.resolvedAt = objection.updatedAt
    save(db)
    return { ...objection }
  },

  async updateCommitment(dealId, commitmentId, body) {
    await delay(150)
    const db = load()
    db.commitments ??= []
    const commitment = db.commitments.find((c) => c.dealId === dealId && c.id === commitmentId)
    if (!commitment) {
      const err = new Error('Commitment not found')
      err.status = 404
      throw err
    }
    if (body.status !== undefined) commitment.status = body.status
    if (body.label !== undefined) commitment.label = body.label
    if (body.detail !== undefined) commitment.detail = body.detail
    if (body.due_date !== undefined || body.dueDate !== undefined) {
      commitment.dueDate = body.due_date !== undefined ? body.due_date : body.dueDate
    }
    commitment.updatedAt = new Date().toISOString()
    save(db)
    return { ...commitment }
  },

  async updateWorkspaceTimezone(timezone) {
    await delay(100)
    const db = load()
    db.workspaceTimezone = timezone
    save(db)
    return { workspace_timezone: timezone }
  },

  async addInteraction(dealId, body) {
    await delay(400)
    const db = load()
    const deal = db.deals.find((d) => d.id === dealId)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    const item = {
      id: `INT-${Math.floor(3000 + Math.random() * 6000)}`,
      dealId,
      type: body.type || 'note',
      date: body.date || new Date().toISOString(),
      author: body.author || 'Rhea Kapoor',
      title: body.title || 'Customer note',
      content: body.content,
      memoryStatus: 'pending',
      tags: body.tags || [],
    }
    db.interactions.unshift(item)
    if (db.briefs?.[dealId]) {
      db.briefs[dealId] = {
        ...db.briefs[dealId],
        status: 'stale',
        isStale: true,
      }
    }
    save(db)
    return item
  },

  async getDealDiff(dealId) {
    await delay(100)
    const db = load()
    const interactions = db.interactions
      .filter((i) => i.dealId === dealId)
      .sort((a, b) => new Date(a.date) - new Date(b.date))
    const meetings = interactions.filter((i) => i.type === 'call' || i.type === 'meeting')
    if (meetings.length < 2) {
      return {
        deal_id: dealId,
        has_baseline: false,
        anchor_type: 'none',
        anchor_at: null,
        anchor_interaction_id: null,
        message: 'First meeting — no previous baseline yet.',
        new_interactions: [],
        opened_concerns: [],
        resolved_concerns: [],
        opened_objections: [],
        resolved_objections: [],
        opened_commitments: [],
        completed_commitments: [],
        deal_changes: [],
      }
    }
    const anchor = meetings[meetings.length - 2]
    const anchorTs = new Date(anchor.date).getTime()
    const newInteractions = interactions
      .filter((i) => new Date(i.date).getTime() > anchorTs)
      .map((i) => ({ id: i.id, interaction_type: i.type, title: i.title, timestamp: i.date }))
    return {
      deal_id: dealId,
      has_baseline: true,
      anchor_type: 'previous_meeting',
      anchor_at: anchor.date,
      anchor_interaction_id: anchor.id,
      message: `${newInteractions.length} change${newInteractions.length === 1 ? '' : 's'} since previous meeting.`,
      new_interactions: newInteractions,
      opened_concerns: [],
      resolved_concerns: [],
      opened_objections: [],
      resolved_objections: [],
      opened_commitments: [],
      completed_commitments: [],
      deal_changes: [],
    }
  },

  async uploadTranscript(dealId, { file = null, content = '', type = 'call', title = '' } = {}) {
    let raw = content
    if (file) {
      if (file.size > 256 * 1024) {
        const err = new Error('Transcript exceeds maximum size of 256 KB.')
        err.status = 413
        throw err
      }
      raw = await file.text()
    } else if (new TextEncoder().encode(raw).length > 256 * 1024) {
      const err = new Error('Transcript exceeds maximum size of 256 KB.')
      err.status = 413
      throw err
    }
    const cleaned = raw
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('WEBVTT') && !l.includes('-->') && !/^\d+$/.test(l))
      .map((l) => l.replace(/<v(?:\.[^>\s]+)*\s+([^>]+)>/i, '$1: ').replace(/<\/?[^>]+>/g, '').trim())
      .filter(Boolean)
      .join('\n')
    if (!cleaned) {
      const err = new Error('Transcript contains no readable dialogue after parsing.')
      err.status = 422
      throw err
    }
    return demo.addInteraction(dealId, {
      type: type === 'meeting' ? 'meeting' : 'call',
      title: title || cleaned.split('\n')[0].slice(0, 64),
      content: cleaned,
    })
  },

  async getBrief(dealId) {
    await delay(120)
    const db = load()
    const deal = db.deals.find((d) => d.id === dealId)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    const interactions = db.interactions.filter((i) => i.dealId === dealId).sort(byDateDesc)
    const sourceLatestId = interactions[0]?.id ?? null
    const sourceCount = interactions.length
    const existing = db.briefs?.[dealId]
    if (
      existing &&
      existing.sourceLatestId === sourceLatestId &&
      existing.sourceCount === sourceCount &&
      existing.status !== 'stale'
    ) {
      return existing
    }
    const brief = {
      ...buildBriefing(deal, db),
      generationMode: 'deterministic',
      status: 'ready',
      isStale: false,
      sourceLatestId,
      sourceCount,
    }
    db.briefs ??= {}
    db.briefs[dealId] = brief
    save(db)
    return brief
  },

  async briefing(dealId) {
    await delay(420)
    const db = load()
    const deal = db.deals.find((d) => d.id === dealId)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    const interactions = db.interactions.filter((i) => i.dealId === dealId).sort(byDateDesc)
    const brief = {
      ...buildBriefing(deal, db),
      generationMode: 'deterministic',
      status: 'ready',
      isStale: false,
      sourceLatestId: interactions[0]?.id ?? null,
      sourceCount: interactions.length,
    }
    db.briefs ??= {}
    db.briefs[dealId] = brief
    save(db)
    return brief
  },

  async ask(dealId, question) {
    await delay(700)
    const db = load()
    const deal = db.deals.find((d) => d.id === dealId)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    return answerQuestion(deal, db, question)
  },

  async intelligence() {
    await delay(240)
    const db = load()
    const deals = db.deals.map((d) => dealWithMeta(d, db))
    const interactions = [...db.interactions].sort(byDateDesc)
    const memorySync = interactions.reduce(
      (acc, i) => {
        if (i.memoryStatus === 'pending') acc.pending += 1
        else if (i.memoryStatus === 'failed') acc.failed += 1
        else if (i.memoryStatus === 'not_configured') acc.notConfigured += 1
        else acc.synced += 1
        return acc
      },
      { synced: 0, pending: 0, failed: 0, notConfigured: 0 },
    )
    return {
      deals,
      concerns: db.concerns,
      objections: db.objections,
      interactions,
      memorySync,
    }
  },

  async getNudges() {
    await delay(100)
    const db = load()
    const STALE_DAYS = 14
    const nowMs = Date.now()
    const cutoffMs = nowMs - STALE_DAYS * 24 * 60 * 60 * 1000
    const todayStr = new Date().toISOString().slice(0, 10)
    const closedStages = new Set(['closed won', 'closed lost'])
    const activeDeals = db.deals.filter(
      (d) =>
        !closedStages.has(String(d.stage || '').toLowerCase()) &&
        !['won', 'lost'].includes(String(d.status || '').toLowerCase()),
    )
    const byId = new Map(activeDeals.map((d) => [d.id, d]))
    const items = []

    for (const d of activeDeals) {
      const ints = db.interactions.filter((i) => i.dealId === d.id).sort(byDateDesc)
      const lastIso = ints[0]?.date ?? d.createdAt
      if (lastIso && new Date(lastIso).getTime() < cutoffMs) {
        const silentDays = Math.max(STALE_DAYS, Math.floor((nowMs - new Date(lastIso).getTime()) / 86400000))
        items.push({
          id: `stale-${d.id}`,
          kind: 'stale_deal',
          dealId: d.id,
          companyName: d.company,
          title: `No activity for ${silentDays} days`,
          detail: `Last interaction was more than ${STALE_DAYS} days ago.`,
          severity: 'medium',
          occurredAt: lastIso,
        })
      }
    }

    for (const o of db.objections ?? []) {
      const deal = byId.get(o.dealId)
      if (!deal || o.status !== 'open' || String(o.severity || '').toLowerCase() !== 'high') continue
      items.push({
        id: `objection-${o.id}`,
        kind: 'high_risk_objection',
        dealId: deal.id,
        companyName: deal.company,
        title: o.label,
        detail: o.quote || o.detail || 'Open high-risk objection.',
        severity: 'high',
        occurredAt: o.updatedAt || o.createdAt || new Date().toISOString(),
      })
    }

    for (const c of db.commitments ?? []) {
      const deal = byId.get(c.dealId)
      if (!deal || c.status !== 'open' || !c.dueDate || c.dueDate >= todayStr) continue
      const daysOverdue = Math.max(1, Math.floor((Date.parse(todayStr) - Date.parse(c.dueDate)) / 86400000))
      items.push({
        id: `commitment-${c.id}`,
        kind: 'overdue_commitment',
        dealId: deal.id,
        companyName: deal.company,
        title: `${c.direction === 'ours' ? 'Our commitment' : 'Customer commitment'} overdue (${daysOverdue}d)`,
        detail: c.label,
        severity: c.direction === 'ours' ? 'high' : 'medium',
        occurredAt: c.updatedAt || c.createdAt || new Date().toISOString(),
      })
    }

    items.sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high') || String(b.occurredAt).localeCompare(String(a.occurredAt)))
    return { staleDays: STALE_DAYS, count: items.length, items }
  },

  async listContacts({ search = '' } = {}) {
    await delay(100)
    const db = load()
    const q = normDemoText(search)
    return (db.contacts ?? [])
      .filter((c) => !q || normDemoText(c.name).includes(q) || normDemoText(c.email).includes(q))
      .map((c) => ({ ...c }))
  },

  async createContact(body) {
    await delay(160)
    const db = load()
    db.contacts ??= []
    const email = normDemoEmail(body.email)
    const normName = normDemoText(body.name)
    const normComp = normDemoText(body.company_name ?? body.companyName)
    let existing = null
    if (email) {
      existing = db.contacts.find((c) => normDemoEmail(c.email) === email)
    } else if (normName && normComp) {
      existing = db.contacts.find(
        (c) => normDemoText(c.name) === normName && normDemoText(c.companyName) === normComp,
      )
    }
    if (existing) return { ...existing }
    const created = {
      id: uid('con-person'),
      name: String(body.name).trim(),
      email,
      companyName: body.company_name ?? body.companyName ?? null,
      title: body.title ?? null,
      phone: body.phone ?? null,
    }
    db.contacts.push(created)
    save(db)
    return { ...created }
  },

  async updateContact(contactId, body) {
    await delay(160)
    const db = load()
    const contact = (db.contacts ?? []).find((c) => c.id === contactId)
    if (!contact) {
      const err = new Error('Contact not found')
      err.status = 404
      throw err
    }
    if (body.name !== undefined) contact.name = String(body.name).trim()
    if (body.email !== undefined) {
      const nextEmail = normDemoEmail(body.email)
      if (
        nextEmail &&
        (db.contacts ?? []).some((c) => c.id !== contactId && normDemoEmail(c.email) === nextEmail)
      ) {
        const err = new Error('Another contact in this workspace already uses this email')
        err.status = 409
        throw err
      }
      contact.email = nextEmail
    }
    if (body.company_name !== undefined || body.companyName !== undefined) {
      contact.companyName = body.company_name ?? body.companyName ?? null
    }
    if (body.title !== undefined) contact.title = body.title ?? null
    if (body.phone !== undefined) contact.phone = body.phone ?? null
    save(db)
    return { ...contact }
  },

  async listDealContacts(dealId) {
    await delay(100)
    return getLinkedDemoContacts(dealId, load())
  },

  async linkDealContact(dealId, body) {
    await delay(160)
    const db = load()
    const deal = db.deals.find((d) => d.id === dealId)
    if (!deal) {
      const err = new Error('Deal not found')
      err.status = 404
      throw err
    }
    db.contacts ??= []
    db.dealContacts ??= []
    let contact = null
    if (body.contact_id) {
      contact = db.contacts.find((c) => c.id === body.contact_id)
      if (!contact) {
        const err = new Error('Contact not found')
        err.status = 404
        throw err
      }
    } else {
      const email = normDemoEmail(body.email)
      const companyName = body.company_name ?? body.companyName ?? deal.company
      const normName = normDemoText(body.name)
      const normComp = normDemoText(companyName)
      if (email) {
        contact = db.contacts.find((c) => normDemoEmail(c.email) === email)
      } else if (normName && normComp) {
        contact = db.contacts.find(
          (c) => normDemoText(c.name) === normName && normDemoText(c.companyName) === normComp,
        )
      }
      if (!contact) {
        contact = {
          id: uid('con-person'),
          name: String(body.name).trim(),
          email,
          companyName,
          title: body.title ?? null,
          phone: body.phone ?? null,
        }
        db.contacts.push(contact)
      }
    }
    const existingLink = db.dealContacts.find(
      (dc) => dc.dealId === dealId && dc.contactId === contact.id,
    )
    if (existingLink) {
      if (body.role !== undefined) existingLink.role = body.role ?? null
    } else {
      db.dealContacts.push({ dealId, contactId: contact.id, role: body.role ?? null })
    }
    save(db)
    const role = db.dealContacts.find(
      (dc) => dc.dealId === dealId && dc.contactId === contact.id,
    )?.role ?? null
    return { ...contact, role }
  },

  async unlinkDealContact(dealId, contactId) {
    await delay(140)
    const db = load()
    db.dealContacts = (db.dealContacts ?? []).filter(
      (dc) => !(dc.dealId === dealId && dc.contactId === contactId),
    )
    save(db)
  },
}

/* --------------------------------------------------------------- briefing */

const recommendationFor = (concern, deal) => {
  switch (concern.category) {
    case 'security':
      return 'Walk in with the SOC 2 Type II report, ISO 27001 certificate and the latest pen-test summary. Send the same pack to Sandeep 24 hours before the call so legal can start in parallel.'
    case 'budget':
      return 'Reframe the ask as a 10-seat, fixed-scope pilot funded from the current budget, with a 6-week ROI model. Put the full rollout on the February agenda instead of the December one.'
    case 'commercial':
      return 'Bring two commercial options: a standard 12-month term and a 9-month term with a termination-for-convenience clause priced in. Let procurement choose rather than negotiate.'
    case 'champion':
      return 'Map a second sponsor before the next call. Ask the former champion for an introduction to the new operations lead and confirm who owns the budget.'
    case 'compliance':
      return 'Send the DPA annex with retention and sub-processor details. Offer a 30-minute compliance call to close it in one pass.'
    default:
      return `Confirm the next step in writing after the meeting and log it against the ${deal.company} timeline the same day.`
  }
}

function buildBriefing(deal, db) {
  const interactions = db.interactions.filter((i) => i.dealId === deal.id).sort(byDateDesc)
  const concerns = db.concerns.filter((c) => c.dealId === deal.id)
  const objections = db.objections.filter((o) => o.dealId === deal.id)
  const openObjections = objections.filter((o) => o.status === 'open')
  const recent = interactions.slice(0, 3)
  const first = interactions[interactions.length - 1]

  const spanDays = first ? Math.round((Date.now() - new Date(first.date)) / 864e5) : 0

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  const industryKnown =
    deal.industry && !['unspecified', '—', '-', ''].includes(String(deal.industry).toLowerCase())
  const overview = interactions.length
    ? `${deal.company} is ${industryKnown ? `a ${deal.industry.toLowerCase()} account` : 'an account'} in ${deal.stage} stage worth ${money(deal.value)}, owned by ${deal.owner}. ${plural(interactions.length, 'interaction')} are on record over ${plural(Math.max(spanDays, 1), 'day')}. The most recent signal is from ${new Date(interactions[0].date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: ${interactions[0].title}.`
    : `${deal.company} is a new ${deal.stage} opportunity worth ${money(deal.value)}. No interactions have been captured yet, so this briefing is based on deal metadata only.`

  const developments = recent.map((i) => `${i.title} — ${i.content.split('. ')[0]}.`)

  const suggestedQuestions = []
  concerns.forEach((c) => {
    if (c.category === 'security')
      suggestedQuestions.push('What evidence does their security team still need?')
    if (c.category === 'budget')
      suggestedQuestions.push('What is the smallest pilot they can approve now?')
    if (c.category === 'commercial')
      suggestedQuestions.push('Which commercial terms are still unresolved?')
    if (c.category === 'champion')
      suggestedQuestions.push('Who is the active executive sponsor?')
  })
  suggestedQuestions.push(
    'What should I open with in the next meeting?',
    'What objections remain unresolved?',
  )

  const recommendations = []
  ;[...concerns].sort((a, b) => sev(b.severity) - sev(a.severity)).forEach((c) => {
    if (recommendations.length < 3) recommendations.push(recommendationFor(c, deal))
  })
  if (!recommendations.length)
    recommendations.push(
      'Capture the next interaction in DealMind so the briefing stays accurate, then confirm the buying committee and the decision date.',
    )

  const riskLevel =
    deal.status === 'At Risk' || openObjections.length >= 2
      ? 'High'
      : deal.status === 'Stalled'
        ? 'Medium'
        : 'Low'

  return {
    dealId: deal.id,
    generatedAt: new Date().toISOString(),
    riskLevel,
    headline:
      openObjections.length || concerns.length
        ? deal.status === 'At Risk'
          ? `${deal.company} is at risk: ${plural(openObjections.length, 'open objection')} and ${plural(concerns.length, 'tracked concern')}.`
          : `${deal.company} is in ${deal.stage.toLowerCase()} with ${plural(openObjections.length, 'open objection')}.`
        : `${deal.company} has no captured objections or concerns yet — log the next interaction to ground this briefing.`,
    customerOverview: overview,
    previousConcerns: concerns.map((c) => ({
      id: c.id,
      label: c.label,
      detail: c.detail,
      severity: c.severity,
      status: c.status,
      sourceInteractionIds: c.sourceInteractionIds,
    })),
    recentDevelopments: developments,
    unresolvedObjections: openObjections.map((o) => ({
      id: o.id,
      label: o.label,
      sourceInteractionIds: o.sourceInteractionIds,
    })),
    suggestedQuestions: [...new Set(suggestedQuestions)].slice(0, 4),
    recommendations,
    references: recent.map((i) => ({
      interactionId: i.id,
      date: i.date,
      type: i.type,
      quote: i.content.split('. ').slice(0, 2).join('. '),
    })),
  }
}

const sev = (s) => ({ critical: 3, high: 2, medium: 1, low: 0 })[s] ?? 0

/* --------------------------------------------------------------- Q&A engine */

const INTENTS = [
  {
    id: 'security',
    match: /security|compliance|soc|iso|pen.?test|dpa|residency|data/i,
    build: (deal, hits, concerns, objections) => {
      const c = concerns.filter((x) => x.category === 'security' || x.category === 'compliance')
      if (!c.length && !hits.length) return null
      const openSecurity = (objections ?? []).some(
        (o) => o.status === 'open' && /soc|iso|security|compliance|pen.?test/i.test(o.label),
      )
      return {
        text: `${deal.company} raised security and compliance as the gating item. ${
          c.length ? c.map((x) => x.detail).join(' ') : `In ${hits[0].id} they said: “${hits[0].content.split('. ').slice(0, 2).join('. ')}.”`
        } ${
          openSecurity
            ? 'Their legal team will not start review until that evidence lands, so treat it as a hard blocker rather than a nice-to-have.'
            : ''
        }`.trim(),
      }
    },
  },
  {
    id: 'postponement',
    match: /postpon|delay|budget|freez|why.*(late|slow)|q1|defer/i,
    build: (deal, hits, concerns) => {
      const c = concerns.find((x) => x.category === 'budget')
      const quote = hits.find((h) => /budget|postpon|frozen/i.test(h.content))
      if (!c && !quote) return null
      return {
        text: `The purchase was postponed because ${c ? c.detail : 'the buyer froze new vendor spend.'} ${
          quote ? `In ${quote.id} the buyer said: “${quote.content.split('. ').slice(0, 2).join('. ')}.”` : ''
        } A 10-seat pilot funded from the existing budget is the only path that can move this quarter.`.trim(),
      }
    },
  },
  {
    id: 'pilot',
    match: /pilot|smallest|carve|trial|roi|cheapest|start small/i,
    build: (deal, hits, concerns) => {
      const pilotNotes = hits.filter((h) => /pilot|10-seat|roi/i.test(h.content))
      const budget = concerns.find((x) => x.category === 'budget')
      if (!pilotNotes.length && !budget) return null
      const lead = pilotNotes[0]
      return {
        text: `A 10-seat pilot is the smallest thing ${deal.company} can approve from the existing budget without waiting for the Q1 FY27 cycle.${
          lead ? ` In ${lead.id}: “${lead.content.split('. ').slice(0, 2).join('. ')}.”` : ''
        } ${budget ? `It directly addresses the “${budget.label}” concern.` : ''} Bring a fixed 6-week scope and an ROI model to the next call.`,
      }
    },
  },
  {
    id: 'objections',
    match: /objection|unresolved|blocker|pushback|concern|hold.*up|stopping/i,
    build: (deal, hits, concerns, objections) => {
      const open = objections.filter((o) => o.status === 'open')
      if (!open.length) return null
      return {
        text: `${open.length} objection${open.length === 1 ? '' : 's'} remain open on ${deal.company}:\n${open
          .map((o) => `• ${o.label}`)
          .join('\n')}\nThe security evidence request is the one that blocks everything else.`,
      }
    },
  },
  {
    id: 'next-meeting',
    match: /next meeting|prepare|agenda|tomorrow|discuss|open with|brief/i,
    build: (deal, hits, concerns) => {
      const top = [...concerns].sort((a, b) => sev(b.severity) - sev(a.severity))[0]
      if (!top) return null
      return {
        text: `Open with the pilot: a 10-seat, 6-week scope funded from the current budget. Then close the security gate — bring SOC 2 Type II, ISO 27001 and the pen-test summary and send them 24 hours ahead. Finish by agreeing the February date for the full rollout and who signs. The single highest-risk item is “${top.label}”.`,
      }
    },
  },
  {
    id: 'champion',
    match: /champion|sponsor|stakeholder|contact|who.*(decide|sign|own|involved)/i,
    build: (deal, hits, concerns, objections) => {
      const roleSuffix = /\b(Lead|Team|Manager|Director|Officer|Executive|Engineering|Review|Model|Success|Head|Desk|Ops)\b/
      const fromNotes = hits
        .flatMap((h) => h.content.match(/[A-Z][a-z]+ [A-Z][a-z]+/g) || [])
        .filter((n) => !roleSuffix.test(n))
      const fromObjections = (objections ?? [])
        .map((o) => o.owner)
        .filter((n) => n && /^[A-Z][a-z]+(?: [A-Z][a-z]+)+$/.test(n))
      const people = [...new Set([...fromNotes, ...fromObjections])].filter((n) => n !== deal.owner)
      const champion = concerns.find((c) => c.category === 'champion')
      if (!people.length && !champion) return null
      return {
        text: `The people on record for ${deal.company}: ${people.length ? people.slice(0, 6).join(', ') + '. ' : ''}Your account owner is ${deal.owner}.${champion ? ` Champion signal: ${champion.detail}` : ''} Confirm who holds budget authority before the next call — that is the gap that most often stalls a deal at this stage.`,
      }
    },
  },
  {
    id: 'pricing',
    match: /price|pricing|cost|commercial|discount|seat|value/i,
    build: (deal, hits, concerns) => {
      const c = concerns.find((x) => x.category === 'commercial')
      if (!c) return null
      return {
        text: `Commercial position: ${c.detail} The current proposal is ${money(deal.value)}. Prepare a fallback option instead of a discount so procurement has something to choose between.`,
      }
    },
  },
]

function answerQuestion(deal, db, question) {
  const interactions = db.interactions.filter((i) => i.dealId === deal.id).sort(byDateDesc)
  const concerns = db.concerns.filter((c) => c.dealId === deal.id)
  const objections = db.objections.filter((o) => o.dealId === deal.id)

  const words = question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3)
  const scored = interactions
    .map((i) => {
      const hay = `${i.title} ${i.content} ${(i.tags || []).join(' ')}`.toLowerCase()
      const score = words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0)
      return { i, score }
    })
    .sort((a, b) => b.score - a.score)

  const hits = scored.filter((s) => s.score > 0).map((s) => s.i).slice(0, 3)
  const context = hits.length ? hits : interactions.slice(0, 8)
  const evidenceFor = hits.length ? hits : interactions.slice(0, 2)

  for (const intent of INTENTS) {
    if (!intent.match.test(question)) continue
    const built = intent.build(deal, context, concerns, objections)
    if (built) {
      return {
        answer: built.text,
        evidence: evidenceFor.map((i) => ({
          interactionId: i.id,
          date: i.date,
          type: i.type,
          snippet: i.content.split('. ').slice(0, 2).join('. '),
        })),
        confidence: hits.length ? 'high' : 'medium',
      }
    }
  }

  if (hits.length) {
    return {
      answer: `Here is what the record shows for ${deal.company}:\n${hits
        .map((h) => `• ${new Date(h.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} — ${h.title}: ${h.content.split('. ')[0]}.`)
        .join('\n')}\nAsk me about security, the budget freeze, pricing or the next meeting to go deeper.`,
      evidence: hits.map((i) => ({
        interactionId: i.id,
        date: i.date,
        type: i.type,
        snippet: i.content.split('. ').slice(0, 2).join('. '),
      })),
      confidence: 'medium',
    }
  }

  return {
    answer: `I do not have a strong match for that in the ${deal.company} record yet. The captured interactions cover ${interactions.length} conversations; try asking about security, the budget freeze, unresolved objections, pricing or the next meeting.`,
    evidence: [],
    confidence: 'low',
  }
}
