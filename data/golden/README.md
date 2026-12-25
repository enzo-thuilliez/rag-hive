# Golden sets

One file per corpus document, named `<document_id>.yaml` after its id in
[`data/corpus/manifest.yaml`](../corpus/manifest.yaml). Each holds a list of questions with the
passages that answer them, copied verbatim from the PDF. The PDF itself is never committed.

```yaml
# yaml-language-server: $schema=../../docs/schemas/golden-set.schema.json
- id: example-question
  document_id: msci-gimi-methodology
  question: What does the document say about X?
  answer: The reference answer.
  type: factual # factual, table, definition, multi_hop, procedural, unanswerable
  difficulty: easy # easy, medium, hard
  expected_passages:
    - page: 12 # 1-based page of the PDF file, not the number printed on it
      text: The exact words from the PDF.
```

An `unanswerable` question has no passage and its `answer` says why. A `multi_hop` question has at
least two. `load_golden_set` (`backend/src/rag_hive/evaluation/golden.py`) checks all of this.

## Review draft questions

Draft questions wait in `drafts/<document_id>.yaml`: no run or benchmark reads them. The dashboard's
**Review** page (`make dev`, then <http://localhost:5173/review>) shows each one next to its PDF page,
which needs the PDF (`make corpus`). The file a question is in says what was decided:

| Decision | File |
| --- | --- |
| To review | `drafts/<document_id>.yaml` |
| Accepted, used by runs and benchmarks | `<document_id>.yaml` |
| Rejected, kept so that it can be undone | `rejected/<document_id>.yaml` |

As soon as one question of a document is accepted, its runs use the accepted questions only, however
few they are. The page rewrites these files and keeps only the comments at the top. Commit them
once you are done.

`make review DOC=<document_id>` checks each passage against the PDF and asks the local LLM whether it
supports the answer. The report goes to `data/reviews/` (not committed). It never edits this folder:
what to change is your decision.

`make overlap` shows, for each golden set, the share of the questions' words that are also in their
passages. A question that copies its passage favours BM25, which only compares words. Names, dates and
technical terms are hard to avoid, so there is no target to reach, but `make overlap ARGS="--list 0.6"`
lists the questions worth rephrasing.

[`drafts/`](drafts/README.md) holds questions that no person has reviewed yet. Nothing reads that folder
unless `GOLDEN_DIR` points to it.
