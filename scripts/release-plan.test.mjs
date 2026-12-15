// @vitest-environment node
import { expect, it } from "vitest";
import { nextVersion, notes, validate } from "./release-plan.mjs";

it.each([["patch", "0.9.10"], ["minor", "0.10.0"], ["major", "1.0.0"], ["2.0.1", "2.0.1"]])(
  "selects %s", (choice, expected) => expect(nextVersion("0.9.9", choice)).toBe(expected),
);
it.each(["0.9.9", "0.8.99", "1.0", "v1.0.0", "1.0.0-beta", "01.0.0", "9007199254740992.0.0"])(
  "rejects %s", choice => expect(() => nextVersion("0.9.9", choice)).toThrow(),
);
it("binds the expected revision and base", () => {
  const head = "a".repeat(40);
  validate(head, head, "0.1.0", "0.1.0");
  for (const revision of ["short", "b".repeat(40)]) {
    expect(() => validate(head, revision, "0.1.0", "0.1.0")).toThrow();
  }
  expect(() => validate(head, head, "0.1.0", "0.1.1")).toThrow();
});
it("moves notes once and reserves synthetic text for simulation", () => {
  const empty = "## Unreleased\n\n## 0.1.0 — First\n";
  const bump = (text, simulate = false) => notes(text, "0.1.0", "0.1.1", simulate);
  expect(() => bump(empty)).toThrow();
  expect(bump(empty, true)).toContain("Disposable");
  const input = empty.replace("\n\n", "\n\n- Fix\n\n");
  const output = bump(input);
  expect(output).toBe("## Unreleased\n\n## 0.1.1\n\n- Fix\n\n## 0.1.0 — First\n");
  expect(bump(input, true)).toBe(output);
  expect(() => bump(output, true)).toThrow();
  expect(() => bump(input + "## 0.1.1\n")).toThrow();
});
