import { describe, expect, it } from "vitest";
import { FEEDBACK_URL, feedbackRedirect, legacyLeagueUrl } from "../src/client/route";

describe("legacyLeagueUrl", () => {
  it("moves a league match hash to /league", () => {
    expect(legacyLeagueUrl("#match-abc123")).toBe("/league#match-abc123");
    expect(legacyLeagueUrl("#match-")).toBe("/league#match-");
  });

  it.each(["", "#", "#top", "#feedback", "#matchx", "#Match-abc"])("keeps %j on TOP", (hash) => {
    expect(legacyLeagueUrl(hash)).toBeUndefined();
  });
});

describe("feedbackRedirect", () => {
  it("sends the feedback hash to TOP", () => {
    expect(feedbackRedirect("#feedback")).toBe(FEEDBACK_URL);
    expect(FEEDBACK_URL).toBe("/#feedback");
  });

  it.each(["", "#top", "#match-abc", "#feedbackx"])("ignores %j", (hash) => {
    expect(feedbackRedirect(hash)).toBeUndefined();
  });
});
