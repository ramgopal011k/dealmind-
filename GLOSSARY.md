# DealMind

DealMind is a sales intelligence workspace that turns recorded customer conversations into grounded risk tracking, meeting preparation, and evidence-backed answers for B2B revenue teams.

## Language

**Workspace**:
An isolated tenant boundary that owns a team's **Deals**, **Interactions**, and **User Profiles**, with a timezone used to evaluate overdue **Commitments**.
_Avoid_: Org, tenant, sandbox (for private live workspaces), account

**User Profile**:
A signed-in person's identity within a **Workspace**, including their display name, email, and role (`owner`, `manager`, or `rep`).
_Avoid_: Account, member card, login

**Customer Company**:
The external business organization a **Deal** is being pursued with.
_Avoid_: Account, client, prospect org

**Deal**:
A tracked commercial opportunity with a **Customer Company**, value, stage, health score, and status.
_Avoid_: Lead, account, opportunity card

**Interaction**:
An immutable recorded customer touchpoint—call, email, meeting, or note—attached to a **Deal**.
_Avoid_: Log, activity item, conversation snippet, message

**Citation**:
A verifiable link from an AI statement back to the exact **Interaction** ID and quote that supports it.
_Avoid_: Reference tag, source note, footnote

**Concern**:
A persisted risk, requirement, or theme linked to a verbatim quote in a source **Interaction** (for example security, compliance, or budget timing), with status, optional owner, and due date.
_Avoid_: Issue, warning, signal, alert

**Objection**:
A persisted blocker or explicit resistance raised by the customer, linked to a verbatim quote in a source **Interaction**, that remains open until marked resolved.
_Avoid_: Complaint, pushback, risk flag

**Commitment**:
A persisted promise or agreed follow-up extracted from an **Interaction** (marked `ours` or `theirs`), linked to its verbatim **Customer Quote**, optional owner or **Contact**, due date (only when unambiguous), and status (`open`, `done`, or `dismissed`).
_Avoid_: Task, todo, reminder, action item

**Contact**:
A person at a **Customer Company** linked to one or more **Deals** in a **Workspace**, used to attribute **Customer Quotes** and **Commitments** to who said what.
_Avoid_: Stakeholder card, attendee, lead, prospect

**Nudge**:
An actionable in-app alert derived from a stale **Deal**, overdue **Commitment**, or high-risk **Objection**.
_Avoid_: Notification, ping, toast, reminder

**Brief**:
A persisted, one-minute preparation document for a **Deal** summarizing customer context, **Concerns**, **Objections**, **Commitments**, recent developments, and recommended next steps with **Customer Quotes**.
_Avoid_: Meeting briefing, summary, recap, AI digest

**Customer Quote**:
A verbatim passage attributed to an **Interaction** (with its date and source type) that links directly to the exact highlighted text inside the original **Interaction**.
_Avoid_: Snippet, excerpt, pull-quote, testimonial

**Ask DealMind**:
The deal-scoped conversational Q&A experience that answers questions about a **Deal** using **Customer Quotes** and **Citations** back to recorded **Interactions**.
_Avoid_: Agent bar, chatbot, copilot

**Memory Sync**:
The indexing state (`synced`, `pending`, `failed`, or `not configured`) reflecting whether an **Interaction** has been mirrored into external long-term memory.
_Avoid_: Upload status, backup state, vector status
