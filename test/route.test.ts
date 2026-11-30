import { describe, expect, it } from "vitest";
import { FEEDBACK_URL, feedbackRedirect } from "../src/client/route";

describe("feedbackRedirect", () => {
  it("sends the feedback hash to the feedback page", () => {
    expect(feedbackRedirect("#feedback")).toBe(FEEDBACK_URL);
    expect(FEEDBACK_URL).toBe("/feedback");
  });

  it.each(["", "#top", "#match-abc", "#feedbackx"])("ignores %j", (hash) => {
    expect(feedbackRedirect(hash)).toBeUndefined();
  });
});
