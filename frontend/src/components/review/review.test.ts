import { expect, it } from "vitest";
import { adviceFor, compareNumbers, whatToCheck } from "./advice";
import { secondsEach, timeFor } from "./pace";

const timed = (...seconds: number[]) =>
  seconds.map((one, index) => ({ id: String(index), seconds: one }));

it("gives no pace before five decisions, and leaves breaks out", () => {
  expect(secondsEach(timed(10, 10, 10, 10))).toBeNull();
  expect(secondsEach(timed(10, 10, 10, 10, 4000))).toBeNull();
  expect(secondsEach(timed(10, 20, 30, 40, 50))).toBe(30);
  expect(secondsEach(timed(10, 20, 30, 40, 50, 60, 4000))).toBe(35);
});

it("says a time in minutes, then in hours", () => {
  expect(timeFor(2, 10)).toBe("less than a minute");
  expect(timeFor(85, 25)).toBe("about 35 min");
  expect(timeFor(172, 25)).toBe("about 1 h 12 min");
});

it("explains each problem the backend finds, and shows the others as they are", () => {
  expect(adviceFor("the passage is not in the text of page 9").title).toContain("page 9");
  expect(adviceFor("the passage is also on page 3, 4").title).toContain("page 3, 4");
  expect(adviceFor("the passage has 6 words: under 15, unrelated chunks can match it").title).toBe(
    "The passage is short: 6 words",
  );
  expect(adviceFor("something new").title).toBe("something new");
});

it("compares the numbers of an answer with those of its passage", () => {
  expect(compareNumbers("$1,200 in 2025, up 7%", "1200 dollars, 7 percent")).toEqual([
    { text: "$", shared: null },
    { text: "1,200", shared: true },
    { text: " in ", shared: null },
    { text: "2025", shared: false },
    { text: ", up ", shared: null },
    { text: "7", shared: true },
    { text: "%", shared: null },
  ]);
});

it("asks for no passage when the document should not answer", () => {
  const rules = whatToCheck({ type: "unanswerable", difficulty: "easy" });
  expect(rules.map(({ title }) => title)).toContain("The document doesn't answer it");
});
