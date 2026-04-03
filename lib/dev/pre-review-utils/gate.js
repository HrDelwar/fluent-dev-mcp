export function evaluateCiGate({ enabled, failOn, maxScore, score, counts }) {
  if (!enabled) {
    return {
      enabled: false,
      passed: true,
      exit_code: 0,
      reasons: [],
      thresholds: {
        fail_on: failOn,
        max_score: maxScore,
      },
      counts,
      score,
    };
  }

  const reasons = [];
  if (failOn === "blocker" && counts.blocker > 0) {
    reasons.push(`Found ${counts.blocker} blocker/breaking issue(s)`);
  } else if (failOn === "important" && (counts.blocker + counts.important) > 0) {
    reasons.push(`Found ${counts.blocker + counts.important} blocker/important issue(s)`);
  } else if (failOn === "warning" && (counts.blocker + counts.important + counts.warning) > 0) {
    reasons.push(`Found ${counts.blocker + counts.important + counts.warning} blocker/important/warning finding(s)`);
  }

  if (typeof maxScore === "number" && score <= maxScore) {
    reasons.push(`Suggested score ${score} is <= max_score ${maxScore}`);
  }

  const passed = reasons.length === 0;
  return {
    enabled: true,
    passed,
    exit_code: passed ? 0 : 1,
    reasons,
    thresholds: {
      fail_on: failOn,
      max_score: maxScore,
    },
    counts,
    score,
  };
}

export function buildAggregateGateFromResults(results, ciMode) {
  if (!ciMode) {
    return {
      enabled: false,
      passed: true,
      exit_code: 0,
      reasons: [],
    };
  }

  const reasons = [];
  let passed = true;

  for (const item of results) {
    if (!item.ok) {
      passed = false;
      reasons.push(`[${item.plugin}] execution failed: ${item.error || "unknown error"}`);
      continue;
    }

    const gate = item?.result?.gate;
    if (!gate) {
      passed = false;
      reasons.push(`[${item.plugin}] missing gate payload in result`);
      continue;
    }

    if (!gate.passed) {
      passed = false;
      if (Array.isArray(gate.reasons) && gate.reasons.length) {
        for (const reason of gate.reasons) {
          reasons.push(`[${item.plugin}] ${reason}`);
        }
      } else {
        reasons.push(`[${item.plugin}] gate failed`);
      }
    }
  }

  return {
    enabled: true,
    passed,
    exit_code: passed ? 0 : 1,
    reasons,
  };
}

