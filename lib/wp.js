import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { execSync } from "child_process";
import { existsSync, readFileSync, readdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

// ── Config loading: .env → config.json → CLI args → env vars ──
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function loadEnvFile() {
  const envPath = resolve(ROOT, ".env");
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

function loadConfigFile() {
  const configPath = resolve(ROOT, "config.json");
  if (!existsSync(configPath)) return null;
  try {
    return JSON.parse(readFileSync(configPath, "utf-8"));
  } catch {
    return null;
  }
}

function parseCliArgs() {
  const args = {};
  for (const arg of process.argv.slice(2)) {
    const match = arg.match(/^--([a-z-]+)=(.+)$/);
    if (match) args[match[1]] = match[2];
  }
  return args;
}

loadEnvFile();
const config = loadConfigFile();
const cliArgs = parseCliArgs();

// ── Multi-site state ──
const _sites = {};
let _activeSiteName = null;

// Build sites from config.json
if (config?.sites) {
  for (const [name, site] of Object.entries(config.sites)) {
    _sites[name] = {
      wpPath: site.wpPath,
      pluginsPath: site.pluginsPath || site.wpPath + "/wp-content/plugins",
      wpCliPath: site.wpCliPath || config.wpCliPath || process.env.WP_CLI_PATH || "wp",
      phpPath: site.phpPath || config.phpPath || process.env.PHP_PATH || "php",
      tablePrefix: null,
    };
  }
  _activeSiteName = cliArgs.site || config.activeSite || Object.keys(_sites)[0];
}

// ── Skip-plugins support ──
// Comma-separated list of plugins to skip during WP-CLI bootstrap.
// Prevents broken third-party plugins from crashing Fluent-focused operations.
const _skipPlugins = cliArgs["skip-plugins"] || process.env.SKIP_PLUGINS || config?.skipPlugins || "";

// Default site from .env / env vars / CLI args
const _defaultSite = {
  wpPath: cliArgs["wp-path"] || process.env.WP_PATH || "/Volumes/Dev/Projects/fresh",
  pluginsPath: cliArgs["plugins-path"] || process.env.PLUGINS_PATH || "/Volumes/Dev/Plugins",
  wpCliPath: cliArgs["wp-cli-path"] || process.env.WP_CLI_PATH || config?.wpCliPath || "wp",
  phpPath: cliArgs["php-path"] || process.env.PHP_PATH || config?.phpPath || "php",
  tablePrefix: null,
};

// If no config.json sites, create a "default" site
if (Object.keys(_sites).length === 0) {
  _sites["default"] = _defaultSite;
  _activeSiteName = "default";
}

// ── Active site accessors ──
function getActiveSite() {
  return _sites[_activeSiteName] || _defaultSite;
}

export function getActiveSiteName() {
  return _activeSiteName;
}

export function getSiteNames() {
  return Object.keys(_sites);
}

export function switchSite(name) {
  if (!_sites[name]) return false;
  _activeSiteName = name;
  // Reset cached table prefix when switching
  _sites[name].tablePrefix = null;
  return true;
}

export function getSiteInfo(name) {
  return _sites[name] || null;
}

// ── Dynamic getters (always read from active site) ──
export function getWpPath() { return getActiveSite().wpPath; }
export function getPluginsPath() { return getActiveSite().pluginsPath; }
function getPhpPath() { return getActiveSite().phpPath; }
function getWpCliPath() { return getActiveSite().wpCliPath; }

// Legacy exports for compatibility — these now read dynamically
export const WP_PATH = _defaultSite.wpPath;
export const PLUGINS_PATH = _defaultSite.pluginsPath;

// ── Security: SQL escaping ──
export function escSql(value) {
  if (value === null || value === undefined) return "NULL";
  return String(value).replace(/[\0\x08\x09\x1a\n\r"'\\%]/g, (ch) => {
    switch (ch) {
      case "\0": return "\\0";
      case "\x08": return "\\b";
      case "\x09": return "\\t";
      case "\x1a": return "\\Z";
      case "\n": return "\\n";
      case "\r": return "\\r";
      case "'": return "''";
      case '"': return '\\"';
      case "\\": return "\\\\";
      case "%": return "\\%";
      default: return ch;
    }
  });
}

export function escShellArg(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

export function safeInt(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

export function safeIdentifier(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "");
}

export function safeDate(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})$/);
  return match ? match[1] : null;
}

const NOISE_PATTERNS = [
  /^Deprecated:/,
  /^Warning:/,
  /^Notice:/,
  /^PHP Deprecated:/,
  /^PHP Warning:/,
  /^PHP Notice:/,
  /Function .* was called <strong>incorrectly<\/strong>/,
];

function stripNoise(text) {
  return text
    .split("\n")
    .filter((line) => !NOISE_PATTERNS.some((p) => p.test(line)))
    .join("\n")
    .trim();
}

// ── WP-CLI security ──
const WP_CLI_BLOCKED = [
  "eval", "eval-file",
  "db drop", "db reset", "db export", "db import", "db create",
  "site empty", "site delete",
  "plugin install", "plugin delete", "plugin deactivate", "plugin activate",
  "theme install", "theme delete",
  "core update", "core download",
  "user delete", "user create",
  "option update", "option delete", "option add",
  "post delete", "post update", "post create",
  "search-replace",
];

export function isWpCliAllowed(command) {
  const cmd = command.trim().toLowerCase();
  if (WP_CLI_BLOCKED.some((b) => cmd.startsWith(b))) return false;
  return true;
}

// ── Core execution (uses active site) ──
export function wpCli(command, options = {}) {
  const site = getActiveSite();
  const env = { ...process.env, PHP_CLI_ARGS: "-d error_reporting=E_ERROR" };
  const cmd = `${site.phpPath} -d error_reporting=E_ERROR ${site.wpCliPath} ${command} --path=${escShellArg(site.wpPath)}`;
  try {
    const result = execSync(cmd, {
      encoding: "utf-8",
      timeout: 30000,
      maxBuffer: 5 * 1024 * 1024,
      env,
      ...options,
    });
    return stripNoise(result);
  } catch (err) {
    const stderr = stripNoise(err.stderr || err.message || "");
    if (err.stdout) {
      const stdout = stripNoise(err.stdout);
      if (stdout) return stdout;
    }
    return `Error: ${stderr}`;
  }
}

// Run a PHP code blob inside WordPress via `wp-cli eval`. Wraps in try/catch
// so caller never crashes the request on PHP errors.
//
// IMPORTANT: the wrapper collapses newlines to single spaces, which means
// PHP // and # single-line comments will swallow the rest of the script.
// Use /* ... */ block comments inside `code`.
export function runPhp(code) {
  const wrapped = `try { ${code} } catch (Throwable $e) { echo 'Error: ' . $e->getMessage(); }`
    .replace(/\n\s*/g, " ");
  return wpCli(`eval ${escShellArg(wrapped)}`);
}

function isReadOnlySql(sql) {
  const trimmed = sql.trim();
  if (trimmed.includes(";")) return false;
  const first = trimmed.split(/\s/)[0].toUpperCase();
  return ["SELECT", "SHOW", "DESCRIBE", "EXPLAIN"].includes(first);
}

export function dbQuery(sql) {
  const escaped = sql.replace(/"/g, '\\"');
  return wpCli(`db query "${escaped}"`);
}

export function dbQuerySafe(sql) {
  if (!isReadOnlySql(sql)) {
    return "Error: Only read-only queries (SELECT/SHOW/DESCRIBE/EXPLAIN) without semicolons are allowed.";
  }
  // Auto-replace {prefix} placeholder with actual table prefix
  const resolved = sql.replace(/\{prefix\}/g, getTablePrefix());
  return dbQuery(resolved);
}

// ── Table prefix (per-site cache) ──
export function getTablePrefix() {
  const site = getActiveSite();
  if (site.tablePrefix) return site.tablePrefix;
  try {
    const result = wpCli("db prefix").replace(/\s/g, "");
    if (result && !result.startsWith("Error:")) {
      site.tablePrefix = result;
    } else {
      site.tablePrefix = "wp_";
    }
  } catch {
    site.tablePrefix = "wp_";
  }
  return site.tablePrefix;
}

export function t(table) {
  return `${getTablePrefix()}${table}`;
}

export function pluginPath(plugin) {
  const safe = safeIdentifier(plugin);
  return resolve(getPluginsPath(), safe);
}

export function pluginExists(plugin) {
  return existsSync(pluginPath(plugin));
}

export function shellExec(cmd, options = {}) {
  try {
    return execSync(cmd, {
      encoding: "utf-8",
      timeout: 15000,
      ...options,
    }).trim();
  } catch (err) {
    return `Error: ${err.message}`;
  }
}

export function safeSection(label, fn) {
  try {
    const result = fn();
    return `=== ${label} ===\n${result}`;
  } catch (e) {
    return `=== ${label} ===\nError: ${e.message || "query failed"}`;
  }
}

export function ok(text) {
  return { content: [{ type: "text", text: String(text) }] };
}

export function err(text) {
  return { content: [{ type: "text", text: `Error: ${text}` }], isError: true };
}

export function createServer() {
  return new McpServer({
    name: "fluent-dev-mcp",
    version: "1.0.0",
  });
}

export async function startServer(server) {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

export { z } from "zod";
export { existsSync, readFileSync, readdirSync } from "fs";
export { resolve } from "path";
