import { z, ok, err, shellExec, pluginPath, pluginExists, getPluginsPath, safeIdentifier, dbQuerySafe, t, existsSync, readFileSync, readdirSync } from "../wp.js";
import { runAstRulePack } from "./pre-review-rules/index.js";
import { evaluateCiGate, buildAggregateGateFromResults } from "./pre-review-utils/gate.js";
import { loadBaseline, suppressByBaseline, collectBaselineFingerprints, writeBaselineFile, getFindingFingerprint } from "./pre-review-utils/baseline.js";

// Map each plugin to its companion(s) for cross-plugin breaking-scope checks
const PLUGIN_COMPANIONS = {
  "fluent-player": ["fluent-player-pro", "fluent-community"],
  "fluent-player-pro": ["fluent-player", "fluent-community"],
  "fluentform": ["fluentformpro"],
  "fluentformpro": ["fluentform"],
  "fluent-community": ["fluent-community-pro", "fluent-player"],
  "fluent-community-pro": ["fluent-community"],
  "fluent-crm": ["fluentcampaign-pro"],
  "fluentcampaign-pro": ["fluent-crm"],
  "fluent-support": ["fluent-support-pro"],
  "fluent-support-pro": ["fluent-support"],
  "fluent-cart": ["fluent-cart-pro"],
  "fluent-cart-pro": ["fluent-cart"],
  "fluent-boards": ["fluent-boards-pro"],
  "fluent-boards-pro": ["fluent-boards"],
  "fluent-booking-dev": ["fluent-booking-pro"],
};

const SCOPE_MODES = ["auto", "plugin_only", "companions", "all_plugins_dir"];
const OUTPUT_FORMATS = ["markdown", "json"];
const FAIL_ON_MODES = ["none", "blocker", "important", "warning"];
const BASELINE_ACTIONS = ["none", "preview", "write"];
const BASELINE_INCLUDES = ["all", "issues", "warnings"];
const WRAPPER_VARIANTS = ["free", "pro", "both"];
const BOTH_VARIANT_TIMEOUT_MS = 180000;
const BASELINE_TOOL_ACTIONS = ["list", "preview", "write", "prune_stale"];

export function register(server) {
  const sharedPreReviewSchema = {
    base: z.string().optional().default("dev").describe("Base branch to diff against (default: dev)"),
    verify_live: z.boolean().optional().default(false).describe("Also verify findings against live DB"),
    include_uncommitted: z.boolean().optional().default(true).describe("Include local staged/unstaged changes in review diff (default: true)"),
    scope_mode: z.enum(SCOPE_MODES).optional().describe("Cross-plugin scan scope: auto, plugin_only, companions, all_plugins_dir (default: auto)"),
    format: z.enum(OUTPUT_FORMATS).optional().describe("Output format: markdown (default) or json"),
    verification_pass: z.boolean().optional().default(true).describe("Run verification pass to confirm/downgrade uncertain findings (default: true)"),
    ci_mode: z.boolean().optional().default(false).describe("Enable CI-style gating output with pass/fail and exit_code"),
    fail_on: z.enum(FAIL_ON_MODES).optional().describe("Gate severity threshold: none, blocker, important, warning"),
    max_score: z.number().int().min(1).max(5).optional().describe("Fail CI gate if suggested score is less than or equal to this value"),
    compact_ci: z.boolean().optional().default(false).describe("When format=json, return compact CI payload only"),
    apply_baseline: z.boolean().optional().default(true).describe("Apply baseline suppression from .fluent-pre-review-baseline.json"),
    baseline_path: z.string().optional().describe("Optional custom baseline file path"),
    baseline_action: z.enum(BASELINE_ACTIONS).optional().default("none").describe("Baseline helper action: none, preview, or write"),
    baseline_include: z.enum(BASELINE_INCLUDES).optional().default("all").describe("Which findings to include in generated baseline"),
    confirm: z.boolean().optional().default(false).describe("Must be true when baseline_action=write"),
  };

  server.tool(
    "fluent_pre_review",
    "Manual pre-review tool for explicit user requests before pushing a PR. Not for generic AI /review mode or default PR review flows. Use only when the user explicitly asks for fluent_pre_review, fp_pre_review, or ff_pre_review.",
    {
      plugin: z.string().describe("Plugin dir name (e.g. fluent-player, fluentform)"),
      ...sharedPreReviewSchema,
    },
    {
      title: "Manual Fluent Pre-Review",
      readOnlyHint: true,
      openWorldHint: false,
    },
    async (args) => executePreReview(args)
  );

  server.tool(
    "fp_pre_review",
    "Manual Fluent Player pre-review tool for explicit user requests. Not for generic AI /review mode or default PR review flows.",
    {
      variant: z.enum(WRAPPER_VARIANTS).optional().default("free").describe("Plugin variant: free, pro, or both"),
      ...sharedPreReviewSchema,
    },
    {
      title: "Manual Fluent Player Pre-Review",
      readOnlyHint: true,
      openWorldHint: false,
    },
    async ({ variant, ...args }) => {
      const targets = variant === "both"
        ? ["fluent-player", "fluent-player-pro"]
        : [variant === "pro" ? "fluent-player-pro" : "fluent-player"];
      return executePreReviewForTargets({ args, targets, family: "fluent-player", variant });
    }
  );

  server.tool(
    "ff_pre_review",
    "Manual Fluent Forms pre-review tool for explicit user requests. Not for generic AI /review mode or default PR review flows.",
    {
      variant: z.enum(WRAPPER_VARIANTS).optional().default("free").describe("Plugin variant: free, pro, or both"),
      ...sharedPreReviewSchema,
    },
    {
      title: "Manual Fluent Forms Pre-Review",
      readOnlyHint: true,
      openWorldHint: false,
    },
    async ({ variant, ...args }) => {
      const targets = variant === "both"
        ? ["fluentform", "fluentformpro"]
        : [variant === "pro" ? "fluentformpro" : "fluentform"];
      return executePreReviewForTargets({ args, targets, family: "fluentform", variant });
    }
  );

  server.tool(
    "fluent_pre_review_baseline",
    "Manage pre-review baseline fingerprints: list, preview, write, and prune stale entries.",
    {
      plugin: z.string().describe("Plugin dir name (e.g. fluent-player, fluentform)"),
      action: z.enum(BASELINE_TOOL_ACTIONS).describe("Baseline action: list, preview, write, prune_stale"),
      include: z.enum(BASELINE_INCLUDES).optional().default("all").describe("Fingerprint scope from current findings"),
      base: z.string().optional().default("dev").describe("Base branch for current finding snapshot"),
      include_uncommitted: z.boolean().optional().default(true).describe("Include staged/unstaged local changes in snapshot"),
      scope_mode: z.enum(SCOPE_MODES).optional().describe("Cross-plugin scan scope"),
      verification_pass: z.boolean().optional().default(true).describe("Use verified findings when generating snapshot fingerprints"),
      path: z.string().optional().describe("Optional custom baseline path"),
      confirm: z.boolean().optional().default(false).describe("Must be true for write and prune_stale"),
    },
    async (args) => executeBaselineForPlugin(args)
  );

  server.tool(
    "fp_pre_review_baseline",
    "Manage pre-review baseline for Fluent Player (free/pro/both).",
    {
      variant: z.enum(WRAPPER_VARIANTS).optional().default("free").describe("Plugin variant: free, pro, or both"),
      action: z.enum(BASELINE_TOOL_ACTIONS).describe("Baseline action: list, preview, write, prune_stale"),
      include: z.enum(BASELINE_INCLUDES).optional().default("all").describe("Fingerprint scope from current findings"),
      base: z.string().optional().default("dev").describe("Base branch for current finding snapshot"),
      include_uncommitted: z.boolean().optional().default(true).describe("Include staged/unstaged local changes in snapshot"),
      scope_mode: z.enum(SCOPE_MODES).optional().describe("Cross-plugin scan scope"),
      verification_pass: z.boolean().optional().default(true).describe("Use verified findings when generating snapshot fingerprints"),
      path: z.string().optional().describe("Optional custom baseline path (single target only)"),
      confirm: z.boolean().optional().default(false).describe("Must be true for write and prune_stale"),
    },
    async ({ variant, ...args }) => {
      const targets = variant === "both"
        ? ["fluent-player", "fluent-player-pro"]
        : [variant === "pro" ? "fluent-player-pro" : "fluent-player"];
      return executeBaselineForTargets({ args, targets, family: "fluent-player", variant });
    }
  );

  server.tool(
    "ff_pre_review_baseline",
    "Manage pre-review baseline for Fluent Forms (free/pro/both).",
    {
      variant: z.enum(WRAPPER_VARIANTS).optional().default("free").describe("Plugin variant: free, pro, or both"),
      action: z.enum(BASELINE_TOOL_ACTIONS).describe("Baseline action: list, preview, write, prune_stale"),
      include: z.enum(BASELINE_INCLUDES).optional().default("all").describe("Fingerprint scope from current findings"),
      base: z.string().optional().default("dev").describe("Base branch for current finding snapshot"),
      include_uncommitted: z.boolean().optional().default(true).describe("Include staged/unstaged local changes in snapshot"),
      scope_mode: z.enum(SCOPE_MODES).optional().describe("Cross-plugin scan scope"),
      verification_pass: z.boolean().optional().default(true).describe("Use verified findings when generating snapshot fingerprints"),
      path: z.string().optional().describe("Optional custom baseline path (single target only)"),
      confirm: z.boolean().optional().default(false).describe("Must be true for write and prune_stale"),
    },
    async ({ variant, ...args }) => {
      const targets = variant === "both"
        ? ["fluentform", "fluentformpro"]
        : [variant === "pro" ? "fluentformpro" : "fluentform"];
      return executeBaselineForTargets({ args, targets, family: "fluentform", variant });
    }
  );
}

async function executePreReviewForTargets({ args, targets, family, variant }) {
  const outputs = await Promise.all(targets.map(async (plugin) => {
    try {
      const result = await withTimeout(
        executePreReview({ ...args, plugin }),
        BOTH_VARIANT_TIMEOUT_MS,
        `${plugin} pre-review timed out after ${BOTH_VARIANT_TIMEOUT_MS}ms`
      );
      if (result?.isError) {
        return {
          plugin,
          ok: false,
          error: result?.content?.[0]?.text || "Unknown tool error",
          text: "",
        };
      }
      return {
        plugin,
        ok: true,
        error: "",
        text: result?.content?.[0]?.text || "",
      };
    } catch (e) {
      return {
        plugin,
        ok: false,
        error: e?.message || String(e),
        text: "",
      };
    }
  }));

  const format = args.format || "markdown";
  if (format === "json") {
    const parsed = outputs.map((item) => {
      if (!item.ok) return { plugin: item.plugin, ok: false, error: item.error };
      try {
        return { plugin: item.plugin, ok: true, result: JSON.parse(item.text) };
      } catch {
        return { plugin: item.plugin, ok: true, result: item.text };
      }
    });

    const ciMode = !!args.ci_mode;
    const aggregateGate = buildAggregateGateFromResults(parsed, ciMode);
    return ok(JSON.stringify({
      tool: family === "fluent-player" ? "fp_pre_review" : "ff_pre_review",
      family,
      variant,
      targets,
      parallel: true,
      partial: parsed.some((p) => !p.ok),
      aggregate_gate: aggregateGate,
      results: parsed,
    }, null, 2));
  }

  if (outputs.length === 1) {
    if (outputs[0].ok) return ok(outputs[0].text);
    return err(outputs[0].error || `Failed pre-review for ${outputs[0].plugin}`);
  }
  const sections = outputs.map((item) => item.ok
    ? `## ${item.plugin}\n\n${item.text}`
    : `## ${item.plugin}\n\nError: ${item.error || `Failed pre-review for ${item.plugin}`}`
  );
  return ok(sections.join("\n\n---\n\n"));
}

async function executeBaselineForTargets({ args, targets, family, variant }) {
  if (targets.length > 1 && args.path) {
    return err(`Custom path is only supported for single target baseline operations`);
  }

  const outputs = await Promise.all(targets.map(async (plugin) => {
    try {
      const result = await withTimeout(
        executeBaselineForPlugin({ ...args, plugin }),
        BOTH_VARIANT_TIMEOUT_MS,
        `${plugin} baseline action timed out after ${BOTH_VARIANT_TIMEOUT_MS}ms`
      );
      if (result?.isError) {
        return {
          plugin,
          ok: false,
          error: result?.content?.[0]?.text || "Unknown tool error",
          result: null,
        };
      }
      const text = result?.content?.[0]?.text || "";
      try {
        return { plugin, ok: true, result: JSON.parse(text) };
      } catch {
        return { plugin, ok: true, result: text };
      }
    } catch (e) {
      return {
        plugin,
        ok: false,
        error: e?.message || String(e),
        result: null,
      };
    }
  }));

  return ok(JSON.stringify({
    tool: family === "fluent-player" ? "fp_pre_review_baseline" : "ff_pre_review_baseline",
    family,
    variant,
    targets,
    parallel: true,
    partial: outputs.some((o) => !o.ok),
    results: outputs,
  }, null, 2));
}

async function executeBaselineForPlugin({ plugin, action, include = "all", base = "dev", include_uncommitted = true, scope_mode, verification_pass = true, path, confirm = false }) {
  const safeName = safeIdentifier(plugin);
  if (!pluginExists(safeName)) return err(`Plugin ${safeName} not found`);
  const pPath = pluginPath(safeName);
  const baselinePath = path || `${pPath}/.fluent-pre-review-baseline.json`;
  const baseline = loadBaseline(baselinePath);
  const baselineSet = baseline.fingerprints;

  if (action === "list") {
    return ok(JSON.stringify({
      action,
      plugin: safeName,
      path: baselinePath,
      loaded: baseline.loaded,
      count: baselineSet.size,
      fingerprints: [...baselineSet].sort(),
    }, null, 2));
  }

  const snapshot = await getReviewSnapshotFingerprints({
    plugin: safeName,
    include,
    base,
    include_uncommitted,
    scope_mode,
    verification_pass,
  });
  if (snapshot.error) return err(snapshot.error);
  const currentSet = new Set(snapshot.fingerprints);

  if (action === "preview") {
    const add = [...currentSet].filter((fp) => !baselineSet.has(fp)).sort();
    const stale = [...baselineSet].filter((fp) => !currentSet.has(fp)).sort();
    return ok(JSON.stringify({
      action,
      plugin: safeName,
      path: baselinePath,
      include,
      current_count: currentSet.size,
      baseline_count: baselineSet.size,
      to_add_count: add.length,
      stale_count: stale.length,
      to_add: add,
      stale,
    }, null, 2));
  }

  if (!confirm) {
    return err(`action=${action} requires confirm=true`);
  }

  if (action === "write") {
    const merged = [...new Set([...baselineSet, ...currentSet])].sort();
    writeBaselineFile(baselinePath, merged);
    return ok(JSON.stringify({
      action,
      plugin: safeName,
      path: baselinePath,
      include,
      previous_count: baselineSet.size,
      current_count: currentSet.size,
      written_count: merged.length,
      added_count: merged.length - baselineSet.size,
    }, null, 2));
  }

  if (action === "prune_stale") {
    const pruned = [...baselineSet].filter((fp) => currentSet.has(fp)).sort();
    const removed = [...baselineSet].filter((fp) => !currentSet.has(fp)).sort();
    writeBaselineFile(baselinePath, pruned);
    return ok(JSON.stringify({
      action,
      plugin: safeName,
      path: baselinePath,
      include,
      previous_count: baselineSet.size,
      current_count: currentSet.size,
      written_count: pruned.length,
      removed_count: removed.length,
      removed,
    }, null, 2));
  }

  return err(`Unsupported action: ${action}`);
}

async function withTimeout(promise, timeoutMs, message) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function executePreReview({ plugin, base, verify_live, include_uncommitted, scope_mode, format, verification_pass, ci_mode, fail_on, max_score, compact_ci, apply_baseline, baseline_path, baseline_action, baseline_include, confirm }) {
      const safeName = safeIdentifier(plugin);
      if (!pluginExists(safeName)) return err(`Plugin ${safeName} not found`);
      const pPath = pluginPath(safeName);
      const pluginsDir = getPluginsPath();
      const localConfig = loadPreReviewConfig(pPath);
      const effectiveScopeMode = scope_mode || localConfig.scope_mode || "auto";
      const effectiveFormat = format || localConfig.format || "markdown";
      const effectiveVerificationPass = verification_pass ?? localConfig.verification_pass ?? true;
      const effectiveCiMode = ci_mode ?? localConfig.ci_mode ?? false;
      const effectiveFailOn = fail_on || localConfig.fail_on || "none";
      const effectiveMaxScore = max_score ?? localConfig.max_score ?? null;
      const effectiveCompactCi = compact_ci ?? localConfig.compact_ci ?? false;
      const effectiveApplyBaseline = apply_baseline ?? localConfig.apply_baseline ?? true;
      const effectiveBaselinePath = baseline_path || localConfig.baseline_path || `${pPath}/.fluent-pre-review-baseline.json`;
      const effectiveBaselineAction = baseline_action || localConfig.baseline_action || "none";
      const effectiveBaselineInclude = baseline_include || localConfig.baseline_include || "all";

      // Build review diff context:
      // - committed changes: base...HEAD (PR-like)
      // - local changes: include staged + unstaged by diffing merge-base..working tree
      let diffRange = `${esc(base)}...HEAD`;
      let diffLabel = `${base}..HEAD`;
      const committedChangedFiles = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --name-only 2>/dev/null`);
      const hasCommittedChanges = hasContent(committedChangedFiles);
      const localStatus = include_uncommitted
        ? shellExec(`cd ${esc(pPath)} && git status --porcelain 2>/dev/null`)
        : "";
      const hasLocalChanges = include_uncommitted && hasContent(localStatus);

      if (!hasCommittedChanges && !hasLocalChanges) {
        if (!include_uncommitted) {
          return err(`No committed diff found between ${base} and HEAD. Set include_uncommitted=true to also review local working-tree changes.`);
        }
        return err(`No diff found between ${base} and working tree. No changes to review.`);
      }

      if (hasLocalChanges) {
        const mergeBase = shellExec(`cd ${esc(pPath)} && git merge-base ${esc(base)} HEAD 2>/dev/null`);
        if (!hasContent(mergeBase)) {
          return err(`Could not resolve merge-base for ${base} and HEAD.`);
        }
        diffRange = esc(mergeBase.trim());
        diffLabel = hasCommittedChanges
          ? `${base}..HEAD + local working tree`
          : `${base}..working tree`;
      }

      const diffStat = shellExec(`cd ${esc(pPath)} && git diff ${diffRange} --stat 2>/dev/null`);
      if (!hasContent(diffStat)) {
        return err(`No diff found between ${base} and working tree. No changes to review.`);
      }

      const changedFiles = shellExec(`cd ${esc(pPath)} && git diff ${diffRange} --name-only 2>/dev/null`);
      const fileList = changedFiles.split("\n").filter(Boolean);
      const fileCount = fileList.length;

      // Get deleted and renamed files
      const deletedFiles = shellExec(`cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=D --name-only 2>/dev/null`);
      const deletedList = deletedFiles ? deletedFiles.split("\n").filter(Boolean) : [];

      // Get the full diff for pattern matching
      const diffContent = shellExec(`cd ${esc(pPath)} && git diff ${diffRange} --unified=3 2>/dev/null`, { timeout: 30000 });

      const issues = [];
      const warnings = [];
      const passed = [];
      const companions = resolveReviewPlugins({
        scopeMode: effectiveScopeMode,
        plugin: safeName,
        pluginsDir,
        diffContent,
        config: localConfig,
      });

      // AST-backed rule pack (incremental): nonce + capability checks for changed PHP hooks/handlers.
      const astFindings = runAstRulePack({
        pluginPath: pPath,
        diffRange,
        changedFiles: fileList,
      });
      if (astFindings.issues.length) issues.push(...astFindings.issues);
      if (astFindings.warnings.length) warnings.push(...astFindings.warnings);
      if (astFindings.passed.length) passed.push(...astFindings.passed);

      // ═══════════════════════════════════════════
      // PART 1: AUTHARIF PATTERN CHECKS (diff-based)
      // ═══════════════════════════════════════════

      // Check 1: File count
      if (fileCount > 100) {
        issues.push(`BLOCKER: ${fileCount} files changed — automated reviewers skip PRs >100 files. Split this PR.`);
      } else if (fileCount > 50) {
        warnings.push(`${fileCount} files changed — large PR, consider splitting.`);
      } else {
        passed.push(`File count: ${fileCount} (OK)`);
      }

      // Check 2: exit after wp_redirect
      const redirectCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --unified=5 | grep -A2 "wp_redirect\\|wp_safe_redirect" | grep -v "exit\\|die\\|return" | head -10`
      );
      if (hasContent(redirectCheck)) {
        issues.push(`IMPORTANT: wp_redirect() without exit/die:\n${redirectCheck.trim()}`);
      } else {
        passed.push("wp_redirect: all have exit/die (OK)");
      }

      // Check 3: SQL ORDER BY without allowlist
      const orderByCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*orderBy(" | grep -v "allowedOrderBy\\|in_array\\|allowed_" | head -10`
      );
      if (hasContent(orderByCheck)) {
        issues.push(`IMPORTANT: orderBy() without allowlist:\n${orderByCheck.trim()}`);
      } else {
        passed.push("SQL ORDER BY: validated (OK)");
      }

      // Check 4: Exception messages exposed (skip if behind a Policy — admin-only)
      const exceptionCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*getMessage()" | grep -v "error_log\\|log_\\|throw " | head -10`
      );
      if (hasContent(exceptionCheck)) {
        const hasPolicies = shellExec(
          `cd ${esc(pPath)} && git diff ${diffRange} --name-only | grep -c "Policy\\.php"`
        );
        if (!hasPolicies || parseInt(hasPolicies) === 0) {
          warnings.push(`$e->getMessage() in response:\n${exceptionCheck.trim()}`);
        } else {
          passed.push("Exception messages: behind policy (OK)");
        }
      } else {
        passed.push("Exception messages: not exposed (OK)");
      }

      // Check 5: Unsanitized superglobals
      const superGlobalCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*\\$_GET\\|+.*\\$_POST\\|+.*\\$_REQUEST\\|+.*\\$_SERVER" | grep -v "sanitize_\\|wp_unslash\\|intval\\|absint\\|isset\\|empty" | head -10`
      );
      if (hasContent(superGlobalCheck)) {
        issues.push(`IMPORTANT: Unsanitized superglobal:\n${superGlobalCheck.trim()}`);
      } else {
        passed.push("Superglobals: sanitized (OK)");
      }

      // Check 6: file_exists before include (only match actual PHP include/require with dynamic paths)
      const includeCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -n "^+.*\\(include\\|require\\|include_once\\|require_once\\)\\s" | grep "\\$" | grep -v "file_exists\\|vendor\\|autoload\\|ABSPATH" | head -5`
      );
      if (hasContent(includeCheck)) {
        warnings.push(`Dynamic include without file_exists:\n${includeCheck.trim()}`);
      } else {
        passed.push("Includes: guarded (OK)");
      }

      // Check 7: N+1 queries in loops (exclude when _prime_post_caches is nearby)
      const n1Check = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -B5 -A2 "foreach\\|for (" | grep "get_userdata\\|get_user_by\\|get_post\\|->find(\\|::find(" | grep -v "_prime_post_caches" | head -5`
      );
      const n1HasPriming = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep "_prime_post_caches" | head -1`
      );
      if (hasContent(n1Check) && !hasContent(n1HasPriming)) {
        issues.push(`IMPORTANT: N+1 query in loop:\n${n1Check.trim()}`);
      } else {
        passed.push("N+1 queries: none or mitigated with cache priming (OK)");
      }

      // Check 8: Accumulating filters in loops
      const filterLoopCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -B5 "add_filter\\|add_action" | grep "foreach\\|for (" | head -5`
      );
      if (hasContent(filterLoopCheck)) {
        issues.push(`IMPORTANT: add_filter/add_action inside loop:\n${filterLoopCheck.trim()}`);
      } else {
        passed.push("Filters in loops: none (OK)");
      }

      // Check 9: ABSPATH on new PHP files
      const newFileCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=A --name-only -- "*.php" | grep -v index.php`
      );
      if (hasContent(newFileCheck)) {
        const newFiles = newFileCheck.trim().split("\n");
        const missing = [];
        for (const f of newFiles) {
          const has = shellExec(`cd ${esc(pPath)} && head -10 "${f}" | grep -c "defined.*ABSPATH"`);
          if (has === "0") missing.push(f);
        }
        if (missing.length) {
          issues.push(`IMPORTANT: New PHP files missing ABSPATH:\n${missing.join("\n")}`);
        } else {
          passed.push("ABSPATH: new files guarded (OK)");
        }
      }

      // Check 10: Unescaped echo in views
      const echoCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*/Views/*" | grep -n "+.*echo.*\\$" | grep -v "esc_html\\|esc_attr\\|esc_url\\|wp_kses\\|intval\\|absint\\|phpcs:ignore" | head -10`
      );
      if (hasContent(echoCheck)) {
        issues.push(`IMPORTANT: Unescaped echo in views:\n${echoCheck.trim()}`);
      } else {
        passed.push("Output escaping: clean (OK)");
      }

      // ═══════════════════════════════════════════
      // PART 1A-EXT: AUDIT-INFORMED CHECKS
      // ═══════════════════════════════════════════

      // Check 11a: Unbounded model/DB queries — ->get() or ->all() without ->where()/->limit()
      const unboundedQuery = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -n "^+.*->get()\\|^+.*->all()\\|^+.*get_results(" | grep -v "get_option\\|get_post\\|get_user\\|get_term\\|get_comment\\|->get('" | head -10`
      );
      if (hasContent(unboundedQuery)) {
        const hasLimit = shellExec(
          `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep "->limit(\\|->take(\\|LIMIT " | head -1`
        );
        if (!hasContent(hasLimit)) {
          warnings.push(`Unbounded query — no ->limit() or LIMIT found in diff:\n${unboundedQuery.trim()}`);
        } else {
          passed.push("Queries: bounded with limit/where (OK)");
        }
      } else {
        passed.push("Queries: no unbounded patterns (OK)");
      }

      // Check 11b: Pro gate consistency — if hasPro() exists in some controller methods, flag methods missing it
      const proGateFiles = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=A --name-only -- "app/Http/Controllers/*.php"`
      );
      if (hasContent(proGateFiles)) {
        const controllerFiles = proGateFiles.trim().split("\n");
        const missingGates = [];
        for (const f of controllerFiles) {
          const hasProCheck = shellExec(`cd ${esc(pPath)} && grep -c "hasPro()" "${f}" 2>/dev/null`);
          if (parseInt(hasProCheck) > 0) {
            const methods = shellExec(`cd ${esc(pPath)} && grep -n "public function" "${f}" 2>/dev/null`);
            if (hasContent(methods)) {
              const lines = methods.trim().split("\n");
              for (const line of lines) {
                const lineNum = parseInt(line.split(":")[0]);
                const methodBlock = shellExec(`cd ${esc(pPath)} && sed -n '${lineNum},${lineNum + 10}p' "${f}" 2>/dev/null`);
                const methodName = line.match(/function\\s+(\\w+)/)?.[1] || '';
                if (methodName && !methodBlock.includes("hasPro") && !['detect', 'scan', 'getStatus', 'reset'].includes(methodName)) {
                  const needsGate = shellExec(`cd ${esc(pPath)} && sed -n '${lineNum},${lineNum + 20}p' "${f}" | grep -c "Migrator\\|migrate\\|playlist\\|visit\\|preset" 2>/dev/null`);
                  if (parseInt(needsGate) > 0) {
                    missingGates.push(`${f}:${lineNum} — ${methodName}() may need hasPro() gate`);
                  }
                }
              }
            }
          }
        }
        if (missingGates.length) {
          warnings.push(`Pro gate inconsistency — some methods have hasPro(), these don't:\n${missingGates.join("\n")}`);
        } else {
          passed.push("Pro gates: consistent across controller (OK)");
        }
      }

      // Check 11c: DB queries inside add_action/add_filter hooks (fires every page load)
      const hookQueryCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -A10 "addFilter\\|addAction\\|add_filter\\|add_action" | grep "wpdb\\|::query\\|::find\\|::get\\|::all\\|get_option" | grep -v "MAP_OPTION\\|Scanner::" | head -5`
      );
      if (hasContent(hookQueryCheck)) {
        warnings.push(`DB query inside hook callback — may fire on every page load:\n${hookQueryCheck.trim()}`);
      } else {
        passed.push("Hook queries: no DB calls in add_action/add_filter (OK)");
      }

      // Check 11d: Truthy string cast — (bool) on request params is loose, use === '1' or rest_sanitize_boolean
      const truthyCast = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -n "^+.*(bool).*request\\|^+.*(bool).*\\$_\\|^+.*(bool).*->get(" | grep -v "=== " | head -5`
      );
      if (hasContent(truthyCast)) {
        warnings.push(`Truthy string cast on request param — use === '1' or rest_sanitize_boolean():\n${truthyCast.trim()}`);
      } else {
        passed.push("Boolean params: strict comparison or no loose casts (OK)");
      }

      // ═══════════════════════════════════════════
      // PART 1B: WORDPRESS.ORG STANDARD CHECKS
      // ═══════════════════════════════════════════

      // WP-1: eval/create_function/exec (instant rejection)
      const evalCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*\\beval\\s*(\\|+.*\\bcreate_function\\s*(\\|+.*\\bexec\\s*(\\|+.*\\bpassthru\\s*(\\|+.*\\bsystem\\s*(\\|+.*\\bshell_exec\\s*(" | grep -v "shellExec\\|execSync\\|test\\|spec\\|node_modules" | head -10`
      );
      if (hasContent(evalCheck)) {
        issues.push(`BLOCKER: eval/exec/create_function — WP.org instant rejection:\n${evalCheck.trim()}`);
      } else {
        passed.push("WP.org: no eval/exec (OK)");
      }

      // WP-2: base64_encode/decode (obfuscation flag)
      const base64Check = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*base64_encode\\|+.*base64_decode" | grep -v "test\\|spec\\|vendor" | head -5`
      );
      if (hasContent(base64Check)) {
        issues.push(`IMPORTANT: base64_encode/decode — WP.org flags as obfuscation:\n${base64Check.trim()}`);
      } else {
        passed.push("WP.org: no base64 obfuscation (OK)");
      }

      // WP-3: External CDN for JS/CSS (must use local assets)
      const cdnCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*wp_enqueue_script\\|+.*wp_enqueue_style\\|+.*wp_register_script\\|+.*wp_register_style" | grep "http\\|//" | grep -v "fonts.googleapis\\|fonts.gstatic" | head -5`
      );
      if (hasContent(cdnCheck)) {
        issues.push(`IMPORTANT: External CDN in enqueue — WP.org requires local assets:\n${cdnCheck.trim()}`);
      } else {
        passed.push("WP.org: assets are local (OK)");
      }

      // WP-4: Bundled WordPress libraries (must use WP versions)
      const bundledLibs = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=A --name-only | grep -iE "jquery\\.js|jquery\\.min\\.js|lodash\\.js|underscore\\.js|backbone\\.js|moment\\.js|react\\.js|react-dom\\.js" | head -5`
      );
      if (hasContent(bundledLibs)) {
        issues.push(`BLOCKER: Bundled WP-included library — must use wp_enqueue_script with WP handle:\n${bundledLibs.trim()}`);
      } else {
        passed.push("WP.org: no bundled WP libraries (OK)");
      }

      // WP-5: Direct DB queries without $wpdb (must use WP DB API)
      const directDb = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*mysqli_\\|+.*mysql_query\\|+.*PDO(" | head -5`
      );
      if (hasContent(directDb)) {
        issues.push(`BLOCKER: Direct MySQL/PDO — must use $wpdb:\n${directDb.trim()}`);
      } else {
        passed.push("WP.org: uses $wpdb API (OK)");
      }

      // WP-6: file_get_contents on remote URLs (should use wp_remote_get)
      const fileGetRemote = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*file_get_contents\\s*(" | grep "http\\|ftp\\|://" | head -5`
      );
      if (hasContent(fileGetRemote)) {
        issues.push(`IMPORTANT: file_get_contents on remote URL — use wp_remote_get:\n${fileGetRemote.trim()}`);
      } else {
        passed.push("WP.org: no remote file_get_contents (OK)");
      }

      // WP-7: Incorrect text domain (must match plugin slug)
      const wrongTextDomain = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*__\\s*(\\|+.*_e\\s*(\\|+.*esc_html__\\s*(\\|+.*esc_attr__\\s*(" | grep -v "'${safeName}'\\|'${safeName.replace(/-/g, "_")}'" | grep "'[a-z]" | head -5`
      );
      if (hasContent(wrongTextDomain)) {
        // Filter out common false positives (WP core text domains)
        const filtered = wrongTextDomain.split("\n").filter(l =>
          !l.includes("'default'") && !l.includes("'wordpress'")
        ).join("\n");
        if (filtered.trim()) {
          warnings.push(`Possible wrong text domain (expected '${safeName}'):\n${filtered.trim()}`);
        }
      }

      // WP-8: Version mismatch between plugin header and readme.txt
      const pluginHeader = shellExec(
        `cd ${esc(pPath)} && grep -m1 "Version:" ${safeName}.php 2>/dev/null || grep -m1 "Version:" ${safeName.replace(/-/g, "")}.php 2>/dev/null`
      );
      const readmeStable = shellExec(
        `cd ${esc(pPath)} && grep -m1 "Stable tag:" readme.txt 2>/dev/null`
      );
      if (pluginHeader && readmeStable) {
        const headerVer = pluginHeader.match(/Version:\s*([0-9.]+)/)?.[1];
        const readmeVer = readmeStable.match(/Stable tag:\s*([0-9.]+)/)?.[1];
        if (headerVer && readmeVer && headerVer !== readmeVer) {
          issues.push(`IMPORTANT: Version mismatch — plugin header: ${headerVer}, readme.txt: ${readmeVer}`);
        } else if (headerVer && readmeVer) {
          passed.push(`WP.org: version match ${headerVer} (OK)`);
        }
      }

      // WP-9: Missing index.php in truly new directories (skip dirs that exist in base branch)
      const newDirs = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=A --name-only | grep "/" | sed 's|/[^/]*$||' | sort -u`
      );
      if (hasContent(newDirs)) {
        const dirs = newDirs.trim().split("\n").filter(d => d.startsWith("app/") || d.startsWith("database/"));
        const missingIndex = [];
        for (const d of dirs) {
          const hasIndex = shellExec(`cd ${esc(pPath)} && test -f "${d}/index.php" && echo yes`);
          if (hasIndex === "yes") continue;
          const existsInBase = shellExec(`cd ${esc(pPath)} && git ls-tree --name-only ${base} -- "${d}/" 2>/dev/null | head -1`);
          if (hasContent(existsInBase)) continue;
          missingIndex.push(d);
        }
        if (missingIndex.length) {
          warnings.push(`New directories missing index.php:\n${missingIndex.join("\n")}`);
        }
      }

      // WP-10: Tracking/phone-home on activation without consent
      const activationRemote = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -B5 -A5 "register_activation_hook\\|activation" | grep "wp_remote_\\|file_get_contents.*http\\|curl_" | head -3`
      );
      if (hasContent(activationRemote)) {
        issues.push(`BLOCKER: Remote call on activation — WP.org prohibits phone-home without consent:\n${activationRemote.trim()}`);
      } else {
        passed.push("WP.org: no phone-home on activation (OK)");
      }

      // ── Extra pattern checks (learned from real PR review findings) ──

      // Check 11b: Static variable/property overwrite in methods (FP #253 pattern)
      const overwriteCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*this\\.[a-zA-Z]* = " | grep -v "constructor\\|init\\|setup\\|reset\\|default\\|null\\|undefined\\|false\\|true\\|0\\|\\[\\]\\|{}" | head -10`
      );
      if (hasContent(overwriteCheck)) {
        warnings.push(`Instance property reassignment — verify original value isn't needed later:\n${overwriteCheck.trim()}`);
      }

      // Check 11c: wp_remote_get/post without timeout (FPP #53 pattern)
      const remoteNoTimeout = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*wp_remote_get\\|+.*wp_remote_post" | grep -v "timeout" | head -5`
      );
      if (hasContent(remoteNoTimeout)) {
        warnings.push(`wp_remote_get/post without explicit timeout:\n${remoteNoTimeout.trim()}`);
      }

      // Check 11d: sslverify => false
      const sslCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*sslverify.*false" | head -5`
      );
      if (hasContent(sslCheck)) {
        issues.push(`IMPORTANT: SSL verification disabled:\n${sslCheck.trim()}`);
      } else {
        passed.push("SSL: no sslverify=false (OK)");
      }

      // Check 11e: maybe_unserialize on external/remote data
      const unserializeCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "+.*maybe_unserialize\\|+.*unserialize(" | head -5`
      );
      if (hasContent(unserializeCheck)) {
        warnings.push(`maybe_unserialize/unserialize usage — use json_decode for external data:\n${unserializeCheck.trim()}`);
      } else {
        passed.push("Serialization: no unsafe unserialize (OK)");
      }

      // Check 11f: Missing nonce on form handlers / AJAX
      const ajaxNoNonce = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -B10 "wp_send_json\\|wp_die\\|wp_redirect" | grep -c "verify_nonce\\|check_ajax_referer" 2>/dev/null`
      );
      const ajaxTotal = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -c "wp_send_json\\|wp_ajax_" 2>/dev/null`
      );
      if (ajaxTotal && parseInt(ajaxTotal) > 0 && (!ajaxNoNonce || parseInt(ajaxNoNonce) === 0)) {
        warnings.push(`AJAX/form handlers found but no nonce verification nearby. Verify nonce is checked.`);
      }

      // Check 11g: Container queries without @media fallback (FP #254 pattern)
      const containerQuery = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.scss" "*.css" | grep -n "+.*@container" | head -5`
      );
      if (hasContent(containerQuery)) {
        warnings.push(`@container queries detected — older browsers have no support. Check if @media fallback exists.`);
      }

      // Check 11h: Autoloader / composer classmap consistency
      const newPhpClasses = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} --diff-filter=A --name-only -- "app/*.php" | grep -v index.php`
      );
      if (hasContent(newPhpClasses)) {
        const composerAutoload = shellExec(`cd ${esc(pPath)} && cat composer.json 2>/dev/null | grep -c "classmap\\|psr-4"`);
        if (composerAutoload && parseInt(composerAutoload) > 0) {
          const newClasses = newPhpClasses.trim().split("\n");
          const notInAutoload = [];
          for (const f of newClasses) {
            const className = f.split("/").pop().replace(".php", "");
            const inAutoload = shellExec(`cd ${esc(pPath)} && grep -r "${className}" vendor/composer/autoload_classmap.php 2>/dev/null | head -1`);
            if (!hasContent(inAutoload)) notInAutoload.push(f);
          }
          if (notInAutoload.length) {
            issues.push(`IMPORTANT: New PHP classes not in autoloader (run composer dump-autoload):\n${notInAutoload.join("\n")}`);
          } else {
            passed.push("Autoloader: new classes registered (OK)");
          }
        }
      }

      // Check 11i: Removed/changed CSS classes used in JS (UI breakage)
      const removedCssClasses = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.scss" "*.css" | grep "^-.*\\." | grep -oP "\\.[a-z][a-z0-9-_]+" | sort -u | head -20`
      );
      if (hasContent(removedCssClasses)) {
        const classes = removedCssClasses.trim().split("\n").map(c => c.replace(".", ""));
        const jsRefs = [];
        for (const cls of classes.slice(0, 10)) {
          const found = shellExec(`cd ${esc(pPath)} && grep -rn "${cls}" resources/ --include="*.js" --include="*.jsx" --include="*.vue" | head -2`);
          if (hasContent(found)) jsRefs.push(`"${cls}" used in JS:\n${found.trim()}`);
        }
        if (jsRefs.length) {
          warnings.push(`Removed/changed CSS classes still referenced in JS:\n${jsRefs.join("\n")}`);
        }
      }

      // Check 11j: PHP regex validation — test new/changed preg_match/preg_replace patterns
      const regexLines = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep "^+.*preg_match\\|^+.*preg_replace\\|^+.*preg_match_all" | grep -v "^+++" | head -20`
      );
      if (hasContent(regexLines)) {
        const lines = regexLines.trim().split("\n");
        const regexIssues = [];
        for (const line of lines) {
          // Extract the regex pattern — handle escaped quotes inside patterns (e.g. ["\']?)
          const patternMatch = line.match(/(?:preg_match(?:_all)?|preg_replace(?:_callback)?)\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1/);
          if (!patternMatch) continue;

          const fullPattern = patternMatch[2];

          // Write to temp file and test — avoids shell escaping issues with quotes/backslashes
          const tmpFile = `/tmp/fluent_regex_test_${Date.now()}.php`;
          shellExec(`cat > ${tmpFile} << 'PHPEOF'\n<?php echo @preg_match('${fullPattern}', '') === false ? 'INVALID' : 'OK';\nPHPEOF`);
          const compileTest = shellExec(`php ${tmpFile} 2>&1`);
          shellExec(`rm -f ${tmpFile}`);

          if (compileTest.includes("INVALID") || compileTest.includes("Warning") || compileTest.includes("Error")) {
            regexIssues.push(`BROKEN regex: \`${fullPattern}\`\nphp says: ${compileTest.trim()}`);
          }
        }

        if (regexIssues.length) {
          for (const issue of regexIssues) {
            issues.push(`IMPORTANT: Regex issue:\n${issue}`);
          }
        } else {
          passed.push("Regex: all new patterns compile and match test inputs (OK)");
        }
      }

      // ═══════════════════════════════════════════
      // PART 1D: CODE QUALITY CHECKS
      // ═══════════════════════════════════════════

      // Check 12a: PHP 8.0+ syntax in PHP 7.4 codebase
      // Check each pattern separately to avoid false positives
      const php80Patterns = [
        { pattern: "\\?->", label: "nullsafe operator ?->" },
        { pattern: "\\bmatch\\s*\\(", label: "match() expression" },
        { pattern: "#\\[\\w", label: "PHP 8 attribute #[...]" },
        { pattern: "\\benum\\s+[A-Z]\\w+", label: "enum declaration" },
        { pattern: "\\breadonly\\s+(public|protected|private)", label: "readonly property" },
        { pattern: "\\bFiber::", label: "Fiber usage" },
        { pattern: "function\\s+\\w+\\s*\\([^)]*\\)\\s*:\\s*\\w+\\|\\w+", label: "union return type" },
        { pattern: "(public|protected|private)\\s+\\w+\\|\\w+\\s+\\$", label: "union typed property" },
      ];
      const php80Issues = [];
      for (const { pattern, label } of php80Patterns) {
        const result = shellExec(
          `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -n "^+" | grep -v "^+++" | grep -E "${pattern}" | head -3`
        );
        if (hasContent(result)) {
          php80Issues.push(`${label}:\n${result.trim()}`);
        }
      }
      const php80Syntax = php80Issues.length ? php80Issues.join("\n") : "";
      if (hasContent(php80Syntax)) {
        issues.push(`IMPORTANT: PHP 8.0+ syntax detected — Fluent plugins require PHP 7.4:\n${php80Syntax.trim()}`);
      } else {
        passed.push("PHP compat: no 8.0+ syntax (OK)");
      }

      // Check 12b: Deprecated WordPress functions
      const deprecatedWpFuncs = [
        "get_bloginfo\\s*\\(\\s*['\"]url['\"]",
        "get_bloginfo\\s*\\(\\s*['\"]home['\"]",
        "get_bloginfo\\s*\\(\\s*['\"]siteurl['\"]",
        "\\$wpdb->escape\\s*\\(",
        "get_userdatabylogin\\s*\\(",
        "get_user_by_email\\s*\\(",
        "wp_setcookie\\s*\\(",
        "get_settings\\s*\\(\\s*['\"]",
        "\\bmysql_",
        "is_taxonomy\\s*\\(",
        "is_term\\s*\\(",
        "get_catname\\s*\\(",
        "wpdb->prepare\\s*\\(\\s*['\"][^'\"]*%[sd]",
      ];
      const deprecatedCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.php" | grep -n "^+" | grep -v "^+++" | grep -iE "${deprecatedWpFuncs.join("|")}" | head -10`
      );
      if (hasContent(deprecatedCheck)) {
        warnings.push(`Deprecated WordPress function usage:\n${deprecatedCheck.trim()}`);
      } else {
        passed.push("WP deprecated: none found (OK)");
      }

      // Check 12c: console.log left in production JS/Vue
      const consoleLogCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} -- "*.js" "*.jsx" "*.vue" | grep -n "^+.*console\\.log\\s*(" | grep -v "^+++" | grep -v "error_log\\|// console\\|test\\|spec\\|debug" | head -10`
      );
      if (hasContent(consoleLogCheck)) {
        warnings.push(`console.log() left in production code:\n${consoleLogCheck.trim()}`);
      } else {
        passed.push("console.log: none in production (OK)");
      }

      // Check 12d: Hardcoded dev/staging URLs
      const hardcodedUrls = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "^+" | grep -v "^+++" | grep -iE "localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|staging\\.|dev\\.|192\\.168\\.|10\\.0\\." | grep -v "//.*comment\\|localhost.*example\\|test\\|spec\\|mock\\|phpunit\\|@param\\|@return\\|doc" | head -10`
      );
      if (hasContent(hardcodedUrls)) {
        issues.push(`IMPORTANT: Hardcoded dev/staging URL — will ship to production:\n${hardcodedUrls.trim()}`);
      } else {
        passed.push("Hardcoded URLs: no localhost/staging (OK)");
      }

      // ═══════════════════════════════════════════
      // PART 2: BREAKING-SCOPE ANALYSIS
      // ═══════════════════════════════════════════

      const breakingIssues = [];

      // Check 11: Deleted/removed PHP functions — are they called anywhere?
      const removedFunctions = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep "^-.*function " | grep -v "^---" | sed 's/^-[[:space:]]*//' | grep -oP "function\\s+\\K[a-zA-Z_]+" | sort -u`
      );
      if (hasContent(removedFunctions)) {
        const funcs = removedFunctions.trim().split("\n");
        for (const func of funcs) {
          // Check if function still exists (renamed/moved, not deleted)
          const stillExists = shellExec(`cd ${esc(pPath)} && git diff ${diffRange} | grep "^+.*function ${func}" | head -1`);
          if (hasContent(stillExists)) continue; // renamed/moved, not deleted

          // Search in own plugin
          const selfCallers = shellExec(
            `cd ${esc(pPath)} && grep -rn "${func}" app/ boot/ config/ --include="*.php" | grep -v "function ${func}" | head -5`
          );

          // Search in companion plugins
          let companionCallers = "";
          for (const comp of companions) {
            const cPath = `${pluginsDir}/${comp}`;
            const found = shellExec(`grep -rn "${func}" ${esc(cPath)}/app/ --include="*.php" 2>/dev/null | head -5`);
            if (hasContent(found)) companionCallers += `\n[${comp}] ${found.trim()}`;
          }

          if (hasContent(selfCallers) || hasContent(companionCallers)) {
            const callers = [selfCallers, companionCallers].filter(s => hasContent(s)).join("\n");
            breakingIssues.push(`BREAKING: Removed function "${func}" still has callers:\n${callers.trim()}`);
          }
        }
      }

      // Check 12: Deleted files — are they referenced anywhere?
      for (const delFile of deletedList) {
        if (delFile.includes("index.php") || delFile.endsWith(".md")) continue;

        // Extract class name from deleted PHP files
        if (delFile.endsWith(".php")) {
          const className = delFile.split("/").pop().replace(".php", "");
          // Search own plugin
          const selfRefs = shellExec(
            `cd ${esc(pPath)} && grep -rn "${className}" app/ boot/ config/ --include="*.php" | grep -v "${delFile}" | head -5`
          );
          // Search companions
          let compRefs = "";
          for (const comp of companions) {
            const cPath = `${pluginsDir}/${comp}`;
            const found = shellExec(`grep -rn "${className}" ${esc(cPath)}/app/ --include="*.php" 2>/dev/null | head -5`);
            if (hasContent(found)) compRefs += `\n[${comp}] ${found.trim()}`;
          }
          if (hasContent(selfRefs) || hasContent(compRefs)) {
            const refs = [selfRefs, compRefs].filter(s => hasContent(s)).join("\n");
            breakingIssues.push(`BREAKING: Deleted "${delFile}" — class "${className}" still referenced:\n${refs.trim()}`);
          }
        }

        // Check JS/Vue/JSX imports
        if (delFile.match(/\.(js|jsx|vue|scss)$/)) {
          const baseName = delFile.split("/").pop().replace(/\.\w+$/, "");
          const selfRefs = shellExec(
            `cd ${esc(pPath)} && grep -rn "${baseName}" resources/ --include="*.js" --include="*.jsx" --include="*.vue" --include="*.scss" | grep -v "${delFile}" | head -5`
          );
          if (hasContent(selfRefs)) {
            breakingIssues.push(`BREAKING: Deleted "${delFile}" — "${baseName}" still imported:\n${selfRefs.trim()}`);
          }
        }
      }

      // Check 13: Removed hooks/filters — are companions listening?
      const removedHooks = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep "^-.*do_action\\|^-.*apply_filters" | grep -v "^---" | grep -oP "(do_action|apply_filters)\\s*\\(\\s*['\"]\\K[^'\"]+" | sort -u`
      );
      if (hasContent(removedHooks)) {
        const hooks = removedHooks.trim().split("\n");
        for (const hook of hooks) {
          // Check if hook still fired elsewhere (moved, not removed)
          const stillFired = shellExec(
            `cd ${esc(pPath)} && grep -rn "${hook}" app/ --include="*.php" | head -1`
          );
          if (hasContent(stillFired)) continue;

          // Check companions for listeners
          let listeners = "";
          for (const comp of companions) {
            const cPath = `${pluginsDir}/${comp}`;
            const found = shellExec(`grep -rn "${hook}" ${esc(cPath)}/app/ --include="*.php" 2>/dev/null | head -5`);
            if (hasContent(found)) listeners += `\n[${comp}] ${found.trim()}`;
          }
          // Check own plugin too
          const selfListeners = shellExec(
            `cd ${esc(pPath)} && grep -rn "addAction.*${hook}\\|addFilter.*${hook}\\|add_action.*${hook}\\|add_filter.*${hook}" app/ --include="*.php" | head -5`
          );
          if (hasContent(selfListeners)) listeners += `\n[${safeName}] ${selfListeners.trim()}`;

          if (hasContent(listeners)) {
            breakingIssues.push(`BREAKING: Removed hook "${hook}" — still has listeners:\n${listeners.trim()}`);
          }
        }
      }

      // Check 14: Changed method signatures (added/removed params)
      const changedSignatures = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep "^[+-].*function " | grep -v "^[+-][+-][+-]" | head -20`
      );
      if (hasContent(changedSignatures)) {
        const lines = changedSignatures.trim().split("\n");
        const removed = lines.filter(l => l.startsWith("-")).map(l => l.replace(/^-\s*/, ""));
        const added = lines.filter(l => l.startsWith("+")).map(l => l.replace(/^\+\s*/, ""));

        for (const rem of removed) {
          const funcName = rem.match(/function\s+(\w+)/)?.[1];
          if (!funcName) continue;
          const addedVersion = added.find(a => a.includes(`function ${funcName}`));
          if (!addedVersion) continue; // fully removed, handled by check 11

          // Compare param count
          const remParams = (rem.match(/\(([^)]*)\)/)?.[1] || "").split(",").filter(Boolean).length;
          const addParams = (addedVersion.match(/\(([^)]*)\)/)?.[1] || "").split(",").filter(Boolean).length;
          if (remParams !== addParams) {
            warnings.push(`Signature change: "${funcName}" params ${remParams} → ${addParams}. Check all callers.`);
          }
        }
      }

      // Check 15: Changed REST API response structure
      const responseChange = shellExec(
        `cd ${esc(pPath)} && git diff ${diffRange} | grep -n "^[+-].*sendSuccess\\|^[+-].*sendError\\|^[+-].*wp_send_json" | grep -v "^[+-][+-][+-]" | head -10`
      );
      if (hasContent(responseChange)) {
        warnings.push(`REST API response changes detected — verify frontend handles new format:\n${responseChange.trim()}`);
      }

      // Add breaking issues to main issues list
      for (const bi of breakingIssues) {
        issues.push(bi);
      }

      // ═══════════════════════════════════════════
      // PART 3: LIVE DB VERIFICATION (optional)
      // ═══════════════════════════════════════════

      let liveResults = "";
      if (verify_live) {
        const liveChecks = [];

        // Check DB tables relevant to changes
        if (diffContent.includes("flp_visits") || diffContent.includes("Visit::")) {
          const indexes = dbQuerySafe(`SHOW INDEX FROM ${t("flp_visits")}`);
          liveChecks.push(`=== flp_visits indexes ===\n${indexes}`);
        }
        if (diffContent.includes("flp_email_collections") || diffContent.includes("EmailCollection")) {
          const count = dbQuerySafe(`SELECT COUNT(*) as cnt FROM ${t("flp_email_collections")}`);
          liveChecks.push(`=== Email collections ===\n${count}`);
        }
        if (diffContent.includes("fluentform_submissions")) {
          const count = dbQuerySafe(`SELECT COUNT(*) as cnt FROM ${t("fluentform_submissions")}`);
          liveChecks.push(`=== Form submissions ===\n${count}`);
        }
        if (diffContent.includes("SettingsService") || diffContent.includes("getSettings")) {
          const settings = dbQuerySafe(`SELECT option_name FROM ${t("options")} WHERE option_name LIKE 'fluent_player%' OR option_name LIKE 'fluentform%' ORDER BY option_name`);
          liveChecks.push(`=== Relevant options ===\n${settings}`);
        }

        const pluginVersion = shellExec(`cd ${esc(pPath)} && grep "Version:" ${safeName}.php 2>/dev/null || grep "Version:" ${safeName.replace(/-/g, "")}.php 2>/dev/null | head -1`);
        liveChecks.push(`=== Plugin version ===\n${pluginVersion || "Could not read"}`);

        if (liveChecks.length) {
          liveResults = "\n\n── LIVE SITE VERIFICATION ──\n" + liveChecks.join("\n\n");
        }
      }

      // ═══════════════════════════════════════════
      // SCORE PREDICTION
      // ═══════════════════════════════════════════

      const baseline = loadBaseline(effectiveBaselinePath);
      const suppressedIssues = effectiveApplyBaseline ? suppressByBaseline(issues, "issue", baseline.fingerprints) : { active: issues, suppressed: [] };
      const suppressedWarnings = effectiveApplyBaseline ? suppressByBaseline(warnings, "warning", baseline.fingerprints) : { active: warnings, suppressed: [] };
      const baselineIssues = suppressedIssues.active;
      const baselineWarnings = suppressedWarnings.active;

      const verification = effectiveVerificationPass
        ? runVerificationPass({ issues: baselineIssues, warnings: baselineWarnings, pPath, diffRange, safeName })
        : {
          enabled: false,
          confirmedIssues: [...baselineIssues],
          confirmedWarnings: [...baselineWarnings],
          downgradedWarnings: [],
          manualVerification: [],
          rejectedIssues: [],
          rejectedWarnings: [],
        };
      const scoredIssues = verification.confirmedIssues;
      const scoredWarnings = [...verification.confirmedWarnings, ...verification.downgradedWarnings];

      const breakingCount = scoredIssues.filter(i => i.startsWith("BREAKING")).length;
      const criticalCount = scoredIssues.filter(i => i.startsWith("BLOCKER")).length;
      const importantCount = scoredIssues.filter(i => i.startsWith("IMPORTANT")).length;
      const warningCount = scoredWarnings.length;

      let predictedScore;
      let mergeStance;
      if (breakingCount >= 2 || criticalCount > 0) {
        predictedScore = 2;
        mergeStance = "REQUEST CHANGES — breaking changes or critical blockers";
      } else if (breakingCount === 1 || importantCount >= 2) {
        predictedScore = 2;
        mergeStance = "REQUEST CHANGES — breaking scope or multiple important issues";
      } else if (importantCount === 1) {
        predictedScore = 3;
        mergeStance = "REQUEST CHANGES — one important issue";
      } else if (warningCount >= 2) {
        predictedScore = 3;
        mergeStance = "APPROVE with warnings";
      } else if (warningCount === 1) {
        predictedScore = 4;
        mergeStance = "APPROVE — one minor note";
      } else if (fileCount <= 3) {
        predictedScore = 5;
        mergeStance = "APPROVE — small, clean change";
      } else {
        predictedScore = 4;
        mergeStance = "APPROVE — no issues found";
      }
      const gate = evaluateCiGate({
        enabled: effectiveCiMode,
        failOn: effectiveFailOn,
        maxScore: effectiveMaxScore,
        score: predictedScore,
        counts: {
          blocker: criticalCount + breakingCount,
          important: importantCount,
          warning: warningCount,
        },
      });
      const generatedBaselineFingerprints = collectBaselineFingerprints({
        issues,
        warnings,
        include: effectiveBaselineInclude,
      });
      let baselineWrite = { attempted: false, wrote: false, path: effectiveBaselinePath, count: generatedBaselineFingerprints.length };
      if (effectiveBaselineAction === "write") {
        if (!confirm) {
          return err(`baseline_action=write requires confirm=true`);
        }
        const merged = [...new Set([...baseline.fingerprints, ...generatedBaselineFingerprints])].sort();
        writeBaselineFile(effectiveBaselinePath, merged);
        baselineWrite = { attempted: true, wrote: true, path: effectiveBaselinePath, count: merged.length };
      } else if (effectiveBaselineAction === "preview") {
        baselineWrite = { attempted: true, wrote: false, path: effectiveBaselinePath, count: generatedBaselineFingerprints.length };
      }

      // ═══════════════════════════════════════════
      // BUILD REPORT
      // ═══════════════════════════════════════════

      const report = [];
      report.push(`# Pre-Review: ${safeName}`);
      report.push(`Branch: ${diffLabel} | Files: ${fileCount} | Scope: ${effectiveScopeMode} | Related plugins: ${companions.length ? companions.join(", ") : "none"}`);
      report.push(`\n## Suggested Score: ${predictedScore}/5`);
      report.push(`Merge stance: ${mergeStance}`);
      if (effectiveApplyBaseline) {
        report.push(`Baseline: ${effectiveBaselinePath} | Suppressed issues: ${suppressedIssues.suppressed.length} | Suppressed warnings: ${suppressedWarnings.suppressed.length}`);
      }
      if (effectiveBaselineAction !== "none") {
        report.push(`Baseline action: ${effectiveBaselineAction} | include: ${effectiveBaselineInclude} | generated fingerprints: ${generatedBaselineFingerprints.length}`);
        if (baselineWrite.wrote) {
          report.push(`Baseline updated: ${baselineWrite.path} (total fingerprints: ${baselineWrite.count})`);
        }
      }
      if (gate.enabled) {
        report.push(`\n## CI Gate`);
        report.push(`Status: ${gate.passed ? "PASS" : "FAIL"} | Exit code: ${gate.exit_code}`);
        report.push(`Thresholds: fail_on=${effectiveFailOn}, max_score=${effectiveMaxScore ?? "none"}`);
        if (gate.reasons.length) {
          report.push(`Reasons:`);
          gate.reasons.forEach((reason, i) => report.push(`${i + 1}. ${reason}`));
        }
      }

      if (scoredIssues.length) {
        report.push(`\n## Issues (${scoredIssues.length})`);
        scoredIssues.forEach((iss, i) => report.push(`\n### ${i + 1}. ${iss}`));
      }

      if (scoredWarnings.length) {
        report.push(`\n## Warnings (${scoredWarnings.length})`);
        scoredWarnings.forEach((w, i) => report.push(`\n${i + 1}. ${w}`));
      }

      if (verification.enabled) {
        report.push(`\n## Verification Pass`);
        report.push(`Confirmed issues: ${verification.confirmedIssues.length}`);
        report.push(`Confirmed warnings: ${verification.confirmedWarnings.length}`);
        report.push(`Downgraded to warnings: ${verification.downgradedWarnings.length}`);
        report.push(`Needs manual verification: ${verification.manualVerification.length}`);
        report.push(`Rejected issues: ${verification.rejectedIssues.length}`);
        report.push(`Rejected warnings: ${verification.rejectedWarnings.length}`);
        if (verification.manualVerification.length) {
          report.push(`\n### Needs Manual Verification`);
          verification.manualVerification.forEach((entry, i) => report.push(`${i + 1}. ${entry}`));
        }
      }

      if (passed.length) {
        report.push(`\n## Passed (${passed.length})`);
        passed.forEach(p => report.push(`- ${p}`));
      }

      report.push(`\n## Diff Summary\n${diffStat}`);

      if (liveResults) report.push(liveResults);

      if (effectiveFormat === "json") {
        if (effectiveCompactCi) {
          const compactPayload = {
            plugin: safeName,
            base,
            score: predictedScore,
            merge_stance: mergeStance,
            gate: {
              passed: gate.passed,
              exit_code: gate.exit_code,
              reasons: gate.reasons,
              thresholds: gate.thresholds,
              counts: gate.counts,
            },
            baseline: {
              action: effectiveBaselineAction,
              include: effectiveBaselineInclude,
              generated_count: generatedBaselineFingerprints.length,
              write: baselineWrite,
            },
          };
          if (effectiveBaselineAction === "preview") {
            compactPayload.baseline.generated_fingerprints = generatedBaselineFingerprints;
          }
          return ok(JSON.stringify(compactPayload, null, 2));
        }
        const payload = {
          plugin: safeName,
          base,
          diff_label: diffLabel,
          file_count: fileCount,
          scope_mode: effectiveScopeMode,
          related_plugins: companions,
          suggested_score: predictedScore,
          merge_stance: mergeStance,
          issues: normalizeFindings(scoredIssues, "issue"),
          warnings: normalizeFindings(scoredWarnings, "warning"),
          verification: {
            enabled: verification.enabled,
            confirmed_issues: verification.confirmedIssues.length,
            confirmed_warnings: verification.confirmedWarnings.length,
            downgraded_to_warnings: verification.downgradedWarnings.length,
            needs_manual_verification: verification.manualVerification,
            rejected_issues: verification.rejectedIssues,
            rejected_warnings: verification.rejectedWarnings,
            details: verification.details,
          },
          passed,
          diff_summary: diffStat,
          verify_live,
          include_uncommitted,
          verification_pass: effectiveVerificationPass,
          ci_mode: effectiveCiMode,
          fail_on: effectiveFailOn,
          max_score: effectiveMaxScore,
          compact_ci: effectiveCompactCi,
          apply_baseline: effectiveApplyBaseline,
          baseline_path: effectiveBaselinePath,
          baseline_loaded: baseline.loaded,
          suppressed: {
            issues: suppressedIssues.suppressed,
            warnings: suppressedWarnings.suppressed,
          },
          baseline: {
            action: effectiveBaselineAction,
            include: effectiveBaselineInclude,
            generated_count: generatedBaselineFingerprints.length,
            write: baselineWrite,
          },
          gate,
        };
        if (effectiveBaselineAction === "preview") {
          payload.baseline.generated_fingerprints = generatedBaselineFingerprints;
        }
        return ok(JSON.stringify(payload, null, 2));
      }

  return ok(report.join("\n"));
}

function esc(val) {
  return "'" + String(val).replace(/'/g, "'\\''") + "'";
}

function hasContent(str) {
  return str && str.trim() && !str.startsWith("Error");
}

function loadPreReviewConfig(pluginRootPath) {
  const cfgPath = `${pluginRootPath}/.fluent-pre-review.json`;
  if (!existsSync(cfgPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, "utf-8"));
    const safe = parsed && typeof parsed === "object" ? parsed : {};
    return {
      scope_mode: SCOPE_MODES.includes(safe.scope_mode) ? safe.scope_mode : undefined,
      format: OUTPUT_FORMATS.includes(safe.format) ? safe.format : undefined,
      extra_companions: Array.isArray(safe.extra_companions) ? safe.extra_companions.map(safeIdentifier).filter(Boolean) : [],
      exclude_plugins: Array.isArray(safe.exclude_plugins) ? safe.exclude_plugins.map(safeIdentifier).filter(Boolean) : [],
      verification_pass: typeof safe.verification_pass === "boolean" ? safe.verification_pass : undefined,
      ci_mode: typeof safe.ci_mode === "boolean" ? safe.ci_mode : undefined,
      fail_on: FAIL_ON_MODES.includes(safe.fail_on) ? safe.fail_on : undefined,
      max_score: Number.isInteger(safe.max_score) && safe.max_score >= 1 && safe.max_score <= 5 ? safe.max_score : undefined,
      compact_ci: typeof safe.compact_ci === "boolean" ? safe.compact_ci : undefined,
      apply_baseline: typeof safe.apply_baseline === "boolean" ? safe.apply_baseline : undefined,
      baseline_path: typeof safe.baseline_path === "string" && safe.baseline_path.trim() ? safe.baseline_path.trim() : undefined,
      baseline_action: BASELINE_ACTIONS.includes(safe.baseline_action) ? safe.baseline_action : undefined,
      baseline_include: BASELINE_INCLUDES.includes(safe.baseline_include) ? safe.baseline_include : undefined,
    };
  } catch {
    return {};
  }
}

function listPluginDirs(pluginsDir) {
  try {
    return readdirSync(pluginsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => safeIdentifier(entry.name))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function resolveReviewPlugins({ scopeMode, plugin, pluginsDir, diffContent, config }) {
  const allPlugins = listPluginDirs(pluginsDir);
  const exists = (slug) => allPlugins.includes(slug);
  const baseCompanions = (PLUGIN_COMPANIONS[plugin] || []).filter(exists);
  const extraCompanions = (config.extra_companions || []).filter(exists);
  const excludes = new Set(config.exclude_plugins || []);
  let resolved = [];

  if (scopeMode === "plugin_only") {
    resolved = [];
  } else if (scopeMode === "companions") {
    resolved = [...baseCompanions, ...extraCompanions];
  } else if (scopeMode === "all_plugins_dir") {
    resolved = allPlugins.filter((name) => name !== plugin);
  } else {
    // auto: companions + plugins referenced in changed diff content
    const detected = [];
    for (const candidate of allPlugins) {
      if (candidate === plugin) continue;
      if (diffContent.includes(candidate) || diffContent.includes(candidate.replace(/-/g, "_"))) {
        detected.push(candidate);
      }
    }
    resolved = [...baseCompanions, ...extraCompanions, ...detected];
  }

  return [...new Set(resolved)].filter((name) => name !== plugin && !excludes.has(name));
}

function normalizeFindings(items, type) {
  return items.map((text, index) => {
    const severity = text.startsWith("BLOCKER:")
      ? "blocker"
      : text.startsWith("BREAKING:")
        ? "breaking"
        : text.startsWith("IMPORTANT:")
          ? "important"
          : type === "warning" ? "warning" : "info";
    const fp = getFindingFingerprint(text, type);
    return {
      id: `${type}-${index + 1}`,
      severity,
      text,
      fingerprint: fp,
    };
  });
}

async function getReviewSnapshotFingerprints({ plugin, include, base, include_uncommitted, scope_mode, verification_pass }) {
  const result = await executePreReview({
    plugin,
    base,
    verify_live: false,
    include_uncommitted,
    scope_mode,
    format: "json",
    verification_pass,
    ci_mode: false,
    fail_on: "none",
    max_score: null,
    compact_ci: false,
    apply_baseline: false,
    baseline_path: "",
    baseline_action: "none",
    baseline_include: "all",
    confirm: false,
  });
  if (result?.isError) {
    return { error: result?.content?.[0]?.text || "Unable to generate review snapshot" };
  }

  const text = result?.content?.[0]?.text || "";
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "Review snapshot did not return JSON output" };
  }

  const issueFps = Array.isArray(parsed?.issues) ? parsed.issues.map((x) => x?.fingerprint).filter(Boolean) : [];
  const warningFps = Array.isArray(parsed?.warnings) ? parsed.warnings.map((x) => x?.fingerprint).filter(Boolean) : [];
  const fingerprints = collectBaselineFingerprints({
    issues: include === "all" || include === "issues" ? issueFps : [],
    warnings: include === "all" || include === "warnings" ? warningFps : [],
    include: "all",
  });
  return { fingerprints };
}

function runVerificationPass({ issues, warnings, pPath, diffRange, safeName }) {
  const uncertainPatterns = [
    /no nonce verification nearby/i,
    /\bverify\b/i,
    /\bmay need\b/i,
    /detected.*check/i,
    /\bpossible\b/i,
  ];

  const isUncertain = (text) => uncertainPatterns.some((pattern) => pattern.test(text));
  const confirmedIssues = [];
  const confirmedWarnings = [];
  const downgradedWarnings = [];
  const manualVerification = [];
  const rejectedIssues = [];
  const rejectedWarnings = [];
  const details = [];

  const runDiffCheck = (cmd) => shellExec(`cd ${esc(pPath)} && ${cmd} 2>/dev/null`);
  const redirectCheckOutput = () => runDiffCheck(`git diff ${diffRange} --unified=5 | grep -A2 "wp_redirect\\|wp_safe_redirect" | grep -v "exit\\|die\\|return" | head -10`);
  const orderByCheckOutput = () => runDiffCheck(`git diff ${diffRange} | grep -n "+.*orderBy(" | grep -v "allowedOrderBy\\|in_array\\|allowed_" | head -10`);
  const superglobalCheckOutput = () => runDiffCheck(`git diff ${diffRange} | grep -n "+.*\\$_GET\\|+.*\\$_POST\\|+.*\\$_REQUEST\\|+.*\\$_SERVER" | grep -v "sanitize_\\|wp_unslash\\|intval\\|absint\\|isset\\|empty" | head -10`);
  const ajaxWithoutNonceCheckOutput = () => {
    const ajaxTotal = runDiffCheck(`git diff ${diffRange} | grep -c "wp_send_json\\|wp_ajax_"`);
    const nonceTotal = runDiffCheck(`git diff ${diffRange} | grep -c "check_ajax_referer\\|wp_verify_nonce\\|verify_nonce"`);
    const a = parseInt(ajaxTotal || "0", 10) || 0;
    const n = parseInt(nonceTotal || "0", 10) || 0;
    if (a > 0 && n === 0) {
      return `ajax_handlers=${a}, nonce_checks=${n}`;
    }
    return "";
  };
  const wrongTextDomainCheckOutput = () => {
    const wrongTextDomain = runDiffCheck(`git diff ${diffRange} | grep -n "+.*__\\s*(\\|+.*_e\\s*(\\|+.*esc_html__\\s*(\\|+.*esc_attr__\\s*(" | grep -v "'${safeName}'\\|'${safeName.replace(/-/g, "_")}'" | grep "'[a-z]" | head -5`);
    if (!hasContent(wrongTextDomain)) return "";
    const filtered = wrongTextDomain.split("\n").filter(l =>
      !l.includes("'default'") && !l.includes("'wordpress'")
    ).join("\n");
    return filtered.trim();
  };

  const addDetail = (entry) => {
    details.push({
      ...entry,
      evidence_lines: entry.evidence_lines || [],
    });
  };

  for (const issue of issues) {
    const blockerOrBreaking = issue.startsWith("BLOCKER:") || issue.startsWith("BREAKING:");
    if (blockerOrBreaking) {
      confirmedIssues.push(issue);
      addDetail({
        type: "issue",
        finding: issue,
        status: "confirmed",
        reason: "High-severity finding retained by policy",
      });
      continue;
    }
    if (issue.includes("wp_redirect() without exit/die")) {
      const evidence = redirectCheckOutput();
      if (hasContent(evidence)) {
        confirmedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "confirmed",
          reason: "Re-check found redirect without termination",
          evidence_lines: evidence.split("\n").filter(Boolean),
        });
      } else {
        rejectedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "rejected",
          reason: "Re-check did not find redirect termination issue",
        });
      }
      continue;
    }
    if (issue.includes("orderBy() without allowlist")) {
      const evidence = orderByCheckOutput();
      if (hasContent(evidence)) {
        confirmedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "confirmed",
          reason: "Re-check found orderBy additions without allowlist",
          evidence_lines: evidence.split("\n").filter(Boolean),
        });
      } else {
        rejectedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "rejected",
          reason: "Re-check did not find unsafe orderBy additions",
        });
      }
      continue;
    }
    if (issue.includes("Unsanitized superglobal")) {
      const evidence = superglobalCheckOutput();
      if (hasContent(evidence)) {
        confirmedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "confirmed",
          reason: "Re-check found unsanitized superglobal usage in added lines",
          evidence_lines: evidence.split("\n").filter(Boolean),
        });
      } else {
        rejectedIssues.push(issue);
        addDetail({
          type: "issue",
          finding: issue,
          status: "rejected",
          reason: "Re-check did not find unsanitized superglobal usage",
        });
      }
      continue;
    }
    if (isUncertain(issue)) {
      manualVerification.push(issue);
      downgradedWarnings.push(`Needs manual verification (downgraded): ${issue}`);
      addDetail({
        type: "issue",
        finding: issue,
        status: "downgraded",
        reason: "Uncertain heuristic finding downgraded for manual verification",
      });
      continue;
    }
    confirmedIssues.push(issue);
    addDetail({
      type: "issue",
      finding: issue,
      status: "confirmed",
      reason: "No contradictory evidence from verification pass",
    });
  }

  for (const warning of warnings) {
    if (warning.includes("AJAX/form handlers found but no nonce verification nearby")) {
      const evidence = ajaxWithoutNonceCheckOutput();
      if (hasContent(evidence)) {
        confirmedWarnings.push(warning);
        manualVerification.push(warning);
        addDetail({
          type: "warning",
          finding: warning,
          status: "confirmed",
          reason: "Re-check indicates AJAX handlers added without nonce check additions",
          evidence_lines: [evidence],
        });
      } else {
        rejectedWarnings.push(warning);
        addDetail({
          type: "warning",
          finding: warning,
          status: "rejected",
          reason: "Re-check found nonce validations or no AJAX handler additions",
        });
      }
      continue;
    }
    if (warning.includes("Possible wrong text domain")) {
      const evidence = wrongTextDomainCheckOutput();
      if (hasContent(evidence)) {
        confirmedWarnings.push(warning);
        addDetail({
          type: "warning",
          finding: warning,
          status: "confirmed",
          reason: "Re-check found probable non-plugin text domain",
          evidence_lines: evidence.split("\n").filter(Boolean),
        });
      } else {
        rejectedWarnings.push(warning);
        addDetail({
          type: "warning",
          finding: warning,
          status: "rejected",
          reason: "Re-check did not find actionable text-domain mismatch",
        });
      }
      continue;
    }
    if (isUncertain(warning)) {
      manualVerification.push(warning);
      confirmedWarnings.push(warning);
      addDetail({
        type: "warning",
        finding: warning,
        status: "manual_verification",
        reason: "Warning retained but marked as uncertain",
      });
      continue;
    }
    confirmedWarnings.push(warning);
    addDetail({
      type: "warning",
      finding: warning,
      status: "confirmed",
      reason: "No contradictory evidence from verification pass",
    });
  }

  return {
    enabled: true,
    confirmedIssues,
    confirmedWarnings,
    downgradedWarnings,
    manualVerification,
    rejectedIssues,
    rejectedWarnings,
    details,
  };
}
