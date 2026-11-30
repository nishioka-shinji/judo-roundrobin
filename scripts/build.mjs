import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { unstable_readConfig } from "wrangler";

const env = process.env.CLOUDFLARE_ENV || undefined;
const production = process.argv.includes("--production");
const config = unstable_readConfig({ config: "wrangler.toml", env }, { hideWarnings: true });
const vars = config.vars ?? {};
const siteKey = typeof vars.TURNSTILE_SITE_KEY === "string" ? vars.TURNSTILE_SITE_KEY : "";
const label = env ?? "production";

function productionProblems() {
  const problems = [];
  if (!siteKey) {
    problems.push('TURNSTILE_SITE_KEY is empty in wrangler.toml [vars]. Set it from "terraform -chdir=infra/cloudflare output -raw turnstile_feedback_sitekey".');
  } else if (/^[123]x0+/.test(siteKey)) {
    problems.push("TURNSTILE_SITE_KEY in wrangler.toml [vars] is a Turnstile test key.");
  }
  const db = (config.d1_databases ?? []).find((d) => d.binding === "DB");
  if (!db || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(db.database_id ?? "")) {
    problems.push('database_id of the DB binding in wrangler.toml is missing. Set it from "terraform -chdir=infra/cloudflare output -raw d1_feedback_database_id".');
  }
  const channel = vars.SLACK_CHANNEL_ID ?? "";
  if (typeof channel !== "string" || (channel !== "" && !/^[CG][A-Z0-9]{8,}$/.test(channel))) {
    problems.push('SLACK_CHANNEL_ID in wrangler.toml [vars] must be empty or a Slack channel ID that starts with C or G (upper-case letters and digits only).');
  }
  if (vars.DISABLE_COUNTRY_CHECK === "true") problems.push("DISABLE_COUNTRY_CHECK must not be true in production.");
  if ("TURNSTILE_SKIP_ACTION_CHECK" in vars) problems.push("TURNSTILE_SKIP_ACTION_CHECK must not be set in production.");
  const wanted = readFileSync(new URL("../mise.toml", import.meta.url), "utf8").match(/^node\s*=\s*"([^"]+)"/m)?.[1];
  if (wanted && process.versions.node !== wanted) {
    problems.push(`Node.js ${process.versions.node} is running but mise.toml pins ${wanted}. Set the NODE_VERSION build variable to ${wanted}.`);
  }
  return problems;
}

if (production && !env) {
  const problems = productionProblems();
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    console.error("The production build was stopped.");
    process.exit(1);
  }
} else if (!siteKey) {
  console.warn(`TURNSTILE_SITE_KEY is empty for the ${label} environment in wrangler.toml. The feedback form will be disabled in this build.`);
}

await build({
  entryPoints: { feedback: "src/client/feedback.ts", league: "src/client/league.ts", players: "src/client/players.ts", team: "src/client/team.ts" },
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  outdir: "public",
  define: { __TURNSTILE_SITE_KEY__: JSON.stringify(siteKey) },
  logLevel: "info",
});
