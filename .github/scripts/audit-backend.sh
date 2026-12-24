#!/usr/bin/env bash
# Known vulnerabilities in the backend dependencies. Run by CI and by `make audit`.
#
# To accept an advisory: add its id below, with a comment and an issue link.
set -euo pipefail

cd "$(dirname "$0")/../.."
requirements="$(mktemp)"
trap 'rm -f "$requirements"' EXIT
uv export --quiet --project backend --frozen --format requirements-txt --no-emit-project \
  > "$requirements"

# orjson 4403-4406: no fixed release. Only LangSmith tracing (off) and LangGraph's remote client
# (unused) call it. Pillow CVE: needs ImageMath, which we never import.
# Tracked in issue #99; remove each id once a fixed release exists.
uvx pip-audit -r "$requirements" --disable-pip --progress-spinner off \
  --ignore-vuln PYSEC-2026-4403 \
  --ignore-vuln PYSEC-2026-4404 \
  --ignore-vuln PYSEC-2026-4405 \
  --ignore-vuln PYSEC-2026-4406 \
  --ignore-vuln CVE-2026-137940
