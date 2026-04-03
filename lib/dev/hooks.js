import { z, ok, err, shellExec, pluginPath, pluginExists, getPluginsPath, escShellArg, safeIdentifier, readdirSync } from "../wp.js";

/* ── Simple in-memory hook index cache ── */
let hookCache = { path: null, ts: 0, data: null };
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Known plugin families — addons that don't follow the base-pro naming pattern.
 * Any member of the family triggers inclusion of all other members (if installed).
 */
const PLUGIN_FAMILIES = {
  fluentform: [
    "fluentform", "fluentformpro",
    "fluentform-pdf", "fluentforms-pdf",
    "fluentform-signature", "fluentforms-signature",
    "fluentform-conversational", "fluentforms-conversational",
  ],
  "fluent-crm": [
    "fluent-crm", "fluent-crm-pro",
  ],
  "fluent-smtp": [
    "fluent-smtp",
  ],
  "fluent-community": [
    "fluent-community", "fluent-community-pro",
  ],
  "fluent-cart": [
    "fluent-cart", "fluent-cart-pro",
  ],
  "fluent-player": [
    "fluent-player", "fluent-player-pro",
  ],
};

// Reverse lookup: plugin dir → family key
const FAMILY_LOOKUP = {};
for (const [family, members] of Object.entries(PLUGIN_FAMILIES)) {
  for (const m of members) FAMILY_LOOKUP[m] = family;
}

/**
 * Auto-expand scope to include related plugin dirs (free + pro + addons).
 * 1. Known families: "fluentform" → includes pro, pdf, signature, conversational
 * 2. Prefix matching: catches any unknown base-pro patterns
 */
function expandScope(dirs) {
  const expanded = new Set();
  let allPluginDirs = null;

  for (const dir of dirs) {
    expanded.add(dir);
    // lazy-load plugin dir listing
    if (!allPluginDirs) {
      try {
        allPluginDirs = readdirSync(getPluginsPath());
      } catch { allPluginDirs = []; }
    }

    // 1. Known family expansion
    const family = FAMILY_LOOKUP[dir];
    if (family) {
      for (const member of PLUGIN_FAMILIES[family]) expanded.add(member);
    }

    // 2. Prefix-based expansion (catches unknown addons)
    const base = dir.replace(/[-_]?pro$/, "");
    for (const pd of allPluginDirs) {
      if (pd === dir) continue;
      if (pd.startsWith(base) && pd !== base) expanded.add(pd);
      if (dir.startsWith(pd) || pd.startsWith(dir.replace(/-pro$/, ""))) expanded.add(pd);
    }
  }
  return [...expanded];
}

function getSearchPath(scope, exact = false) {
  if (!scope) return getPluginsPath() + "/";
  const inputDirs = scope.split(",").map(s => safeIdentifier(s.trim())).filter(Boolean);
  const dirs = exact ? inputDirs : expandScope(inputDirs);
  const valid = [];
  for (const dir of dirs) {
    if (pluginExists(dir)) valid.push(pluginPath(dir));
  }
  if (valid.length === 0) return null;
  return valid.length === 1 ? valid[0] + "/" : valid.map(v => escShellArg(v + "/")).join(" ");
}

function rg(pattern, searchPath, extraFlags = "", limit = 60) {
  const excludes = "--glob=!vendor --glob=!node_modules --glob=!*.min.js";
  const cmd = `rg ${extraFlags} --type=php ${excludes} ${escShellArg(pattern)} ${typeof searchPath === "string" && searchPath.includes(" ") ? searchPath : escShellArg(searchPath)} 2>/dev/null | head -${limit}`;
  const result = shellExec(cmd, { timeout: 20000 });
  if (result.startsWith("Error:") && result.includes("not found")) {
    // fallback to grep if rg not installed
    const grepExcludes = "grep -v vendor | grep -v node_modules";
    const grepCmd = `grep -rn ${escShellArg(pattern)} ${typeof searchPath === "string" && searchPath.includes(" ") ? searchPath : escShellArg(searchPath)} --include="*.php" | ${grepExcludes} | head -${limit}`;
    return shellExec(grepCmd, { timeout: 20000 });
  }
  return result;
}

function buildHookIndex(basePath) {
  const now = Date.now();
  if (hookCache.data && hookCache.path === basePath && (now - hookCache.ts) < CACHE_TTL) {
    return hookCache.data;
  }
  const raw = shellExec(
    `rg -oN --type=php --glob=!vendor --glob=!node_modules "(?:do_action|apply_filters|doAction|doCustomAction|applyFilters|applyCustomFilters)\\s*\\(\\s*['\"]([^'\"]+)['\"]" -r '$1' ${escShellArg(basePath)} 2>/dev/null | sort -u`,
    { timeout: 25000 }
  );
  const hooks = raw.startsWith("Error:") ? [] : raw.split("\n").filter(Boolean);
  hookCache = { path: basePath, ts: now, data: hooks };
  return hooks;
}

export function register(server) {
  server.tool(
    "fluent_hooks",
    "Inspect hooks across Fluent plugins. Use 'list_plugins' first to discover installed plugin dirs and families, then pass dir names as 'scope' for faster targeted searches.",
    {
      action: z.enum(["search", "by_plugin", "list_prefixed", "list_hooks", "list_plugins"]),
      query: z.string().optional().describe("Hook name or keyword to search"),
      plugin: z.string().optional().describe("Plugin dir name"),
      prefix: z.string().optional().describe('Hook prefix, e.g. "fluentform/", "fluent_community/"'),
      scope: z.string().optional().describe('Narrow search to plugin dir(s). Auto-expands to include related dirs (free+pro+addons). e.g. "fluent-player" auto-includes "fluent-player-pro". Use exact_scope to disable expansion.'),
      exact_scope: z.boolean().optional().default(false).describe("When true, search only the exact plugin dir(s) in scope — no auto-expansion to pro/addons"),
      context_lines: z.coerce.number().optional().default(0).describe("Lines of context around matches (0-3)"),
    },
    async ({ action, query, plugin, prefix, scope, exact_scope, context_lines }) => {
      const ctx = Math.min(Math.max(context_lines || 0, 0), 3);
      const ctxFlag = ctx > 0 ? `-C ${ctx}` : "";

      switch (action) {
        case "search": {
          if (!query) return err("query required");
          const searchPath = getSearchPath(scope, exact_scope) || getPluginsPath() + "/";
          const result = rg(query, searchPath, `-n ${ctxFlag}`.trim(), 40);
          return ok(result);
        }
        case "by_plugin": {
          if (!plugin) return err("plugin required");
          const safeName = safeIdentifier(plugin);
          if (!pluginExists(safeName)) return err(`Plugin ${safeName} not found`);
          const appPath = pluginPath(safeName) + "/app/";
          const result = rg(
            "(?:do_action|apply_filters|doAction|doCustomAction|applyFilters|applyCustomFilters)",
            appPath,
            `-n ${ctxFlag}`.trim(),
            100
          );
          return ok(result);
        }
        case "list_prefixed": {
          if (!prefix) return err("prefix required");
          const searchPath = getSearchPath(scope, exact_scope) || getPluginsPath() + "/";
          const safePrefix = safeIdentifier(prefix.replace("/", "/"));
          const result = rg(
            `'${safePrefix}[^']*'`,
            searchPath,
            "-oN --no-filename",
            80
          );
          // deduplicate
          const unique = [...new Set(result.split("\n").filter(Boolean))].join("\n");
          return ok(unique);
        }
        case "list_hooks": {
          // Cached full hook index — fast after first call
          const searchPath = getSearchPath(scope, exact_scope) || getPluginsPath() + "/";
          const hooks = buildHookIndex(searchPath);
          if (hooks.length === 0) return err("No hooks found (or rg not installed)");
          const filtered = query
            ? hooks.filter(h => h.toLowerCase().includes(query.toLowerCase()))
            : hooks;
          return ok(`Found ${filtered.length} hooks:\n${filtered.join("\n")}`);
        }
        case "list_plugins": {
          // Show installed Fluent plugins with family grouping so AI knows what to pass as scope
          let allDirs;
          try {
            allDirs = readdirSync(getPluginsPath());
          } catch { return err("Cannot read plugins directory"); }
          const fluent = allDirs.filter(d =>
            d.startsWith("fluent") || d.startsWith("ninja-tables") || d.startsWith("fcom")
          ).sort();
          const lines = fluent.map(dir => {
            const family = FAMILY_LOOKUP[dir];
            return family ? `${dir}  [family: ${family}]` : dir;
          });
          return ok(`Installed Fluent-ecosystem plugins:\n${lines.join("\n")}\n\nUse any dir name as 'scope'. Family members auto-expand unless exact_scope=true.`);
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
