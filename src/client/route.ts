export const TOP_PATH = "/";
export const LEAGUE_PATH = "/league";
export const TEAM_PATH = "/team";
export const FEEDBACK_URL = "/#feedback";

export function legacyLeagueUrl(hash: string): string | undefined {
  return hash.startsWith("#match-") ? LEAGUE_PATH + hash : undefined;
}

export function feedbackRedirect(hash: string): string | undefined {
  return hash === "#feedback" ? FEEDBACK_URL : undefined;
}
