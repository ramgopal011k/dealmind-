import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import DealDetail from './DealDetail'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const BASE_DEAL = {
  id: 'deal-1',
  company: 'Acme Technologies',
  value: 1500000,
  currency: 'INR',
  stage: 'Proposal',
  status: 'At Risk',
  recordedStatus: 'At Risk',
  owner: 'Rhea Kapoor',
  industry: 'Enterprise SaaS',
  location: 'Bengaluru, IN',
  employees: '480 employees',
  website: 'acmetech.in',
  summary: 'Security review pending.',
  healthScore: 42,
  createdAt: '2026-11-01T10:00:00Z',
  lastInteractionAt: '2026-12-10T10:00:00Z',
  interactions: [
    {
      id: 'int-1',
      dealId: 'deal-1',
      type: 'call',
      date: '2026-12-10T10:00:00Z',
      title: 'Security review call',
      content:
        'Priya Sharma: Security review is blocked until SOC 2 arrives.\nRohan Kulkarni: Need pricing options.',
      memoryStatus: 'synced',
    },
  ],
  concerns: [],
  objections: [
    {
      id: 'obj-1',
      label: 'Security review blocked',
      detail: 'Waiting on SOC 2 summary.',
      quote: 'Security review is blocked until SOC 2 arrives.',
      severity: 'high',
      status: 'open',
      contactId: 'c-1',
      contactName: 'Priya Sharma',
      raisedAt: '2026-12-10T10:00:00Z',
      owner: 'Rhea Kapoor',
      sourceInteractionIds: ['int-1'],
    },
  ],
  contacts: [
    {
      id: 'c-1',
      name: 'Priya Sharma',
      email: 'priya@acme.example',
      companyName: 'Acme Technologies',
      title: 'VP Security',
      role: 'Security Lead',
    },
  ],
  unrecognizedSpeakers: ['Rohan Kulkarni'],
}

describe('DealDetail contacts and speaker attribution', () => {
  it('renders linked contacts, attributed quote speaker, and unrecognized speaker chip', async () => {
    const user = userEvent.setup()
    const linkDealContact = vi.fn(async (_dealId, payload) => ({
      id: 'c-2',
      name: payload.name,
      email: payload.email ?? null,
      companyName: 'Acme Technologies',
      role: payload.role ?? null,
    }))
    const unlinkDealContact = vi.fn(async () => {})
    const getDeal = vi.fn(async () => BASE_DEAL)

    const workspace = createTestWorkspace({
      api: {
        getDeal,
        getContacts: async () => BASE_DEAL.contacts,
        linkDealContact,
        unlinkDealContact,
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-1',
      workspace,
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
    })

    const contactsSection = await screen.findByRole('region', { name: 'Contacts' })
    expect(within(contactsSection).getByText('Priya Sharma')).toBeInTheDocument()
    expect(within(contactsSection).getByText('Security Lead')).toBeInTheDocument()

    // Objection quote displays attributed speaker name
    const objItem = screen.getByText('Security review blocked').closest('li')
    expect(within(objItem).getByText(/Priya Sharma · Call/)).toBeInTheDocument()

    // One-tap chip saves unrecognized speaker name
    const chip = within(contactsSection).getByRole('button', { name: /add rohan kulkarni/i })
    await user.click(chip)
    await waitFor(() => {
      expect(linkDealContact).toHaveBeenCalledWith('deal-1', { name: 'Rohan Kulkarni' })
    })

    // Unlink button calls unlinkDealContact
    await user.click(within(contactsSection).getByRole('button', { name: /unlink priya sharma/i }))
    await waitFor(() => {
      expect(unlinkDealContact).toHaveBeenCalledWith('deal-1', 'c-1')
    })
  })

  it('supports adding a contact inline', async () => {
    const user = userEvent.setup()
    const linkDealContact = vi.fn(async (_dealId, payload) => ({
      id: 'c-3',
      name: payload.name,
      email: payload.email ?? null,
      title: payload.title ?? null,
      role: payload.role ?? null,
      companyName: 'Acme Technologies',
    }))

    const workspace = createTestWorkspace({
      api: {
        getDeal: async () => ({ ...BASE_DEAL, contacts: [], unrecognizedSpeakers: [] }),
        getContacts: async () => [],
        linkDealContact,
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-1',
      workspace,
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
    })

    const contactsSection = await screen.findByRole('region', { name: 'Contacts' })
    await user.click(within(contactsSection).getByRole('button', { name: /add contact/i }))
    await user.type(within(contactsSection).getByLabelText(/contact name/i), 'Meera Iyer')
    await user.type(within(contactsSection).getByLabelText(/email/i), 'meera@acme.example')
    await user.type(within(contactsSection).getByLabelText(/role on deal/i), 'Champion')
    await user.click(within(contactsSection).getByRole('button', { name: /save contact/i }))

    await waitFor(() => {
      expect(linkDealContact).toHaveBeenCalledWith('deal-1', {
        name: 'Meera Iyer',
        email: 'meera@acme.example',
        role: 'Champion',
      })
    })
  })
})
