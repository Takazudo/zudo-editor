import { execFileSync } from "node:child_process";

// #14: remove this check and the dispatch input after the first successful rollout.
async function isInitialDeployment(account, token, request) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/zudo-editor-docs/deployments`;
  try {
    const response = await request(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200) return false;
    const { success, errors, result, result_info: page } = await response.json();
    if (success !== true || !Array.isArray(errors) || errors.length !== 0) return false;
    if (page && ((page.total_count ?? 1) !== 1 || (page.total_pages ?? 1) !== 1)) return false;
    const deployments = result?.deployments;
    if (!Array.isArray(deployments) || deployments.length !== 1) return false;
    const [deployment] = deployments;
    const versions = deployment.versions;
    return deployment.id === "ea689713-d5c9-4c83-b2bc-8c0478c4afb2" &&
      deployment.strategy === "percentage" &&
      Array.isArray(versions) && versions.length === 1 &&
      versions[0].version_id === "3e4480bd-2d48-4b98-867f-dff08f4c0aa6" &&
      versions[0].percentage === 100;
  } catch {
    // Do not log request headers, API error bodies or account identifiers.
    return false;
  }
}

export async function deploy(env, request, run) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  if (!token || !/^[a-f0-9]{32}$/.test(account)) throw new Error("Missing or invalid Cloudflare credentials");
  if (env.GITHUB_REF !== "refs/heads/main" || !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error("Expected a main deployment");
  }

  const args = ["exec", "cf", "deploy", "--prebuilt", "--mode", "production", "--no-provision"];
  if (env.REPLACE_INITIAL_PLACEHOLDER === "true") {
    if (env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_RUN_ATTEMPT !== "1" ||
        !await isInitialDeployment(account, token, request)) {
      throw new Error("Cannot verify the initial zudo-editor-docs placeholder. Refusing replacement.");
    }
    args.push("--force");
  }
  run("pnpm", args, { stdio: "inherit" });
}

if (import.meta.main) await deploy(process.env, fetch, execFileSync);
