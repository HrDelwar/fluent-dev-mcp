import { z, ok, err, wpCli, escShellArg, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_rest_api",
    "Call any Fluent plugin REST API endpoint internally (no HTTP, full admin auth). Use existing MCP tools (fp_media, ff_forms, fcom_feeds, etc.) to get real IDs for params first.",
    {
      action: z.enum(["call", "inspect"]).describe("call: return raw JSON response. inspect: call + extract values from HTML fields in response"),
      method: z.enum(["GET", "POST", "PUT", "DELETE"]).optional().default("GET"),
      endpoint: z.string().describe("REST API path. Namespaces: fluent-community/v2, fluent-player/v2, fluent-forms/v1, fluent-crm/v2, fluent-cart/v2, fluent-smtp/v1. Example: /fluent-community/v2/feeds, /fluent-player/v2/media"),
      params: z.record(z.string()).optional().default({}).describe("Query params (GET) or body params (POST/PUT). All values as strings."),
      user_id: z.number().optional().default(1).describe("WordPress user ID to auth as (default: 1 = admin)"),
      extract: z.string().optional().describe("For inspect action: CSS-like selector to extract from HTML fields, e.g. 'media-player[src]' or 'iframe[src]' or 'div.error'"),
      allow_write: z.boolean().optional().default(false).describe("Must be true for POST/PUT/DELETE requests"),
    },
    async ({ action, method, endpoint, params, user_id, extract, allow_write }) => {
      // Safety: block write methods unless explicitly allowed
      if (method !== "GET" && !allow_write) {
        return err(`${method} requests require allow_write: true for safety.`);
      }

      const userId = safeInt(user_id) || 1;

      // Normalize endpoint: ensure leading slash
      if (!endpoint.startsWith("/")) {
        endpoint = "/" + endpoint;
      }

      // Build the PHP code to execute.
      // Base64-encode endpoint and params to avoid shell/PHP quoting conflicts.
      const paramsJson = JSON.stringify(params || {});
      const endpointB64 = Buffer.from(endpoint).toString("base64");
      const paramsB64 = Buffer.from(paramsJson).toString("base64");

      const phpCode = `
        wp_set_current_user(${userId});
        $ob_level = ob_get_level();
        $endpoint = base64_decode('${endpointB64}');
        $request = new WP_REST_Request('${method}', $endpoint);
        $params = json_decode(base64_decode('${paramsB64}'), true);
        if ($params) {
          if ('${method}' === 'GET') {
            $request->set_query_params($params);
          } else {
            $request->set_body_params($params);
          }
        }
        ob_start();
        $response = rest_do_request($request);
        while (ob_get_level() > $ob_level) { ob_end_clean(); }
        $data = $response->get_data();
        $status = $response->get_status();
        $headers = $response->get_headers();
        echo json_encode([
          'status' => $status,
          'headers' => $headers,
          'data' => $data
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
      `.trim().replace(/\n\s*/g, " ");

      const result = wpCli(`eval '${phpCode.replace(/'/g, "'\\''")}'`);

      if (!result || result.startsWith("Error")) {
        return err(`REST API call failed: ${result}`);
      }

      // Try to parse the JSON response
      let parsed;
      try {
        parsed = JSON.parse(result);
      } catch (e) {
        // If not JSON, return raw (might be PHP error output)
        return ok(`Raw response (not JSON):\n${result}`);
      }

      // For "call" action, return the full response
      if (action === "call") {
        const report = [];
        report.push(`## REST API Response`);
        report.push(`**${method}** ${endpoint}`);
        report.push(`**Status:** ${parsed.status}`);
        if (Object.keys(params || {}).length) {
          report.push(`**Params:** ${JSON.stringify(params)}`);
        }
        report.push(`\n\`\`\`json\n${JSON.stringify(parsed.data, null, 2)}\n\`\`\``);
        return ok(report.join("\n"));
      }

      // For "inspect" action, also extract from HTML fields
      if (action === "inspect") {
        const report = [];
        report.push(`## REST API Inspect`);
        report.push(`**${method}** ${endpoint}`);
        report.push(`**Status:** ${parsed.status}`);

        // Find HTML fields in response data
        const htmlFields = findHtmlFields(parsed.data);

        if (htmlFields.length === 0) {
          report.push(`\nNo HTML fields found in response.`);
          report.push(`\n\`\`\`json\n${JSON.stringify(parsed.data, null, 2)}\n\`\`\``);
          return ok(report.join("\n"));
        }

        for (const { path, html } of htmlFields) {
          report.push(`\n### HTML field: \`${path}\``);
          report.push(`\`\`\`html\n${html.substring(0, 2000)}\n\`\`\``);

          // Extract requested selector
          if (extract) {
            const extracted = extractFromHtml(html, extract);
            if (extracted.length) {
              report.push(`\n**Extracted \`${extract}\`:**`);
              extracted.forEach(v => report.push(`- \`${v}\``));
            } else {
              report.push(`\n**\`${extract}\` not found in this HTML field.**`);
            }
          }
        }

        // Also show non-HTML data
        report.push(`\n### Full response data`);
        report.push(`\`\`\`json\n${JSON.stringify(parsed.data, null, 2)}\n\`\`\``);

        return ok(report.join("\n"));
      }

      return ok(JSON.stringify(parsed, null, 2));
    }
  );
}

/**
 * Recursively find all string fields that contain HTML tags
 */
function findHtmlFields(obj, prefix = "") {
  const results = [];
  if (!obj || typeof obj !== "object") return results;

  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string" && value.includes("<") && value.includes(">")) {
      results.push({ path, html: value });
    } else if (typeof value === "object" && value !== null) {
      results.push(...findHtmlFields(value, path));
    }
  }
  return results;
}

/**
 * Extract attribute values from HTML using simple regex matching.
 * Supports: "tag[attr]" → extracts attr value from <tag attr="value">
 *           "tag.class" → extracts matching <tag class="...class..."> content
 *           "tag" → extracts all <tag...>...</tag> content
 */
function extractFromHtml(html, selector) {
  const results = [];

  // Pattern: tag[attr] → extract attribute value
  const attrMatch = selector.match(/^([a-z-]+)\[([a-z-]+)\]$/i);
  if (attrMatch) {
    const [, tag, attr] = attrMatch;
    const regex = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']*)["'][^>]*>`, "gi");
    let match;
    while ((match = regex.exec(html)) !== null) {
      results.push(match[1]);
    }
    return results;
  }

  // Pattern: tag.class → find tags with that class
  const classMatch = selector.match(/^([a-z-]+)\.([a-z-_]+)$/i);
  if (classMatch) {
    const [, tag, cls] = classMatch;
    const regex = new RegExp(`<${tag}[^>]*class=["'][^"']*${cls}[^"']*["'][^>]*>([\\s\\S]*?)</${tag}>`, "gi");
    let match;
    while ((match = regex.exec(html)) !== null) {
      results.push(match[1].trim());
    }
    return results;
  }

  // Pattern: just tag → extract all instances
  const tagRegex = new RegExp(`<${selector}[^>]*>([\\s\\S]*?)</${selector}>`, "gi");
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    results.push(match[1].trim());
  }

  // Also try self-closing tags
  if (results.length === 0) {
    const selfClose = new RegExp(`<${selector}[^>]*/?>`, "gi");
    while ((match = selfClose.exec(html)) !== null) {
      results.push(match[0]);
    }
  }

  return results;
}
