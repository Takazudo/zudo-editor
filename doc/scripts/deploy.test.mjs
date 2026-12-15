import assert from "node:assert/strict";
import test from "node:test";
import { deploy } from "./deploy.mjs";

const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_RUN_ATTEMPT: "1",
  REPLACE_INITIAL_PLACEHOLDER: "true",
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "synthetic",
};
const version = { version_id: "3e4480bd-2d48-4b98-867f-dff08f4c0aa6", percentage: 100 };
const initial = {
  id: "ea689713-d5c9-4c83-b2bc-8c0478c4afb2",
  strategy: "percentage",
  versions: [version],
};
const data = { success: true, errors: [], result: { deployments: [initial] } };
const normal = ["exec", "cf", "deploy", "--prebuilt", "--mode", "production", "--no-provision"];

test("routine deploys do not query Cloudflare or force", async () => {
  for (const event of ["push", "workflow_dispatch"]) {
    let calls = 0;
    await deploy({ ...env, GITHUB_EVENT_NAME: event, REPLACE_INITIAL_PLACEHOLDER: "false" },
      assert.fail, (command, args) => {
        calls++;
        assert.equal(command, "pnpm");
        assert.deepEqual(args, normal);
      });
    assert.equal(calls, 1);
  }
});

test("fresh manual replacement checks the exact Worker before uploading", async () => {
  const calls = [];
  await deploy(env, async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Authorization, "Bearer synthetic");
    assert.equal(options.redirect, "error");
    return Response.json(data);
  }, (command, args) => calls.push([command, ...args]));
  assert.deepEqual(calls, [
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/zudo-editor-docs/deployments`,
    ["pnpm", ...normal, "--force"],
  ]);
});

test("refuse push override, PR, other refs, reruns and missing credentials", async () => {
  for (const patch of [
    { GITHUB_EVENT_NAME: "push" }, { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REF: "refs/heads/other" }, { GITHUB_RUN_ATTEMPT: "2" },
    { CLOUDFLARE_API_TOKEN: "" }, { CLOUDFLARE_ACCOUNT_ID: "invalid" },
  ]) {
    await assert.rejects(deploy({ ...env, ...patch }, assert.fail, assert.fail),
      /Refusing replacement|Expected a main deployment|invalid Cloudflare/);
  }
});

test("ambiguous or changed deployments and API failures never reach cf", async () => {
  const responses = [
    () => { throw new Error("synthetic network error"); },
    () => new Response("forbidden", { status: 403 }),
    () => new Response("malformed"),
    () => Response.json({ ...data, success: false }),
    () => Response.json({ ...data, errors: [{}] }),
    () => Response.json({ ...data, result_info: { total_count: 2 } }),
    ...[[], [initial, initial], [{ ...initial, id: "different" }],
      [{ ...initial, strategy: "other" }], [{ ...initial, versions: [] }],
      [{ ...initial, versions: [version, version] }],
      [{ ...initial, versions: [{ ...version, percentage: 90 }] }],
      [{ ...initial, versions: [{ ...version, version_id: "different" }] }],
    ].map(deployments => () => Response.json({ ...data, result: { deployments } })),
  ];
  for (const request of responses) {
    await assert.rejects(deploy(env, request, assert.fail), /Refusing replacement/);
  }
});
