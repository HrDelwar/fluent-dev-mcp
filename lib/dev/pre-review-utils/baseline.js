import { existsSync, readFileSync, writeFileSync } from "fs";

export function loadBaseline(path) {
  if (!existsSync(path)) return { loaded: false, fingerprints: new Set(), path };
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8"));
    let arr = [];
    if (Array.isArray(parsed)) arr = parsed;
    else if (Array.isArray(parsed?.fingerprints)) arr = parsed.fingerprints;
    else if (Array.isArray(parsed?.suppressed_fingerprints)) arr = parsed.suppressed_fingerprints;
    return {
      loaded: true,
      fingerprints: new Set(arr.map((x) => String(x)).filter(Boolean)),
      path,
    };
  } catch {
    return { loaded: false, fingerprints: new Set(), path };
  }
}

export function writeBaselineFile(path, fingerprints) {
  const payload = {
    fingerprints: [...new Set(fingerprints)].sort(),
    updated_at: new Date().toISOString(),
    source: "fluent_pre_review_baseline",
  };
  writeFileSync(path, JSON.stringify(payload, null, 2));
}

export function suppressByBaseline(items, type, baselineSet) {
  const active = [];
  const suppressed = [];
  for (const text of items) {
    const fingerprint = getFindingFingerprint(text, type);
    if (baselineSet.has(fingerprint)) {
      suppressed.push({ text, fingerprint });
      continue;
    }
    active.push(text);
  }
  return { active, suppressed };
}

export function collectBaselineFingerprints({ issues, warnings, include }) {
  const picked = [];
  if (include === "all" || include === "issues") {
    for (const issue of issues) picked.push(getFindingFingerprint(issue, "issue"));
  }
  if (include === "all" || include === "warnings") {
    for (const warning of warnings) picked.push(getFindingFingerprint(warning, "warning"));
  }
  return [...new Set(picked)].sort();
}

export function getFindingFingerprint(text, type) {
  const ruleId = extractRuleId(text);
  const loc = extractFileLine(text);
  const snippet = normalizeSnippet(text);
  const material = [type, ruleId, loc.file || "na", String(loc.line || 0), snippet].join("|");
  return `fp_${hashFNV1a(material)}`;
}

function extractRuleId(text) {
  const ast = text.match(/AST\s+([a-zA-Z0-9_]+)/);
  if (ast) return `ast_${ast[1].toLowerCase()}`;
  const prefix = text.match(/^(BLOCKER|BREAKING|IMPORTANT):/);
  if (prefix) return `legacy_${prefix[1].toLowerCase()}`;
  const first = text.split("—")[0].split(":")[0].trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  return first || "unknown";
}

function extractFileLine(text) {
  const m = text.match(/([A-Za-z0-9_./-]+\.(?:php|js|jsx|vue|scss|css|ts|tsx)):(\d+)/);
  if (!m) return { file: "", line: 0 };
  return { file: m[1], line: parseInt(m[2], 10) || 0 };
}

function normalizeSnippet(text) {
  return String(text)
    .replace(/\s+/g, " ")
    .replace(/[0-9]+/g, "#")
    .slice(0, 220)
    .trim()
    .toLowerCase();
}

function hashFNV1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

