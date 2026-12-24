import { describe, expect, it } from "vitest";
import { API_PREFIX } from "./client";
import type { DocumentItem, StartRunRequest, StartRunResponse, UploadResponse } from "./client";
import { AGENT_EVENT_TYPES, AGENT_NAMES } from "./events";
import { EDGE_KINDS } from "./graph";
import type { PipelineResult, ResultPipeline, ResultQuestion, RunResults } from "./results";
import schema from "./schema.json";

describe("TS mirror matches the backend schema (make schema)", () => {
  it("uses the backend's API prefix", () => {
    expect(API_PREFIX).toBe(schema.apiPrefix);
  });

  it("lists every event type", () => {
    const backendTypes = Object.keys(schema.AgentEvent.discriminator.mapping);
    expect([...AGENT_EVENT_TYPES].sort()).toEqual(backendTypes.sort());
  });

  it("lists every agent name", () => {
    expect([...AGENT_NAMES].sort()).toEqual([...schema.AgentEvent.$defs.AgentName.enum].sort());
  });

  it("uses the fields of the run and upload endpoints", () => {
    const item: DocumentItem = { id: "", title: "", pages: 1, ready: true, goldenQuestions: 0 };
    const request: StartRunRequest = { documentId: "doc" };
    const started: StartRunResponse = { runId: "run" };
    const uploaded: UploadResponse = { documentId: "doc" };
    expect(Object.keys(item).sort()).toEqual(
      Object.keys(schema.DocumentsResponse.$defs.DocumentItem.properties).sort(),
    );
    expect(Object.keys(request)).toEqual(Object.keys(schema.StartRunRequest.properties));
    expect(Object.keys(started)).toEqual(Object.keys(schema.StartRunResponse.properties));
    expect(Object.keys(uploaded)).toEqual(Object.keys(schema.UploadResponse.properties));
  });

  it("uses the fields of the run results", () => {
    const pipeline: ResultPipeline = {
      id: "",
      parser: "",
      chunker: "",
      embedder: null,
      retriever: "",
    };
    const row: PipelineResult = {
      pipeline,
      score: null,
      values: [],
      tiedWithBest: false,
      error: null,
      indexSeconds: 0,
      queryMs: 0,
    };
    const question: ResultQuestion = { id: "", text: "", type: "" };
    const results: RunResults = {
      documentId: "",
      questionSource: "golden",
      summary: "",
      metric: "",
      metrics: [],
      questionTypes: [],
      questions: [question],
      ranking: [row],
    };
    const { $defs, properties } = schema.RunResults;
    const keys = (value: object) => Object.keys(value).sort();
    expect(keys(pipeline)).toEqual(keys($defs.ResultPipeline.properties));
    expect(keys(row)).toEqual(keys($defs.PipelineResult.properties));
    expect(keys(question)).toEqual(keys($defs.ResultQuestion.properties));
    expect(keys(results)).toEqual(keys(properties));
  });

  it("lists every edge kind", () => {
    expect([...EDGE_KINDS].sort()).toEqual([...schema.RunGraph.$defs.EdgeKind.enum].sort());
  });
});
