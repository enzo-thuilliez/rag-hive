"""Benchmark: runs pipeline configs on a document and scores them. No LLM, no agents.

`grid.py` builds the configs from the registries, `pipeline.py` runs them, `runner.py` scores
them and writes the results. The Worker and Judge agents use the same code.
"""
