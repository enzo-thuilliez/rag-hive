// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dismiss, getToasts, toast } from "./store";
import { Toaster } from "./Toaster";

beforeEach(() => {
  vi.useFakeTimers();
  render(
    <MemoryRouter>
      <Toaster />
    </MemoryRouter>,
  );
});
afterEach(() => {
  act(() => {
    for (const { id } of getToasts()) dismiss(id);
  });
  cleanup();
  vi.useRealTimers();
});

const later = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

it("leaves by itself, but not while pointed at", () => {
  act(() => void toast({ kind: "done", title: "Saved" }));
  const plate = screen.getByText("Saved").closest("li");
  if (!plate) throw new Error("no toast");
  fireEvent.pointerEnter(plate);
  later(60_000);
  expect(screen.queryByText("Saved")).not.toBeNull();
  fireEvent.pointerLeave(plate);
  later(5000);
  expect(screen.queryByText("Saved")).toBeNull();
});

it("keeps a failure until it is dismissed", () => {
  act(() => void toast({ kind: "failed", title: "Not saved" }));
  later(600_000);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss: Not saved" }));
  expect(screen.queryByText("Not saved")).toBeNull();
});

it("updates a toast in place", () => {
  act(() => void toast({ kind: "busy", title: "Uploading" }, "upload"));
  act(() => void toast({ kind: "done", title: "Uploaded" }, "upload"));
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.queryByText("Uploaded")).not.toBeNull();
});

it("shows three at most and drops a failure last", () => {
  act(() => {
    toast({ kind: "failed", title: "Failure" });
    for (const title of ["One", "Two", "Three"]) toast({ kind: "info", title });
  });
  expect(getToasts().map(({ title }) => title)).toEqual(["Failure", "Two", "Three"]);
});
