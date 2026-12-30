// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReviewDecision, ReviewQuestion } from "../api/reviews";
import { setSitting } from "../components/review/pace";
import { forgetAhead } from "../components/review/queue";
import { getToasts } from "../toasts/store";
import { ReviewListPage } from "./ReviewListPage";
import { ReviewPage } from "./ReviewPage";

const question = (id: string, changes: Partial<ReviewQuestion> = {}): ReviewQuestion => ({
  id,
  decision: "undecided",
  question: `What is ${id}?`,
  answer: `Answer ${id}`,
  type: "factual",
  difficulty: "easy",
  passages: [{ page: 7, text: `Passage of ${id}` }],
  ...changes,
});

const CHECK = { boxes: [[{ x0: 1, y0: 2, x1: 3, y1: 4 }]], problems: [] };

let sent: { url: string; body: ReviewDecision }[] = [];
let refusal: string | null = null;
let check: [number, unknown] = [200, CHECK];

function show(...questions: ReviewQuestion[]) {
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const reply = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));
    if (init.method === "PUT") {
      const body = JSON.parse(init.body as string) as ReviewDecision;
      sent.push({ url, body });
      if (refusal !== null) return reply({ detail: refusal }, 422);
      return reply({ id: url.split("/").at(-1), ...body });
    }
    if (url.endsWith("/check")) return reply(check[1], check[0]);
    if (url === "/api/reviews") {
      const counts = { undecided: 0, accepted: 3, rejected: 1 };
      return reply({
        documents: [
          { id: "ecb", title: "ECB Bulletin", ready: true, ...counts, undecided: 2 },
          { id: "frb", title: "Fed 1920", ready: false, ...counts },
        ],
      });
    }
    return reply({ documentId: "ecb", title: "ECB Bulletin", questions });
  });
  render(
    <MemoryRouter initialEntries={["/review/ecb"]}>
      <Routes>
        <Route path="review" element={<ReviewListPage />} />
        <Route path="review/:documentId" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

beforeEach(() => {
  sent = [];
  refusal = null;
  check = [200, CHECK];
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.scrollTo = () => undefined;
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  localStorage.clear();
  sessionStorage.clear();
  setSitting([]);
  forgetAhead("ecb");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows a question next to its page, then the next one once it is accepted", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  expect(screen.getByRole<HTMLImageElement>("img").src).toContain("/api/documents/ecb/pages/7");

  press("Accept");
  await heading("What is two?");
  expect(sent[0]?.url).toBe("/api/reviews/ecb/questions/one");
  expect(sent[0]?.body).toMatchObject({ decision: "accepted", answer: "Answer one" });
  expect(screen.getByText("1 to review, 1 accepted, 0 rejected")).toBeTruthy();
});

it("undoes the last decision", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  press("Reject");
  await heading("What is two?");
  press("Undo");
  await heading("What is one?");
  expect(sent.map(({ body }) => body.decision)).toEqual(["rejected", "undecided"]);
  expect(screen.getByText("2 to review, 0 accepted, 0 rejected")).toBeTruthy();
});

it("saves an edit without deciding, and keeps it open when it is refused", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  press("Edit");
  fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Better" } });
  fireEvent.change(screen.getByLabelText("Page of the PDF file"), { target: { value: "8" } });

  refusal = "expected passages 1 page: too low";
  press("Save");
  expect((await screen.findByRole("alert")).textContent).toBe(refusal);
  expect(screen.getByLabelText<HTMLTextAreaElement>("Answer").value).toBe("Better");

  refusal = null;
  press("Save");
  await heading("What is one?");
  expect(screen.getByText("Better")).toBeTruthy();
  expect(sent.at(-1)?.body).toMatchObject({
    decision: "undecided",
    passages: [{ page: 8, text: "Passage of one" }],
  });
});

it("ends when every question is decided, and lets the person change their mind", async () => {
  show(question("one"), question("two", { decision: "accepted" }));
  await heading("What is one?");
  press("Accept");
  await heading("All 2 questions are decided");
  press("Question 2, accepted: What is two?");
  await heading("What is two?");
  press("Accept");
  await screen.findByText("1 to review, 1 accepted, 0 rejected");
  expect(sent.at(-1)?.body.decision).toBe("undecided");
});

it("does not accept a question whose PDF is missing", async () => {
  check = [404, { detail: "run `make corpus`" }];
  show(question("one"));
  expect((await screen.findByRole("alert")).textContent).toContain("make corpus");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Accept" }).disabled).toBe(true);
});

it("shows what makes a passage hard to score", async () => {
  check = [200, { ...CHECK, problems: ["the passage has 6 words"] }];
  show(question("one"));
  expect(await screen.findByText("the passage has 6 words")).toBeTruthy();
});

it("lists the documents with what is left to review", async () => {
  show(question("one"));
  await heading("What is one?");
  fireEvent.click(screen.getByRole("link", { name: "All documents" }));
  const [ecb, frb] = await screen.findAllByRole("listitem");
  if (!ecb || !frb) throw new Error("two documents expected");
  expect(within(ecb).getByText("2 to review")).toBeTruthy();
  expect(within(frb).getByText("Done")).toBeTruthy();
  expect(within(frb).getByText(/run make corpus/)).toBeTruthy();
});

const key = (name: string, changes: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key: name, ...changes });

it("decides, moves and undoes from the keyboard", async () => {
  show(question("one"), question("two"), question("three"));
  await heading("What is one?");
  await screen.findByRole("button", { name: "Accept" });
  key("a");
  await heading("What is two?");
  key("r");
  await heading("What is three?");
  key("u");
  await heading("What is two?");
  key("s");
  await heading("What is three?");
  key("ArrowLeft");
  await heading("What is two?");
  await vi.waitFor(() => {
    expect(sent.map(({ body }) => body.decision)).toEqual(["accepted", "rejected", "undecided"]);
  });
  key("?");
  expect(await screen.findByRole("dialog", { name: "Review faster" })).toBeTruthy();
  key("a");
  expect(screen.getByText("2 to review, 1 accepted, 0 rejected")).toBeTruthy();
});

it("takes no shortcut from typing, from modifiers or from a key held down", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  key("a", { ctrlKey: true });
  key("r", { metaKey: true });
  key("a", { repeat: true });
  key("e");
  const answer = await screen.findByLabelText("Answer");
  key("r", {}, answer);
  expect(sent).toEqual([]);
  expect(screen.getByLabelText("Answer")).toBe(answer);
});

it("takes back a decision that isn't saved, and sends it again", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  refusal = "the disk is full";
  press("Accept");
  await heading("What is two?");
  expect((await screen.findByRole("alert")).textContent).toContain("The disk is full.");
  expect(screen.getByText("2 to review, 0 accepted, 0 rejected")).toBeTruthy();
  expect(getToasts()[0]?.title).toBe("A decision wasn't saved");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Undo" }).disabled).toBe(true);

  refusal = null;
  press("Send again");
  await screen.findByText("1 to review, 1 accepted, 0 rejected");
  await vi.waitFor(() => {
    expect(sent).toHaveLength(2);
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(getToasts()).toHaveLength(0);
});

it("keeps unsaved changes when the person goes to another question", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  press("Edit");
  fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Half written" } });
  press("Question 2, undecided: What is two?");
  await heading("What is two?");
  press("Question 1, undecided: What is one?");
  await heading("What is one?");
  press("Go on editing");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Answer").value).toBe("Half written");

  press("Cancel");
  expect(screen.getByRole("alert").textContent).toBe("Discard your changes?");
  press("Discard");
  await heading("What is one?");
  expect(screen.queryByText("Go on editing")).toBeNull();
  expect(sent).toEqual([]);
});

it("says what is wrong next to the field, before sending anything", async () => {
  show(question("one"));
  await heading("What is one?");
  press("Edit");
  fireEvent.change(screen.getByLabelText("Answer"), { target: { value: " " } });
  press("Save");
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Write the answer the passage gives.",
  );
  expect(document.activeElement).toBe(screen.getByLabelText("Answer"));
  expect(sent).toEqual([]);
});

it("accepts a question together with its edit", async () => {
  show(question("one"), question("two"));
  await heading("What is one?");
  press("Edit");
  fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Better" } });
  press("Save and accept");
  await heading("What is two?");
  expect(sent.map(({ body }) => [body.decision, body.answer])).toEqual([["accepted", "Better"]]);
});

it("says what to do once a document is finished", async () => {
  show(question("one"));
  await heading("What is one?");
  press("Accept");
  await heading("The only question is decided");
  expect(screen.getByText(/git add data\/golden/)).toBeTruthy();
  press("Undo");
  await heading("What is one?");
});
