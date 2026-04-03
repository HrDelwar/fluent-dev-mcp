import assert from "assert";
import { evaluateCiGate, buildAggregateGateFromResults } from "../lib/dev/pre-review-utils/gate.js";
import { getFindingFingerprint, collectBaselineFingerprints, suppressByBaseline } from "../lib/dev/pre-review-utils/baseline.js";

function run() {
  const f1 = "IMPORTANT: AST rest_permission_missing — app/Http/Routes.php:42 register_rest_route() has no permission_callback";
  const f2 = "IMPORTANT: AST rest_permission_missing — app/Http/Routes.php:42 register_rest_route() has no permission_callback";
  const w1 = "AST rest_capability_check — app/Http/Routes.php:50 permission callback \"canManage\" has no current_user_can()/user_can() check";

  const fp1 = getFindingFingerprint(f1, "issue");
  const fp2 = getFindingFingerprint(f2, "issue");
  assert.strictEqual(fp1, fp2, "Fingerprint must be stable for same finding text");

  const fps = collectBaselineFingerprints({ issues: [f1], warnings: [w1], include: "all" });
  assert.strictEqual(fps.length, 2, "Should collect issue+warning fingerprints");

  const suppressed = suppressByBaseline([f1, "BLOCKER: sample"], "issue", new Set([fp1]));
  assert.strictEqual(suppressed.active.length, 1, "Suppression should remove matching finding");
  assert.strictEqual(suppressed.suppressed.length, 1, "Suppression should report one suppressed finding");

  const passGate = evaluateCiGate({
    enabled: true,
    failOn: "important",
    maxScore: 2,
    score: 4,
    counts: { blocker: 0, important: 0, warning: 1 },
  });
  assert.strictEqual(passGate.passed, true, "Gate should pass");
  assert.strictEqual(passGate.exit_code, 0, "Pass gate exit code must be 0");

  const failGate = evaluateCiGate({
    enabled: true,
    failOn: "important",
    maxScore: 4,
    score: 3,
    counts: { blocker: 0, important: 1, warning: 0 },
  });
  assert.strictEqual(failGate.passed, false, "Gate should fail");
  assert.strictEqual(failGate.exit_code, 1, "Fail gate exit code must be 1");
  assert.ok(failGate.reasons.length >= 1, "Fail gate should include reasons");

  const aggregate = buildAggregateGateFromResults([
    { plugin: "fluent-player", ok: true, result: { gate: { passed: true, reasons: [] } } },
    { plugin: "fluent-player-pro", ok: false, error: "timeout" },
  ], true);
  assert.strictEqual(aggregate.passed, false, "Aggregate gate must fail if one target fails");
  assert.strictEqual(aggregate.exit_code, 1, "Aggregate gate fail exit code must be 1");

  console.log("pre-review smoke tests passed");
}

run();

