"""Scores what a pipeline retrieved, or what a parser extracted, against golden questions."""

from collections import defaultdict
from collections.abc import Mapping, Sequence

from rag_hive.core.models import Chunk, ParsedDocument
from rag_hive.evaluation.golden import GoldenQuestion
from rag_hive.evaluation.metrics.retrieval import RetrievalScores, score_retrieval
from rag_hive.evaluation.span_matching import match_spans


def score_questions(
    questions: Sequence[GoldenQuestion],
    retrieved: Mapping[str, Sequence[Chunk]],
    ks: Sequence[int],
    token_budgets: Sequence[int],
) -> RetrievalScores | None:
    """Score the chunks retrieved for each question.

    Args:
        questions: The questions asked. Unanswerable ones have no passage to find and are left
            out.
        retrieved: Chunks by question id, best first. A missing question found nothing.
        ks: Cut-offs of the @k metrics.
        token_budgets: Budgets of `recall_at_tokens`.

    Returns:
        The scores, or None if no question is answerable.
    """
    matches = {
        question.id: match_spans(retrieved.get(question.id, []), question.expected_passages)
        for question in questions
        if question.expected_passages
    }
    return score_retrieval(matches, ks, token_budgets) if matches else None


def extracted_share(document: ParsedDocument, questions: Sequence[GoldenQuestion]) -> float | None:
    """Return the share of expected passages present in a parser's text.

    No chunker or retriever can find a passage the parser lost, so this is close to the best
    recall a pipeline using it can reach.

    Returns:
        A share between 0 and 1, or None if no question has an expected passage.
    """
    texts: defaultdict[int, list[str]] = defaultdict(list)
    for element in document.elements:
        texts[element.page].append(element.text)
    pages = [
        Chunk(
            id=f"page-{page}",
            text="\n".join(parts),
            page=page,
            element_type="text",
            parser=document.parser,
        )
        for page, parts in texts.items()
    ]
    passages = [passage for question in questions for passage in question.expected_passages]
    if not passages:
        return None
    found = frozenset[int]().union(*match_spans(pages, passages).covered)
    return len(found) / len(passages)
