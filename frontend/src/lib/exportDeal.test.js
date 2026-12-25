import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_PREVIEW_LABEL,
  extractCustomerQuotes,
  formatBriefExport,
} from './exportDeal'

const DEAL = {
  id: 'deal-acme',
  company: 'Acme Technologies',
  stage: 'Proposal',
  status: 'At Risk',
  riskLevel: 'High',
  owner: 'Rhea Kapoor',
  summary: 'Internal note: champion wants a quiet discount before CFO review.',
  contacts: [{ id: 'c1', name: 'Priya Nair', role: 'VP Engineering' }],
  interactions: [
    {
      id: 'int-1',
      type: 'meeting',
      date: '2026-12-10T10:00:00Z',
      title: 'Security review call',
      content:
        'Rhea Kapoor: We can offer a 10 percent discount internally.\nPriya Nair: Customer data must stay in India before procurement signs.\nCustomer: Security review is our biggest blocker right now.',
    },
    {
      id: 'int-2',
      type: 'note',
      date: '2026-12-12T10:00:00Z',
      title: 'Internal debrief note',
      content: 'Internal note: I think the CFO looked skeptical about timeline.',
    },
    {
      id: 'int-3',
      type: 'call',
      date: '2026-12-14T10:00:00Z',
      title: 'Follow-up call',
      content: 'Rep: Let me chase legal on our side.\nProspect: Send us the SOC2 report before Friday.',
    },
  ],
  concerns: [
    {
      id: 'con-1',
      label: 'Budget freeze',
      detail: 'CFO paused discretionary spend.',
      status: 'open',
      quote: 'Budget freeze might push this to next quarter',
      sourceInteractionIds: ['int-2'],
    },
  ],
  objections: [
    {
      id: 'obj-1',
      label: 'Data residency required',
      status: 'open',
      severity: 'high',
      quote: 'Customer data must stay in India before procurement signs.',
      sourceInteractionIds: ['int-1'],
    },
    {
      id: 'obj-2',
      label: 'Resolved SSO question',
      status: 'resolved',
      severity: 'medium',
      quote: 'Do you support SAML?',
      sourceInteractionIds: ['int-1'],
    },
  ],
}

const BRIEF = {
  headline: 'Security review is blocking procurement.',
  riskLevel: 'high',
  unresolvedObjections: DEAL.objections.filter((o) => o.status === 'open'),
  previousConcerns: DEAL.concerns,
  references: [
    {
      interactionId: 'int-1',
      quote: 'Customer data must stay in India before procurement signs.',
    },
    {
      interactionId: 'int-1',
      quote: 'We can offer a 10 percent discount internally.',
    },
    {
      interactionId: 'int-2',
      quote: 'Internal note: I think the CFO looked skeptical about timeline.',
    },
    {
      interactionId: 'int-3',
      quote: 'Let me chase legal on our side.',
    },
    {
      interactionId: 'int-3',
      quote: 'Send us the SOC2 report before Friday.',
    },
    {
      interactionId: 'int-1',
      quote: 'Security review is our biggest blocker right now.',
    },
  ],
}

describe('exportDeal', () => {
  it('omits mixed speakers, internal notes and missing sources even with contact attribution', () => {
    const quote = 'Customer: Pilot approved.\nRep: Internal discount limit 15%.'
    const deal = { ...DEAL, interactions: [
      { id: 'call', type: 'call', content: quote },
      { id: 'note', type: 'note', content: 'Private pricing' },
    ] }
    const references = [
      { interactionId: 'call', quote },
      { interactionId: 'note', quote: 'Private pricing', contactName: 'Priya Nair' },
      { interactionId: 'missing', quote: 'Customer: Unverified' },
    ]
    expect(extractCustomerQuotes({ deal, brief: { references } })).toEqual([])
  })

  it('uses the required internal preview warning label', () => {
    expect(EXPORT_PREVIEW_LABEL).toBe('Internal - check before sharing with a customer')
  })

  it('defaults to open objections, customer quotes, and deal link only', () => {
    expect(DEFAULT_EXPORT_OPTIONS).toEqual({
      includeInternalNotes: false,
      includeRiskLevels: false,
      includeConcerns: false,
      includeFullTranscripts: false,
    })

    const slack = formatBriefExport({
      format: 'slack',
      deal: DEAL,
      brief: BRIEF,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
    })

    expect(slack).toContain('Data residency required')
    expect(slack).not.toContain('Resolved SSO question')
    expect(slack).toContain('Customer data must stay in India before procurement signs.')
    expect(slack).toContain('https://dealmind.app/deals/deal-acme')

    // Must exclude sensitive/internal fields by default
    expect(slack).not.toContain('champion wants a quiet discount')
    expect(slack).not.toContain('Risk level')
    expect(slack).not.toContain('High risk')
    expect(slack).not.toContain('Budget freeze')
    expect(slack).not.toContain('Full transcript')
    expect(slack).not.toContain('Internal debrief note')
  })

  it('includes only customer speech in quotes, never internal notes or team members', () => {
    const quotes = extractCustomerQuotes({
      deal: DEAL,
      brief: BRIEF,
      currentUserName: 'Rhea Kapoor',
    })
    const texts = quotes.map((q) => q.quote)

    // Linked customer contact, explicit Customer:/Prospect: labels included
    expect(texts).toContain('Customer data must stay in India before procurement signs.')
    expect(texts).toContain('Security review is our biggest blocker right now.')
    expect(texts).toContain('Send us the SOC2 report before Friday.')

    // Team member (Rhea Kapoor / Rep) and internal note excluded
    expect(texts).not.toContain('We can offer a 10 percent discount internally.')
    expect(texts).not.toContain('Internal note: I think the CFO looked skeptical about timeline.')
    expect(texts).not.toContain('Let me chase legal on our side.')
  })

  it('includes opt-in sections only when explicitly enabled', () => {
    const whatsapp = formatBriefExport({
      format: 'whatsapp',
      deal: DEAL,
      brief: BRIEF,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
      options: {
        includeInternalNotes: true,
        includeRiskLevels: true,
        includeConcerns: true,
        includeFullTranscripts: true,
      },
    })

    expect(whatsapp).toContain('Internal note: champion wants a quiet discount')
    expect(whatsapp).toContain('Risk level: High')
    expect(whatsapp).toContain('Budget freeze')
    expect(whatsapp).toContain('Full transcript')
    expect(whatsapp).toContain('Internal debrief note')
    expect(whatsapp).toContain('https://dealmind.app/deals/deal-acme')
  })

  it('hides verbatim objection labels sourced from internal notes unless internal notes are enabled', () => {
    const dealWithNoteObjection = {
      ...DEAL,
      objections: [
        {
          id: 'obj-note',
          label: 'Internal note: I think the CFO looked skeptical about timeline.',
          status: 'open',
          severity: 'high',
          quote: 'Internal note: I think the CFO looked skeptical about timeline.',
          sourceInteractionIds: ['int-2'],
        },
      ],
    }
    const briefWithNoteObjection = {
      ...BRIEF,
      unresolvedObjections: dealWithNoteObjection.objections,
    }

    const defaultOut = formatBriefExport({
      format: 'slack',
      deal: dealWithNoteObjection,
      brief: briefWithNoteObjection,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
    })
    expect(defaultOut).not.toContain('CFO looked skeptical')

    const withInternal = formatBriefExport({
      format: 'slack',
      deal: dealWithNoteObjection,
      brief: briefWithNoteObjection,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
      options: { includeInternalNotes: true },
    })
    expect(withInternal).toContain('CFO looked skeptical')
  })

  it('never exports quoted or forwarded email lines as customer quotes', () => {
    const emailDeal = {
      ...DEAL,
      interactions: [
        {
          id: 'int-email',
          type: 'email',
          date: '2026-12-15T10:00:00Z',
          title: 'Re: Pricing proposal',
          content: [
            'We can move forward once legal signs off.',
            '> Internal note: drop price by 40 percent if they stall.',
            'On Tue, Dec 14, 2026 at 3:00 PM Rhea Kapoor <rhea@dealmind.app> wrote:',
            'We approved the special Q4 discount privately.',
            'From: rhea@dealmind.app',
            'Subject: Fwd: Internal approval',
            'Secret margin floor is 25 percent.',
          ].join('\n'),
        },
      ],
    }
    const emailBrief = {
      ...BRIEF,
      unresolvedObjections: [],
      references: [
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'We can move forward once legal signs off.' },
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'Internal note: drop price by 40 percent if they stall.' },
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'On Tue, Dec 14, 2026 at 3:00 PM Rhea Kapoor <rhea@dealmind.app> wrote:' },
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'We approved the special Q4 discount privately.' },
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'From: rhea@dealmind.app' },
        { interactionId: 'int-email', contactName: 'Priya Nair', quote: 'Secret margin floor is 25 percent.' },
      ],
    }

    const texts = extractCustomerQuotes({
      deal: emailDeal,
      brief: emailBrief,
      currentUserName: 'Rhea Kapoor',
    }).map((q) => q.quote)

    expect(texts).toEqual(['We can move forward once legal signs off.'])
  })

  it('omits objections whose source interaction cannot be found when internal notes are off', () => {
    const dealWithMissingSources = {
      ...DEAL,
      objections: [
        {
          id: 'obj-no-ids',
          label: 'Blocker with no source ids',
          status: 'open',
          severity: 'high',
          sourceInteractionIds: [],
        },
        {
          id: 'obj-dangling',
          label: 'Blocker pointing to missing interaction',
          status: 'open',
          severity: 'high',
          sourceInteractionIds: ['int-does-not-exist'],
        },
        {
          id: 'obj-valid',
          label: 'Data residency required',
          status: 'open',
          severity: 'high',
          quote: 'Customer data must stay in India before procurement signs.',
          sourceInteractionIds: ['int-1'],
        },
      ],
    }
    const briefWithMissingSources = {
      ...BRIEF,
      unresolvedObjections: dealWithMissingSources.objections,
    }

    const defaultOut = formatBriefExport({
      format: 'slack',
      deal: dealWithMissingSources,
      brief: briefWithMissingSources,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
    })
    expect(defaultOut).toContain('Data residency required')
    expect(defaultOut).not.toContain('Blocker with no source ids')
    expect(defaultOut).not.toContain('Blocker pointing to missing interaction')

    const withInternal = formatBriefExport({
      format: 'slack',
      deal: dealWithMissingSources,
      brief: briefWithMissingSources,
      dealUrl: 'https://dealmind.app/deals/deal-acme',
      currentUserName: 'Rhea Kapoor',
      options: { includeInternalNotes: true },
    })
    expect(withInternal).toContain('Blocker with no source ids')
    expect(withInternal).toContain('Blocker pointing to missing interaction')
  })
})
