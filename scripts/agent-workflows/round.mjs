import { readFileSync } from "node:fs";

const sha = value => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const frozen = ["head", "base", "frozenDevelop"];

// The operator supplies a create-only transport. Never update a ref on conflict.
export async function claim(round, createRef) {
  if (!next(round)?.mergeInto) return "hold";
  try {
    await createRef({ ref: "refs/heads/release/editor", sha: round.base });
    return "claimed";
  } catch {
    return "hold";
  }
}

function consistent(destinations, deliveries) {
  if (!Array.isArray(destinations) || !destinations.length ||
      !Array.isArray(deliveries) || destinations.length !== deliveries.length) return false;
  const unique = items => new Set(items.map(item => item?.name)).size === items.length;
  return unique(destinations) && unique(deliveries) && destinations.every(item =>
    typeof item?.name === "string" && item.name.trim() && item.name.trim() === item.name &&
    typeof item.version === "string" && /^\d+\.\d+\.\d+$/.test(item.version) &&
    deliveries.some(d => d?.name === item.name && d.version === item.version &&
      ["verified", "skip", "absent"].includes(d.state)));
}

// Read-only ledger decision. Authorization and remote facts come from RELEASE.md.
export function next(round) {
  const { kind, target, head, base, evidence, accepted, deliveries, approval, merge } = round;
  if (kind !== "release" || target !== "main") return "validation only";
  if (round.active) return "resume existing operator";
  if (round.authorized !== true || !sha(base) || !sha(round.frozenDevelop)) return "hold";
  if (round.prepared === false && round.accepted == null) return { mergeInto: base, include: round.frozenDevelop };
  const matches = record => frozen.every(key => record?.[key] === round[key]);
  if (round.prepared !== true || !sha(head) || !matches(approval) || approval.approved !== true ||
      !matches(evidence) || evidence.audit !== "success" || evidence.rehearsal !== "success" ||
      evidence.verify !== "success" || evidence.validate !== "success" ||
      !consistent(approval.destinations, deliveries)) return "hold";
  if (accepted == null) return "review merge";
  if (!sha(accepted) || !matches(merge) || merge.revision !== accepted) return "hold";
  const pending = deliveries.find(d => d.state === "absent");
  if (!pending) return round.synced === true ? "complete" : "sync only";
  if (round.currentMain !== accepted || round.pushSha !== accepted ||
      round.pushVerify !== "success" || round.pushValidate !== "success" ||
      pending.dryRunSha !== accepted || typeof pending.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(pending.digest)) return "hold";
  return { destination: pending.name, version: pending.version, revision: accepted, digest: pending.digest };
}

if (import.meta.main) console.log(JSON.stringify(next(JSON.parse(readFileSync(0, "utf8")))));
