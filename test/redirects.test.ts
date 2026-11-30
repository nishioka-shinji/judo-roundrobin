import { describe, expect, it } from "vitest";
import redirects from "../public/_redirects?raw";

const rules = redirects
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l !== "")
  .map((l) => l.split(/\s+/));

describe("public/_redirects", () => {
  it("moves / to /league with a 302 and no fragment so the browser keeps the old hash", () => {
    expect(rules).toContainEqual(["/", "/league", "302"]);
  });

  it("never puts a fragment in a target", () => {
    for (const [, to] of rules) expect(to).not.toContain("#");
  });
});
