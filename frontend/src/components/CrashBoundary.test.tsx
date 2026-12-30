// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { PageBoundary } from "./CrashBoundary";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Broken(): never {
  throw new Error("boom");
}

it("explains a broken page and lets the person go to another one", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  render(
    <MemoryRouter>
      <Link to="/fine">Elsewhere</Link>
      <Routes>
        <Route element={<PageBoundary />}>
          <Route index element={<Broken />} />
          <Route path="fine" element={<p>All good</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.queryByRole("heading", { name: "Something went wrong" })).not.toBeNull();
  expect(screen.queryByText("boom")).not.toBeNull();
  fireEvent.click(screen.getByText("Elsewhere"));
  expect(await screen.findByText("All good")).not.toBeNull();
});
