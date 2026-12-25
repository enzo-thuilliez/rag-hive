# Draft questions

172 questions written by an AI from the text of the PDFs. **No person has reviewed them yet.** They
are kept out of `data/golden/` so that the dashboard and `make bench` never use them as if they were.

| Document | Questions |
| --- | --- |
| `ecb-economic-bulletin-2026-06` | 85 |
| `frb-annual-report-1920` | 34 |
| `arxiv-ff-multifactor-instability` | 33 |
| `nvidia-q3-fy2026-presentation` | 20 |

A script copied every passage from the PDF. What it cannot check, and a person must:

- the question can be understood alone and has a single answer
- the answer is right, and the passage is enough to give it
- the type and the difficulty fit
- an `unanswerable` question really has no answer in the document

## Review a file

1. Open the PDF next to the file, then fix or delete each question that is not good enough.
2. Optional, with Ollama running: `GOLDEN_DIR=../data/golden/drafts make review DOC=<document_id>`
   gives a second opinion from the local LLM.
3. Once every question of the file has been read, delete its first line (`# DRAFT`) and move it to
   `data/golden/<document_id>.yaml`.

To try a draft before that: `GOLDEN_DIR=../data/golden/drafts make bench DOC=<document_id>`. Its
scores are provisional.
