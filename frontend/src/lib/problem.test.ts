import { expect, it } from "vitest";
import { ApiError } from "../api/client";
import { explain } from "./problem";

it.each([null, 502, 503, 504])("says how to start a backend that gives %s", (status) => {
  const problem = explain(new ApiError("GET /api/runs returned 502", status));
  expect(problem.title).toBe("The backend isn't answering");
  expect(problem.command).toBe("make dev");
  expect(problem.retry).toBe(true);
});

it("tells a body it doesn't know from an unreachable backend", () => {
  expect(explain(new ApiError("GET /api/health returned an unexpected body")).title).toBe(
    "The backend and this page don't match",
  );
});

it("keeps the backend's reason and offers the command it names", () => {
  const problem = explain(new ApiError("the PDF is not here, run `make corpus`", 409));
  expect(problem.cause).toBe("The PDF is not here, run make corpus.");
  expect(problem.command).toBe("make corpus");
});

it("doesn't take any quoted word for a command", () => {
  expect(explain(new ApiError("unknown document `ecb`", 404)).command).toBeNull();
});

it("says so when it doesn't know the failure", () => {
  const problem = explain(new Error("boom"));
  expect(problem.cause).toContain("isn't one the page knows");
  expect(problem.detail).toBe("boom");
});
