import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SPECS = {
  turnstile: {
    name: "TURNSTILE_SECRET_KEY",
    pattern: /^0x[0-9A-Za-z_-]{10,}$/,
    source: "terraform",
  },
  slack: {
    name: "SLACK_WEBHOOK_URL",
    pattern: /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]+$/,
    source: "input",
  },
};

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const spec = SPECS[process.argv[2]];
if (!spec) {
  console.error("usage: node scripts/put-secret.mjs turnstile|slack");
  process.exit(2);
}

const env = { ...process.env };
delete env.CLOUDFLARE_ENV;

function fromTerraform() {
  const r = spawnSync("terraform", [`-chdir=${resolve(root, "infra/cloudflare")}`, "output", "-raw", "turnstile_feedback_secret"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (r.status !== 0) fail("terraform output failed. Run terraform apply in infra/cloudflare first. Nothing was stored.");
  return r.stdout.trim();
}

function readHidden(prompt) {
  return new Promise((res) => {
    const input = process.stdin;
    let value = "";
    const finish = (result) => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      process.stdout.write("\n");
      res(result);
    };
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\u0003") {
          finish("");
          fail("Cancelled. Nothing was stored.");
        }
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return finish(value);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function fromInput() {
  if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }
  return (await readHidden(`${spec.name}: `)).trim();
}

const value = spec.source === "terraform" ? fromTerraform() : await fromInput();
if (!value) fail(`${spec.name} is empty. Nothing was stored.`);
if (!spec.pattern.test(value)) fail(`${spec.name} does not have the expected format. Nothing was stored.`);

const put = spawnSync("npx", ["wrangler", "secret", "put", spec.name], {
  cwd: root,
  env,
  input: value,
  stdio: ["pipe", "inherit", "inherit"],
});
if (put.status !== 0) fail("wrangler secret put failed.");

const list = spawnSync("npx", ["wrangler", "secret", "list", "--format", "json"], {
  cwd: root,
  env,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
if (list.status !== 0) fail("wrangler secret list failed.");
let names = [];
try {
  names = JSON.parse(list.stdout.slice(list.stdout.indexOf("["))).map((s) => s.name);
} catch {
  fail("Could not read the output of wrangler secret list.");
}
if (!names.includes(spec.name)) fail(`${spec.name} is not listed by wrangler secret list.`);
console.log(`${spec.name} is stored.`);
