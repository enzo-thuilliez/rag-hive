import { describe, expect, it } from "vitest";
import { API_PREFIX } from "./client";
import type {
  ChosenComponents,
  DocumentItem,
  StartRunRequest,
  StartRunResponse,
  UploadResponse,
} from "./client";
import type { ComponentsResponse, RetrieverItem } from "./components";
import { AGENT_EVENT_TYPES, AGENT_NAMES } from "./events";
import { EDGE_KINDS } from "./graph";
import {
  PAGE_IMAGE_SCALE,
  type BoundingBox,
  type PipelineHits,
  type QuestionDetail,
  type QuestionHit,
  type QuestionPassage,
} from "./questions";
import type { PipelineResult, ResultPipeline, ResultQuestion, RunResults } from "./results";
import {
  DECISIONS,
  DIFFICULTIES,
  QUESTION_TYPES,
  type ReviewCheck,
  type ReviewDocument,
  type ReviewPassage,
  type ReviewQuestion,
  type ReviewQuestions,
} from "./reviews";
import { RUN_STATUSES, type RunItem } from "./runs";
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
    const components: ChosenComponents = {
      parsers: [],
      chunkers: [],
      retrievers: [],
      rerankers: [],
    };
    const request: StartRunRequest = { documentId: "doc", components };
    const started: StartRunResponse = { runId: "run" };
    const uploaded: UploadResponse = { documentId: "doc" };
    expect(Object.keys(item).sort()).toEqual(
      Object.keys(schema.DocumentsResponse.$defs.DocumentItem.properties).sort(),
    );
    expect(Object.keys(request).sort()).toEqual(
      Object.keys(schema.StartRunRequest.properties).sort(),
    );
    expect(Object.keys(components).sort()).toEqual(
      Object.keys(schema.StartRunRequest.$defs.ChosenComponents.properties).sort(),
    );
    expect(Object.keys(started)).toEqual(Object.keys(schema.StartRunResponse.properties));
    expect(Object.keys(uploaded)).toEqual(Object.keys(schema.UploadResponse.properties));
  });

  it("uses the fields of the components", () => {
    const item: RetrieverItem = {
      name: "",
      summary: "",
      missing: null,
      usesEmbeddings: false,
      onlyWith: null,
    };
    const body: ComponentsResponse = {
      parsers: [],
      chunkers: [],
      embedders: [],
      retrievers: [item],
      rerankers: [],
    };
    const { $defs, properties } = schema.ComponentsResponse;
    expect(Object.keys(item).sort()).toEqual(Object.keys($defs.RetrieverItem.properties).sort());
    expect(Object.keys(body).sort()).toEqual(Object.keys(properties).sort());
  });

  it("uses the fields and states of the list of runs", () => {
    const item: RunItem = { runId: "", documentId: "", startedAt: "", status: "running" };
    const { RunItem: backendItem, RunStatus } = schema.RunsResponse.$defs;
    expect(Object.keys(item).sort()).toEqual(Object.keys(backendItem.properties).sort());
    expect([...RUN_STATUSES].sort()).toEqual([...RunStatus.enum].sort());
  });

  it("uses the fields of the run results", () => {
    const pipeline: ResultPipeline = {
      id: "",
      parser: "",
      chunker: "",
      embedder: null,
      retriever: "",
      reranker: null,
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

  it("uses the fields of a question, and the scale of page images", () => {
    const box: BoundingBox = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const passage: QuestionPassage = { page: 1, text: "", boxes: [box] };
    const hit: QuestionHit = {
      text: "",
      page: 1,
      pageEnd: 1,
      elementType: "text",
      bbox: null,
      passages: [],
    };
    const pipeline: PipelineHits = { pipelineId: "", error: null, hits: [hit] };
    const detail: QuestionDetail = {
      id: "",
      documentId: "",
      text: "",
      answer: "",
      type: "",
      passages: [passage],
      pipelines: [pipeline],
    };
    const { $defs, properties } = schema.QuestionDetail;
    const keys = (value: object) => Object.keys(value).sort();
    expect(keys(box)).toEqual(keys($defs.BoundingBox.properties));
    expect(keys(passage)).toEqual(keys($defs.QuestionPassage.properties));
    expect(keys(hit)).toEqual(keys($defs.QuestionHit.properties));
    expect(keys(pipeline)).toEqual(keys($defs.PipelineHits.properties));
    expect(keys(detail)).toEqual(keys(properties));
    expect(PAGE_IMAGE_SCALE).toBe(schema.pageImageScale);
  });

  it("uses the fields and choices of the review", () => {
    const passage: ReviewPassage = { page: 1, text: "" };
    const { id, ...decision }: ReviewQuestion = {
      id: "",
      decision: "undecided",
      question: "",
      answer: "",
      type: "factual",
      difficulty: "easy",
      passages: [passage],
    };
    const body: ReviewQuestions = { documentId: "", title: "", questions: [] };
    const check: ReviewCheck = { boxes: [], problems: [] };
    const document: ReviewDocument = {
      id: "",
      title: "",
      ready: true,
      undecided: 0,
      accepted: 0,
      rejected: 0,
    };
    const { $defs, properties } = schema.ReviewDecision;
    const keys = (value: object) => Object.keys(value).sort();
    expect(keys(passage)).toEqual(keys($defs.ReviewPassage.properties));
    expect(keys(decision)).toEqual(keys(properties));
    expect(keys({ id, ...decision })).toEqual(
      keys(schema.ReviewQuestionsResponse.$defs.ReviewQuestion.properties),
    );
    expect(keys(body)).toEqual(keys(schema.ReviewQuestionsResponse.properties));
    expect(keys(check)).toEqual(keys(schema.ReviewCheck.properties));
    expect(keys(document)).toEqual(keys(schema.ReviewsResponse.$defs.ReviewDocument.properties));
    expect([...DECISIONS].sort()).toEqual([...$defs.Decision.enum].sort());
    expect([...QUESTION_TYPES].sort()).toEqual([...$defs.QuestionType.enum].sort());
    expect([...DIFFICULTIES].sort()).toEqual([...$defs.Difficulty.enum].sort());
  });

  it("lists every edge kind", () => {
    expect([...EDGE_KINDS].sort()).toEqual([...schema.RunGraph.$defs.EdgeKind.enum].sort());
  });
});
