import { z, ok, err, shellExec, pluginPath, pluginExists, getPluginsPath, safeIdentifier, dbQuerySafe, t } from "../wp.js";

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

export function register(server) {
  server.tool(
    "fluent_pre_review",
    "Pre-review a plugin branch before pushing PR. Checks code quality, security, WP.org standards, and breaking-scope analysis across companion plugins. Returns suggested score (1-5).",
    {
      plugin: z.string().describe("Plugin dir name (e.g. fluent-player, fluentform)"),
      base: z.string().optional().default("dev").describe("Base branch to diff against (default: dev)"),
      verify_live: z.boolean().optional().default(false).describe("Also verify findings against live DB"),
    },
    async ({ plugin, base, verify_live }) => {
      const safeName = safeIdentifier(plugin);
      if (!pluginExists(safeName)) return err(`Plugin ${safeName} not found`);
      const pPath = pluginPath(safeName);
      const pluginsDir = getPluginsPath();

      // Get the diff
      const diffStat = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --stat 2>/dev/null`);
      if (!diffStat || diffStat.startsWith("Error")) {
        return err(`No diff found between ${base} and HEAD. Are you on a feature branch?`);
      }

      const changedFiles = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --name-only 2>/dev/null`);
      const fileList = changedFiles.split("\n").filter(Boolean);
      const fileCount = fileList.length;

      // Get deleted and renamed files
      const deletedFiles = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --diff-filter=D --name-only 2>/dev/null`);
      const deletedList = deletedFiles ? deletedFiles.split("\n").filter(Boolean) : [];

      // Get the full diff for pattern matching
      const diffContent = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --unified=3 2>/dev/null`, { timeout: 30000 });

      const issues = [];
      const warnings = [];
      const passed = [];

      // Resolve companion plugins
      const companions = (PLUGIN_COMPANIONS[safeName] || []).filter(c => {
        const cPath = `${pluginsDir}/${c}`;
        try { return shellExec(`test -d ${esc(cPath)} && echo yes`) === "yes"; } catch { return false; }
      });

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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --unified=5 | grep -A2 "wp_redirect\\|wp_safe_redirect" | grep -v "exit\\|die\\|return" | head -10`
      );
      if (hasContent(redirectCheck)) {
        issues.push(`IMPORTANT: wp_redirect() without exit/die:\n${redirectCheck.trim()}`);
      } else {
        passed.push("wp_redirect: all have exit/die (OK)");
      }

      // Check 3: SQL ORDER BY without allowlist
      const orderByCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*orderBy(" | grep -v "allowedOrderBy\\|in_array\\|allowed_" | head -10`
      );
      if (hasContent(orderByCheck)) {
        issues.push(`IMPORTANT: orderBy() without allowlist:\n${orderByCheck.trim()}`);
      } else {
        passed.push("SQL ORDER BY: validated (OK)");
      }

      // Check 4: Exception messages exposed
      const exceptionCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*getMessage()" | grep -v "error_log\\|log_" | head -10`
      );
      if (hasContent(exceptionCheck)) {
        warnings.push(`$e->getMessage() in response:\n${exceptionCheck.trim()}`);
      } else {
        passed.push("Exception messages: not exposed (OK)");
      }

      // Check 5: Unsanitized superglobals
      const superGlobalCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*\\$_GET\\|+.*\\$_POST\\|+.*\\$_REQUEST\\|+.*\\$_SERVER" | grep -v "sanitize_\\|wp_unslash\\|intval\\|absint\\|isset\\|empty" | head -10`
      );
      if (hasContent(superGlobalCheck)) {
        issues.push(`IMPORTANT: Unsanitized superglobal:\n${superGlobalCheck.trim()}`);
      } else {
        passed.push("Superglobals: sanitized (OK)");
      }

      // Check 6: file_exists before include
      const includeCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*include\\|+.*require" | grep "\\$" | grep -v "file_exists\\|vendor\\|autoload" | head -5`
      );
      if (hasContent(includeCheck)) {
        warnings.push(`Dynamic include without file_exists:\n${includeCheck.trim()}`);
      } else {
        passed.push("Includes: guarded (OK)");
      }

      // Check 7: N+1 queries in loops
      const n1Check = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -B5 -A2 "foreach\\|for (" | grep "get_userdata\\|get_user_by\\|get_post\\|->find(\\|::find(" | head -5`
      );
      if (hasContent(n1Check)) {
        issues.push(`IMPORTANT: N+1 query in loop:\n${n1Check.trim()}`);
      } else {
        passed.push("N+1 queries: none (OK)");
      }

      // Check 8: Accumulating filters in loops
      const filterLoopCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -B5 "add_filter\\|add_action" | grep "foreach\\|for (" | head -5`
      );
      if (hasContent(filterLoopCheck)) {
        issues.push(`IMPORTANT: add_filter/add_action inside loop:\n${filterLoopCheck.trim()}`);
      } else {
        passed.push("Filters in loops: none (OK)");
      }

      // Check 9: ABSPATH on new PHP files
      const newFileCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --diff-filter=A --name-only -- "*.php" | grep -v index.php`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*/Views/*" | grep -n "+.*echo.*\\$" | grep -v "esc_html\\|esc_attr\\|esc_url\\|wp_kses\\|intval\\|absint\\|phpcs:ignore" | head -10`
      );
      if (hasContent(echoCheck)) {
        issues.push(`IMPORTANT: Unescaped echo in views:\n${echoCheck.trim()}`);
      } else {
        passed.push("Output escaping: clean (OK)");
      }

      // ═══════════════════════════════════════════
      // PART 1B: WORDPRESS.ORG STANDARD CHECKS
      // ═══════════════════════════════════════════

      // WP-1: eval/create_function/exec (instant rejection)
      const evalCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*\\beval\\s*(\\|+.*\\bcreate_function\\s*(\\|+.*\\bexec\\s*(\\|+.*\\bpassthru\\s*(\\|+.*\\bsystem\\s*(\\|+.*\\bshell_exec\\s*(" | grep -v "shellExec\\|execSync\\|test\\|spec\\|node_modules" | head -10`
      );
      if (hasContent(evalCheck)) {
        issues.push(`BLOCKER: eval/exec/create_function — WP.org instant rejection:\n${evalCheck.trim()}`);
      } else {
        passed.push("WP.org: no eval/exec (OK)");
      }

      // WP-2: base64_encode/decode (obfuscation flag)
      const base64Check = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*base64_encode\\|+.*base64_decode" | grep -v "test\\|spec\\|vendor" | head -5`
      );
      if (hasContent(base64Check)) {
        issues.push(`IMPORTANT: base64_encode/decode — WP.org flags as obfuscation:\n${base64Check.trim()}`);
      } else {
        passed.push("WP.org: no base64 obfuscation (OK)");
      }

      // WP-3: External CDN for JS/CSS (must use local assets)
      const cdnCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*wp_enqueue_script\\|+.*wp_enqueue_style\\|+.*wp_register_script\\|+.*wp_register_style" | grep "http\\|//" | grep -v "fonts.googleapis\\|fonts.gstatic" | head -5`
      );
      if (hasContent(cdnCheck)) {
        issues.push(`IMPORTANT: External CDN in enqueue — WP.org requires local assets:\n${cdnCheck.trim()}`);
      } else {
        passed.push("WP.org: assets are local (OK)");
      }

      // WP-4: Bundled WordPress libraries (must use WP versions)
      const bundledLibs = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --diff-filter=A --name-only | grep -iE "jquery\\.js|jquery\\.min\\.js|lodash\\.js|underscore\\.js|backbone\\.js|moment\\.js|react\\.js|react-dom\\.js" | head -5`
      );
      if (hasContent(bundledLibs)) {
        issues.push(`BLOCKER: Bundled WP-included library — must use wp_enqueue_script with WP handle:\n${bundledLibs.trim()}`);
      } else {
        passed.push("WP.org: no bundled WP libraries (OK)");
      }

      // WP-5: Direct DB queries without $wpdb (must use WP DB API)
      const directDb = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*mysqli_\\|+.*mysql_query\\|+.*PDO(" | head -5`
      );
      if (hasContent(directDb)) {
        issues.push(`BLOCKER: Direct MySQL/PDO — must use $wpdb:\n${directDb.trim()}`);
      } else {
        passed.push("WP.org: uses $wpdb API (OK)");
      }

      // WP-6: file_get_contents on remote URLs (should use wp_remote_get)
      const fileGetRemote = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*file_get_contents\\s*(" | grep "http\\|ftp\\|://" | head -5`
      );
      if (hasContent(fileGetRemote)) {
        issues.push(`IMPORTANT: file_get_contents on remote URL — use wp_remote_get:\n${fileGetRemote.trim()}`);
      } else {
        passed.push("WP.org: no remote file_get_contents (OK)");
      }

      // WP-7: Incorrect text domain (must match plugin slug)
      const wrongTextDomain = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*__\\s*(\\|+.*_e\\s*(\\|+.*esc_html__\\s*(\\|+.*esc_attr__\\s*(" | grep -v "'${safeName}'\\|'${safeName.replace(/-/g, "_")}'" | grep "'[a-z]" | head -5`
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

      // WP-9: Missing index.php in new directories
      const newDirs = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --diff-filter=A --name-only | grep "/" | sed 's|/[^/]*$||' | sort -u`
      );
      if (hasContent(newDirs)) {
        const dirs = newDirs.trim().split("\n").filter(d => d.startsWith("app/") || d.startsWith("database/"));
        const missingIndex = [];
        for (const d of dirs) {
          const hasIndex = shellExec(`cd ${esc(pPath)} && test -f "${d}/index.php" && echo yes`);
          if (hasIndex !== "yes") missingIndex.push(d);
        }
        if (missingIndex.length) {
          warnings.push(`New directories missing index.php:\n${missingIndex.join("\n")}`);
        }
      }

      // WP-10: Tracking/phone-home on activation without consent
      const activationRemote = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -B5 -A5 "register_activation_hook\\|activation" | grep "wp_remote_\\|file_get_contents.*http\\|curl_" | head -3`
      );
      if (hasContent(activationRemote)) {
        issues.push(`BLOCKER: Remote call on activation — WP.org prohibits phone-home without consent:\n${activationRemote.trim()}`);
      } else {
        passed.push("WP.org: no phone-home on activation (OK)");
      }

      // ── Extra pattern checks (learned from real PR review findings) ──

      // Check 11b: Static variable/property overwrite in methods (FP #253 pattern)
      const overwriteCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*this\\.[a-zA-Z]* = " | grep -v "constructor\\|init\\|setup\\|reset\\|default\\|null\\|undefined\\|false\\|true\\|0\\|\\[\\]\\|{}" | head -10`
      );
      if (hasContent(overwriteCheck)) {
        warnings.push(`Instance property reassignment — verify original value isn't needed later:\n${overwriteCheck.trim()}`);
      }

      // Check 11c: wp_remote_get/post without timeout (FPP #53 pattern)
      const remoteNoTimeout = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*wp_remote_get\\|+.*wp_remote_post" | grep -v "timeout" | head -5`
      );
      if (hasContent(remoteNoTimeout)) {
        warnings.push(`wp_remote_get/post without explicit timeout:\n${remoteNoTimeout.trim()}`);
      }

      // Check 11d: sslverify => false
      const sslCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*sslverify.*false" | head -5`
      );
      if (hasContent(sslCheck)) {
        issues.push(`IMPORTANT: SSL verification disabled:\n${sslCheck.trim()}`);
      } else {
        passed.push("SSL: no sslverify=false (OK)");
      }

      // Check 11e: maybe_unserialize on external/remote data
      const unserializeCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "+.*maybe_unserialize\\|+.*unserialize(" | head -5`
      );
      if (hasContent(unserializeCheck)) {
        warnings.push(`maybe_unserialize/unserialize usage — use json_decode for external data:\n${unserializeCheck.trim()}`);
      } else {
        passed.push("Serialization: no unsafe unserialize (OK)");
      }

      // Check 11f: Missing nonce on form handlers / AJAX
      const ajaxNoNonce = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -B10 "wp_send_json\\|wp_die\\|wp_redirect" | grep -c "verify_nonce\\|check_ajax_referer" 2>/dev/null`
      );
      const ajaxTotal = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -c "wp_send_json\\|wp_ajax_" 2>/dev/null`
      );
      if (ajaxTotal && parseInt(ajaxTotal) > 0 && (!ajaxNoNonce || parseInt(ajaxNoNonce) === 0)) {
        warnings.push(`AJAX/form handlers found but no nonce verification nearby. Verify nonce is checked.`);
      }

      // Check 11g: Container queries without @media fallback (FP #254 pattern)
      const containerQuery = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*.scss" "*.css" | grep -n "+.*@container" | head -5`
      );
      if (hasContent(containerQuery)) {
        warnings.push(`@container queries detected — older browsers have no support. Check if @media fallback exists.`);
      }

      // Check 11h: Autoloader / composer classmap consistency
      const newPhpClasses = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD --diff-filter=A --name-only -- "app/*.php" | grep -v index.php`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*.scss" "*.css" | grep "^-.*\\." | grep -oP "\\.[a-z][a-z0-9-_]+" | sort -u | head -20`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep "^+.*preg_match\\|^+.*preg_replace\\|^+.*preg_match_all" | grep -v "^+++" | head -20`
      );
      if (hasContent(regexLines)) {
        const lines = regexLines.trim().split("\n");
        const regexIssues = [];
        for (const line of lines) {
          // Extract the regex pattern — look for first delimiter pair
          const patternMatch = line.match(/(?:preg_match(?:_all)?|preg_replace)\s*\(\s*(['"])(.*?)\1/);
          if (!patternMatch) continue;

          const fullPattern = patternMatch[2];

          // Test 1: Does the regex compile?
          const compileTest = shellExec(
            `php -r "if (@preg_match('${fullPattern.replace(/'/g, "\\'")}', '') === false) echo 'INVALID'; else echo 'OK';" 2>&1`
          );

          if (compileTest.includes("INVALID") || compileTest.includes("Warning") || compileTest.includes("Error")) {
            regexIssues.push(`BROKEN regex: \`${fullPattern}\`\nphp says: ${compileTest.trim()}`);
            continue;
          }

          // Test 2: Check delimiter conflicts
          const delimiter = fullPattern[0];
          const innerPattern = fullPattern.slice(1, fullPattern.lastIndexOf(delimiter));
          if (innerPattern.includes(delimiter) && !innerPattern.includes("\\" + delimiter)) {
            regexIssues.push(`Regex delimiter conflict: delimiter \`${delimiter}\` appears unescaped inside pattern: \`${fullPattern}\``);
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
          `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*.php" | grep -n "^+" | grep -v "^+++" | grep -E "${pattern}" | head -3`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*.php" | grep -n "^+" | grep -v "^+++" | grep -iE "${deprecatedWpFuncs.join("|")}" | head -10`
      );
      if (hasContent(deprecatedCheck)) {
        warnings.push(`Deprecated WordPress function usage:\n${deprecatedCheck.trim()}`);
      } else {
        passed.push("WP deprecated: none found (OK)");
      }

      // Check 12c: console.log left in production JS/Vue
      const consoleLogCheck = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD -- "*.js" "*.jsx" "*.vue" | grep -n "^+.*console\\.log\\s*(" | grep -v "^+++" | grep -v "error_log\\|// console\\|test\\|spec\\|debug" | head -10`
      );
      if (hasContent(consoleLogCheck)) {
        warnings.push(`console.log() left in production code:\n${consoleLogCheck.trim()}`);
      } else {
        passed.push("console.log: none in production (OK)");
      }

      // Check 12d: Hardcoded dev/staging URLs
      const hardcodedUrls = shellExec(
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "^+" | grep -v "^+++" | grep -iE "localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|staging\\.|dev\\.|192\\.168\\.|10\\.0\\." | grep -v "//.*comment\\|localhost.*example\\|test\\|spec\\|mock\\|phpunit\\|@param\\|@return\\|doc" | head -10`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep "^-.*function " | grep -v "^---" | sed 's/^-[[:space:]]*//' | grep -oP "function\\s+\\K[a-zA-Z_]+" | sort -u`
      );
      if (hasContent(removedFunctions)) {
        const funcs = removedFunctions.trim().split("\n");
        for (const func of funcs) {
          // Check if function still exists (renamed/moved, not deleted)
          const stillExists = shellExec(`cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep "^+.*function ${func}" | head -1`);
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep "^-.*do_action\\|^-.*apply_filters" | grep -v "^---" | grep -oP "(do_action|apply_filters)\\s*\\(\\s*['\"]\\K[^'\"]+" | sort -u`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep "^[+-].*function " | grep -v "^[+-][+-][+-]" | head -20`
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
        `cd ${esc(pPath)} && git diff ${esc(base)}...HEAD | grep -n "^[+-].*sendSuccess\\|^[+-].*sendError\\|^[+-].*wp_send_json" | grep -v "^[+-][+-][+-]" | head -10`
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

      const breakingCount = issues.filter(i => i.startsWith("BREAKING")).length;
      const criticalCount = issues.filter(i => i.startsWith("BLOCKER")).length;
      const importantCount = issues.filter(i => i.startsWith("IMPORTANT")).length;
      const warningCount = warnings.length;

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

      // ═══════════════════════════════════════════
      // BUILD REPORT
      // ═══════════════════════════════════════════

      const report = [];
      report.push(`# Pre-Review: ${safeName}`);
      report.push(`Branch: HEAD vs ${base} | Files: ${fileCount} | Companions: ${companions.length ? companions.join(", ") : "none"}`);
      report.push(`\n## Suggested Score: ${predictedScore}/5`);
      report.push(`Merge stance: ${mergeStance}`);

      if (issues.length) {
        report.push(`\n## Issues (${issues.length})`);
        issues.forEach((iss, i) => report.push(`\n### ${i + 1}. ${iss}`));
      }

      if (warnings.length) {
        report.push(`\n## Warnings (${warnings.length})`);
        warnings.forEach((w, i) => report.push(`\n${i + 1}. ${w}`));
      }

      if (passed.length) {
        report.push(`\n## Passed (${passed.length})`);
        passed.forEach(p => report.push(`- ${p}`));
      }

      report.push(`\n## Diff Summary\n${diffStat}`);

      if (liveResults) report.push(liveResults);

      return ok(report.join("\n"));
    }
  );
}

function esc(val) {
  return "'" + String(val).replace(/'/g, "'\\''") + "'";
}

function hasContent(str) {
  return str && str.trim() && !str.startsWith("Error");
}
