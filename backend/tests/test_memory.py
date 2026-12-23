from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

from pydantic import SecretStr

from app.schemas.ai import Answer
from app.schemas.interaction import Interaction
from app.services import memory_service
from app.services.memory_service import original_history
from conftest import add_workspace, post_deal, post_note, workspace_client


class FakeHindsight:
    def __init__(self, **_settings):
        self.retained = []
        self.recalls = []
        self.recalled_ids = []
        self.fail = False

    async def aretain(self, **request):
        self.retained.append(request)
        if self.fail:
            raise TimeoutError
        return SimpleNamespace(success=True)

    async def arecall(self, **request):
        self.recalls.append(request)
        if self.fail:
            raise TimeoutError
        return SimpleNamespace(
            results=[SimpleNamespace(document_id=document_id) for document_id in self.recalled_ids]
        )

    async def aclose(self):
        pass


def test_hindsight_recall_prioritizes_original_evidence_for_only_one_deal(monkeypatch, settings):
    monkeypatch.setattr(memory_service, "Hindsight", FakeHindsight)
    configured = settings.model_copy(update={"hindsight_api_key": SecretStr("test-hindsight-key")})
    other_workspace = uuid4()
    add_workspace(settings, other_workspace)
    with workspace_client(configured, other_workspace) as other:
        other_deal_id = post_deal(other, company_name="Another workspace")["id"]
        foreign = post_note(other, other_deal_id, "Private information from another workspace.")
        foreign_bank = other.app.state.memory.client.retained[0]["bank_id"]

    with workspace_client(configured) as client:
        fake = client.app.state.memory.client
        deal_id = post_deal(client)["id"]
        oldest = post_note(client, deal_id, "The buyer postponed purchase for a security review.")
        for number in range(20):
            post_note(client, deal_id, f"Follow-up interaction {number}.")
        first, *rest = fake.retained
        assert first["bank_id"] != foreign_bank
        assert all(request["bank_id"] == first["bank_id"] for request in rest)
        assert oldest["memory_sync_status"] == "synced"
        assert oldest["memory_status"] == "synced"
        assert first["document_id"] == f"interaction-{oldest['id']}"
        fake.recalled_ids = [first["document_id"], f"interaction-{foreign['id']}"]

        def answer(deal, history, _question):
            records = {str(item.id): item for item in history}
            assert len(records) <= 20
            assert records[oldest["id"]].content == oldest["content"]
            assert foreign["id"] not in records
            return Answer(deal_id=deal.id, supporting_interaction_ids=[oldest["id"]])

        monkeypatch.setattr(client.app.state.llm, "answer", answer)
        response = client.post(
            f"/api/deals/{deal_id}/ask", json={"question": "Why was purchase postponed?"}
        )
        assert response.status_code == 200
        assert response.json()["supporting_interaction_ids"] == [oldest["id"]]
        assert fake.recalls[0]["bank_id"] == first["bank_id"]
        assert fake.recalls[0]["query"] == "Why was purchase postponed?"
        foreign_reply = client.post(
            f"/api/deals/{other_deal_id}/ask", json={"question": "What did they ask?"}
        )
        assert foreign_reply.status_code == 404
        assert len(fake.recalls) == 1


def test_hindsight_timeout_keeps_the_original_and_falls_back(monkeypatch, settings):
    monkeypatch.setattr(memory_service, "Hindsight", FakeHindsight)
    configured = settings.model_copy(update={"hindsight_api_key": SecretStr("test-hindsight-key")})
    with workspace_client(configured) as client:
        client.app.state.memory.client.fail = True
        deal_id = post_deal(client)["id"]
        record = post_note(client, deal_id, "The buyer asked for the security documentation.")
        assert record["memory_status"] == "failed"
        assert record["memory_sync_status"] == "failed"
        assert client.get(f"/api/deals/{deal_id}/notes").json() == [record]

        def answer(deal, history, _question):
            assert [str(item.id) for item in history] == [record["id"]]
            return Answer(deal_id=deal.id)

        monkeypatch.setattr(client.app.state.llm, "answer", answer)
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they ask?"})
        assert response.status_code == 200


def _make_interaction(content: str, *, deal_id=None, ts=None, construct: bool = False) -> Interaction:
    timestamp = ts or datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    kwargs = dict(
        id=uuid4(),
        deal_id=deal_id or uuid4(),
        interaction_type="call",
        title="Long transcript",
        content=content,
        timestamp=timestamp,
        memory_sync_status="not_configured",
    )
    return Interaction.model_construct(**kwargs) if construct else Interaction(**kwargs)


def test_original_history_excerpts_note_exceeding_remaining_budget_verbatim():
    deal_id = uuid4()
    base = datetime(2026, 5, 1, 10, 0, tzinfo=UTC)
    filler_line = "Small talk about weather, coffee, and calendar scheduling for Q3."
    # 6 recent notes of ~9,500 bytes each leave ~3,000 bytes remaining in the 60,000-byte budget
    recent = [
        _make_interaction(
            "\n".join([f"Recent note {i}."] + [filler_line] * 140),
            deal_id=deal_id,
            ts=base + timedelta(days=i + 1),
        )
        for i in range(6)
    ]
    relevant_quote = "Priya Sharma: Our security team blocked rollout pending SOC 2 Type II report."
    older_note = _make_interaction(
        "\n".join([filler_line] * 70 + [relevant_quote] + [filler_line] * 70),
        deal_id=deal_id,
        ts=base,
    )
    total_bytes = sum(len(r.content.encode("utf-8")) for r in [*recent, older_note])
    assert total_bytes > 60_000

    selected = original_history(
        [*recent, older_note],
        query="Why did security block rollout?",
    )
    by_id = {r.id: r for r in selected}
    assert sum(len(r.content.encode("utf-8")) for r in selected) <= 60_000
    assert older_note.id in by_id
    assert relevant_quote in by_id[older_note.id].content
    assert relevant_quote in older_note.content


def test_original_history_excerpts_single_oversized_note_and_multibyte_safe():
    filler = "Routine status update — café résumé naïve — nothing escalated.\n"
    commitment_quote = "Customer will share signed MSA by 2026-05-20."
    objection_quote = "Legal review is blocked by data residency requirements."
    content = (filler * 600) + commitment_quote + "\n" + (filler * 300) + objection_quote + "\n" + (filler * 600)
    assert len(content.encode("utf-8")) > 60_000

    record = _make_interaction(content, construct=True)
    selected = original_history([record])

    assert len(selected) == 1
    excerpt = selected[0].content
    assert len(excerpt.encode("utf-8")) <= 60_000
    assert commitment_quote in excerpt
    assert objection_quote in excerpt
    assert len(record.content.encode("utf-8")) > 60_000


def test_memory_context_passes_query_when_excerpting_over_budget_note(monkeypatch, settings):
    monkeypatch.setattr(memory_service, "Hindsight", FakeHindsight)
    configured = settings.model_copy(update={"hindsight_api_key": SecretStr("test-hindsight-key")})
    with workspace_client(configured) as client:
        deal_id = post_deal(client)["id"]
        filler_line = "General discussion about dashboard colors and onboarding slides."
        target_quote = "CFO: We need a 15% multi-year discount before signing the order form."
        old_content = "\n".join([filler_line] * 70 + [target_quote] + [filler_line] * 70)
        old_note = post_note(client, deal_id, old_content, date="2026-05-01T10:00:00Z")
        for i in range(6):
            post_note(
                client,
                deal_id,
                "\n".join([f"Recent note {i}."] + [filler_line] * 140),
                date=f"2026-05-0{i + 2}T10:00:00Z",
            )
        client.app.state.memory.client.recalled_ids = [f"interaction-{old_note['id']}"]

        def answer(deal, history, _question):
            total = sum(len(r.content.encode("utf-8")) for r in history)
            assert total <= 60_000
            by_id = {str(r.id): r for r in history}
            assert old_note["id"] in by_id
            assert target_quote in by_id[old_note["id"]].content
            return Answer(deal_id=deal.id)

        monkeypatch.setattr(client.app.state.llm, "answer", answer)
        response = client.post(
            f"/api/deals/{deal_id}/ask",
            json={"question": "What discount did the CFO ask for?"},
        )
        assert response.status_code == 200
