export const LEAGUE_PATH = "/league";
export const TEAM_PATH = "/team";
export const FEEDBACK_URL = "/feedback";

export function feedbackRedirect(hash: string): string | undefined {
  return hash === "#feedback" ? FEEDBACK_URL : undefined;
}
