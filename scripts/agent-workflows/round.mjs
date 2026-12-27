import { readFileSync } from "node:fs";

// Read-only ledger decision. Authorization and remote facts come from RELEASE.md.
export function next(round) {
  const { kind, target, head, base, evidence, accepted, deliveries } = round;
  if (kind !== "release" || target !== "main") return "validation only";
  if (round.active) return "resume existing operator";
  if (!round.authorized || !head || !base || !round.frozenDevelop) return "hold";
  if (!round.prepared) return { mergeInto: base, include: round.frozenDevelop };
  if (!evidence || evidence.head !== head || evidence.base !== base ||
      evidence.audit !== "success" || evidence.rehearsal !== "success" ||
      evidence.verify !== "success" || evidence.validate !== "success") return "renew checks";
  if (!accepted) return "review merge";
  if (!deliveries?.length || deliveries.some(d => !["verified", "skip", "absent"].includes(d.state))) return "hold";
  const pending = deliveries.find(d => d.state === "absent");
  if (!pending) return round.synced ? "complete" : "sync only";
  if (round.currentMain !== accepted || round.pushVerify !== "success" || round.pushValidate !== "success" ||
      pending.dryRunSha !== accepted || !pending.digest || !pending.version || !pending.name) return "hold";
  return { destination: pending.name, version: pending.version, revision: accepted, digest: pending.digest };
}

if (import.meta.main) console.log(JSON.stringify(next(JSON.parse(readFileSync(0, "utf8")))));
