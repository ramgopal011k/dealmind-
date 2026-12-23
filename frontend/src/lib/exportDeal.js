export const EXPORT_PREVIEW_LABEL = 'Internal - check before sharing with a customer'

export const DEFAULT_EXPORT_OPTIONS = Object.freeze({
  includeInternalNotes: false,
  includeRiskLevels: false,
  includeConcerns: false,
  includeFullTranscripts: false,
})

const INTERNAL_SPEAKER_LABEL =
  /^(?:me|myself|us|we|our\s+team|team|rep|sales(?:\s+rep)?|ae|se|am|csm|account\s+executive|solutions?\s+engineer|agent|assistant|host|co-host|internal(?:\s+note)?|notes?|summary|agenda|next\s+steps?|action\s+items?)$/i

const EXTERNAL_SPEAKER_LABEL = /^(?:customer|client|prospect|buyer)$/i
const EXTERNAL_TAG = /\b(?:customer|client|prospect|buyer)\b/i
const INTERNAL_TAG = /\b(?:rep|sales|internal|ae|se|am|csm|team|host|agent)\b/i
const SPEAKER_PREFIX = /^\s*([A-Za-z][A-Za-z .'-]{0,48}?)(?:\s*\(([^)]{1,40})\))?\s*:\s*(.*)$/

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

function findQuoteLine(content, quote) {
  if (!content || !quote) return null
  const idx = content.toLowerCase().indexOf(quote.toLowerCase())
  if (idx === -1) return null
  const start = content.lastIndexOf('\n', idx) + 1
  const endIdx = content.indexOf('\n', idx)
  const end = endIdx === -1 ? content.length : endIdx
  return content.slice(start, end)
}

function matchesNameSet(label, nameSet) {
  const norm = normalizeText(label)
  if (!norm) return false
  if (nameSet.has(norm)) return true
  if (!norm.includes(' ')) {
    let matches = 0
    for (const full of nameSet) {
      if (full.split(' ')[0] === norm) matches += 1
    }
    return matches === 1
  }
  return false
}

function classifySpeaker(label, tag, internalNames, contactNames) {
  if (tag) {
    if (INTERNAL_TAG.test(tag)) return 'internal'
    if (EXTERNAL_TAG.test(tag)) return 'customer'
  }
  const norm = normalizeText(label)
  if (!norm) return 'unknown'
  if (INTERNAL_SPEAKER_LABEL.test(norm) || matchesNameSet(norm, internalNames)) return 'internal'
  if (EXTERNAL_SPEAKER_LABEL.test(norm) || matchesNameSet(norm, contactNames)) return 'customer'
  return 'unknown'
}

export function isCustomerSpeechQuote({
  quote,
  sourceInteraction,
  contactName = null,
  deal = null,
  currentUserName = null,
}) {
  const text = String(quote ?? '').trim()
  if (!text) return false

  const internalNames = new Set(
    [deal?.owner, currentUserName]
      .map(normalizeText)
      .filter((name) => name && name !== 'unassigned'),
  )
  const contactNames = new Set(
    (deal?.contacts ?? [])
      .map((c) => normalizeText(c?.name))
      .filter(Boolean),
  )

  // Check if the quote itself begins with a speaker/note prefix.
  const quotePrefix = SPEAKER_PREFIX.exec(text)
  if (quotePrefix) {
    const verdict = classifySpeaker(quotePrefix[1], quotePrefix[2], internalNames, contactNames)
    if (verdict === 'internal') return false
    if (verdict === 'customer') return true
  }

  // Check the source interaction line where the quote appears.
  if (sourceInteraction) {
    const line = findQuoteLine(sourceInteraction.content, text)
    if (line) {
      const linePrefix = SPEAKER_PREFIX.exec(line)
      if (linePrefix) {
        const verdict = classifySpeaker(linePrefix[1], linePrefix[2], internalNames, contactNames)
        if (verdict === 'internal') return false
        if (verdict === 'customer') return true
      }
    }

    const type = normalizeText(sourceInteraction.type ?? sourceInteraction.interaction_type)
    if (type === 'note' || type === 'internal_note') {
      // Plain internal notes are never treated as customer speech unless explicitly attributed above.
      return Boolean(contactName && matchesNameSet(contactName, contactNames))
    }
  }

  // Explicit contact attribution to a linked customer contact.
  if (contactName && matchesNameSet(contactName, contactNames)) {
    return true
  }

  return false
}

export function extractCustomerQuotes({ deal, brief, currentUserName = null }) {
  const interactions = deal?.interactions ?? []
  const interactionMap = new Map(interactions.map((item) => [item.id, item]))
  const candidates = []

  for (const ref of brief?.references ?? []) {
    if (!ref?.quote) continue
    candidates.push({
      quote: ref.quote,
      interactionId: ref.interactionId,
      contactName: ref.contactName ?? null,
    })
  }
  for (const obj of brief?.unresolvedObjections ?? deal?.objections?.filter((o) => o.status === 'open') ?? []) {
    if (!obj?.quote) continue
    candidates.push({
      quote: obj.quote,
      interactionId: obj.sourceInteractionId ?? obj.sourceInteractionIds?.[0],
      contactName: obj.contactName ?? null,
    })
  }

  const seen = new Set()
  const result = []
  for (const item of candidates) {
    const key = normalizeText(item.quote)
    if (!key || seen.has(key)) continue
    const sourceInteraction = interactionMap.get(item.interactionId) ?? null
    if (
      !isCustomerSpeechQuote({
        quote: item.quote,
        sourceInteraction,
        contactName: item.contactName,
        deal,
        currentUserName,
      })
    ) {
      continue
    }
    seen.add(key)
    result.push({
      quote: item.quote.trim(),
      interactionId: item.interactionId ?? null,
      contactName: item.contactName ?? null,
      type: sourceInteraction?.type ?? null,
      date: sourceInteraction?.date ?? null,
    })
  }
  return result
}

function getOpenObjections(deal, brief) {
  const source = brief?.unresolvedObjections ?? deal?.objections ?? []
  return source.filter((item) => !item.status || item.status === 'open')
}

export function formatBriefExport({
  format = 'whatsapp',
  deal,
  brief,
  dealUrl = '',
  options = DEFAULT_EXPORT_OPTIONS,
  currentUserName = null,
}) {
  const opts = { ...DEFAULT_EXPORT_OPTIONS, ...options }
  const isSlack = format === 'slack'
  const bold = (text) => (isSlack ? `*${text}*` : `*${text}*`)
  const quoteLine = (text) => (isSlack ? `> "${text}"` : `> "${text}"`)

  const lines = []
  lines.push(`${bold(deal?.company ?? 'Deal')} — DealMind Brief`)

  if (opts.includeRiskLevels) {
    const rawRisk = brief?.riskLevel || deal?.riskLevel || ''
    if (rawRisk) {
      const normalized = rawRisk.charAt(0).toUpperCase() + rawRisk.slice(1).toLowerCase()
      lines.push(`Risk level: ${normalized}`)
    }
  }

  const openObjections = getOpenObjections(deal, brief)
  lines.push('')
  lines.push(bold('Open objections (blockers)'))
  if (openObjections.length) {
    for (const obj of openObjections) {
      lines.push(`- ${obj.label}`)
    }
  } else {
    lines.push('- None on record.')
  }

  const customerQuotes = extractCustomerQuotes({ deal, brief, currentUserName })
  if (customerQuotes.length) {
    lines.push('')
    lines.push(bold('Customer quotes'))
    for (const item of customerQuotes) {
      const attribution = item.contactName ? ` — ${item.contactName}` : ''
      lines.push(`${quoteLine(item.quote)}${attribution}`)
    }
  }

  if (opts.includeConcerns) {
    const concerns = (brief?.previousConcerns ?? deal?.concerns ?? []).filter(
      (c) => !c.status || c.status === 'open',
    )
    if (concerns.length) {
      lines.push('')
      lines.push(bold('Concerns'))
      for (const c of concerns) {
        lines.push(`- ${c.label}${c.detail ? `: ${c.detail}` : ''}`)
      }
    }
  }

  if (opts.includeInternalNotes) {
    const summary = String(deal?.summary ?? '').trim()
    const internalNotes = (deal?.interactions ?? []).filter((i) => i.type === 'note')
    if (summary || internalNotes.length) {
      lines.push('')
      lines.push(bold('Internal notes'))
      if (summary) lines.push(`- ${summary}`)
      for (const note of internalNotes) {
        lines.push(`- ${note.title ? `${note.title}: ` : ''}${note.content}`)
      }
    }
  }

  if (opts.includeFullTranscripts) {
    const interactions = deal?.interactions ?? []
    if (interactions.length) {
      lines.push('')
      lines.push(bold('Full transcript'))
      for (const item of interactions) {
        lines.push(`${bold(item.title || item.type || 'Interaction')}`)
        lines.push(item.content)
      }
    }
  }

  if (dealUrl) {
    lines.push('')
    lines.push(isSlack ? `<${dealUrl}|Open deal in DealMind>` : `Deal link: ${dealUrl}`)
  }

  return lines.join('\n')
}
