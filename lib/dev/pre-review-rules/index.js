import { shellExec } from "../../wp.js";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PHP_TOKEN_SCANNER = resolve(__dirname, "php_token_scan.php");

export function runAstRulePack({ pluginPath, diffRange, changedFiles }) {
  const phpFiles = changedFiles.filter((f) => f.endsWith(".php"));
  const issues = [];
  const warnings = [];
  const passed = [];

  if (!phpFiles.length) {
    return { issues, warnings, passed };
  }

  let scannedAny = false;
  let scannerFailed = false;

  for (const relPath of phpFiles) {
    const fileExists = shellExec(`cd ${esc(pluginPath)} && test -f ${esc(relPath)} && echo yes`);
    if (fileExists !== "yes") continue;

    const code = shellExec(`cd ${esc(pluginPath)} && cat ${esc(relPath)} 2>/dev/null`);
    if (!code || code.startsWith("Error:")) continue;

    const scannerRaw = shellExec(`php ${esc(PHP_TOKEN_SCANNER)} ${esc(resolve(pluginPath, relPath))}`);
    if (!scannerRaw || scannerRaw.startsWith("Error:")) {
      scannerFailed = true;
      continue;
    }

    let scan;
    try {
      scan = JSON.parse(scannerRaw);
    } catch {
      scannerFailed = true;
      continue;
    }
    const fnMap = new Map((scan.functions || []).map((fn) => [fn.name, fn]));
    scannedAny = true;

    const ajaxHooks = extractAjaxHooks(code);
    const restRoutes = Array.isArray(scan.rest_routes) ? scan.rest_routes : [];
    const seenNonce = new Set();
    const seenCapability = new Set();
    const seenRest = new Set();

    for (const hook of ajaxHooks) {
      const cbName = callbackNameFromExpression(hook.callback);
      if (!cbName) continue;
      const fn = fnMap.get(cbName);
      if (!fn) continue;

      const baseRef = `${relPath}:${fn.start_line}`;
      const nonceKey = `${hook.hook}:${cbName}:nonce`;
      if (!fn.has_nonce && !seenNonce.has(nonceKey)) {
        seenNonce.add(nonceKey);
        issues.push(
          `IMPORTANT: AST ajax_nonce_check — ${baseRef} callback "${cbName}" for "${hook.hook}" has no nonce verification call`
        );
      }

      // Only enforce capability check for authenticated AJAX hooks.
      const isPrivilegedHook = hook.hook.startsWith("wp_ajax_") && !hook.hook.startsWith("wp_ajax_nopriv_");
      const capabilityKey = `${hook.hook}:${cbName}:capability`;
      if (isPrivilegedHook && !fn.has_capability && !seenCapability.has(capabilityKey)) {
        seenCapability.add(capabilityKey);
        warnings.push(
          `AST ajax_capability_check — ${baseRef} callback "${cbName}" for "${hook.hook}" has no current_user_can()/user_can() check`
        );
      }
    }

    for (const route of restRoutes) {
      const routeKey = `${relPath}:${route.line}`;
      if (seenRest.has(routeKey)) continue;
      seenRest.add(routeKey);

      const call = String(route.call || "");
      const hasPermissionCallback = /permission_callback\s*=>/i.test(call);
      if (!hasPermissionCallback) {
        issues.push(
          `IMPORTANT: AST rest_permission_missing — ${relPath}:${route.line} register_rest_route() has no permission_callback`
        );
        continue;
      }

      if (/permission_callback\s*=>\s*['"]__return_true['"]/i.test(call) || /permission_callback\s*=>\s*__return_true\b/i.test(call)) {
        issues.push(
          `IMPORTANT: AST rest_permission_true — ${relPath}:${route.line} register_rest_route() uses __return_true permission callback`
        );
        continue;
      }

      const permissionExpr = extractPermissionCallbackExpression(call);
      const permissionFn = callbackNameFromExpression(permissionExpr || "");
      if (!permissionFn) continue;

      const fn = fnMap.get(permissionFn);
      if (!fn) continue;
      if (!fn.has_capability) {
        warnings.push(
          `AST rest_capability_check — ${relPath}:${fn.start_line} permission callback "${permissionFn}" has no current_user_can()/user_can() check`
        );
      }
    }
  }

  if (scannerFailed && !scannedAny) {
    warnings.push("AST rule pack unavailable — PHP token scanner could not parse changed files; grep-based checks were used.");
  } else if (!issues.length && !warnings.length && scannedAny) {
    passed.push("AST rules: AJAX nonce/capability checks passed on changed PHP files (OK)");
  }

  return { issues, warnings, passed };
}

function extractAjaxHooks(code) {
  const hooks = [];
  const regex = /add_action\s*\(\s*['"](wp_ajax(?:_nopriv)?_[^'"]+)['"]\s*,\s*([^,)]+|\[[^\]]+\]|array\s*\([^)]*\))/g;
  let match;
  while ((match = regex.exec(code)) !== null) {
    hooks.push({
      hook: match[1],
      callback: match[2].trim(),
    });
  }
  return hooks;
}

function callbackNameFromExpression(expr) {
  const raw = expr.trim();
  if (!raw || raw.startsWith("function") || raw.startsWith("fn(")) return null;

  const quoted = raw.match(/^['"]([A-Za-z_][A-Za-z0-9_]*)['"]$/);
  if (quoted) return quoted[1];

  const arrayThis = raw.match(/^\[\s*\$this\s*,\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]$/);
  if (arrayThis) return arrayThis[1];

  const arrayClassic = raw.match(/^array\s*\(\s*\$this\s*,\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\)$/);
  if (arrayClassic) return arrayClassic[1];

  const classArray = raw.match(/^\[\s*[A-Za-z_\\][A-Za-z0-9_\\]*::class\s*,\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]$/);
  if (classArray) return classArray[1];

  return null;
}

function extractPermissionCallbackExpression(call) {
  const m = call.match(/permission_callback\s*=>\s*(.+?)(?:,|\]|\))/is);
  if (!m) return null;
  return m[1].trim();
}

function esc(val) {
  return "'" + String(val).replace(/'/g, "'\\''") + "'";
}
