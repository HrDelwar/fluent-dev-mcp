import { z, ok, err, shellExec, pluginPath, pluginExists, escShellArg, safeIdentifier } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_audit",
    "Security audit helper: scan plugin source for common vulnerabilities.",
    {
      plugin: z.string().describe('Plugin dir name. Use fluent_hooks list_plugins to discover installed plugins'),
      check: z.enum(["unsanitized_input", "nonce_check", "capability_check", "direct_sql", "xss_echo", "idor_check", "all"]),
    },
    async ({ plugin, check }) => {
      const safeName = safeIdentifier(plugin);
      if (!pluginExists(safeName)) return err(`Plugin ${safeName} not found`);
      const path = escShellArg(pluginPath(safeName) + "/app");

      const checks = {
        unsanitized_input: {
          label: "Unsanitized $_GET/$_POST/$_REQUEST usage",
          cmd: `grep -rn "\\$_GET\\|\\$_POST\\|\\$_REQUEST\\|\\$_SERVER" ${path} --include="*.php" | grep -v "sanitize_\\|intval\\|absint\\|wp_unslash\\|esc_" | head -40`,
        },
        nonce_check: {
          label: "AJAX handlers without nonce verification",
          cmd: `grep -rn "wp_ajax_" ${path} --include="*.php" -l | while read f; do grep -L "verify_nonce\\|check_ajax_referer" "$f"; done | head -20`,
        },
        capability_check: {
          label: "Admin routes without capability checks",
          cmd: `grep -rn "AdminPolicy\\|current_user_can\\|withPolicy" ${path} --include="*.php" | head -40`,
        },
        direct_sql: {
          label: "Direct SQL with variable interpolation",
          cmd: `grep -rn "\\$wpdb->query\\|\\$wpdb->get_" ${path} --include="*.php" | grep "\\$" | grep -v "prepare" | head -30`,
        },
        xss_echo: {
          label: "Echo/print with unescaped variables",
          cmd: `grep -rn "echo.*\\$\\|print.*\\$" ${path} --include="*.php" | grep -v "esc_html\\|esc_attr\\|wp_kses\\|intval\\|absint" | head -30`,
        },
        idor_check: {
          label: "BOLA/IDOR — request IDs used without ownership verification",
          cmd: `grep -rn "\\$request->get('form_id')\\|\\$request->get('id')\\|\\$request->get('entry_id')\\|\\$request->get('post_id')\\|\\$request->get('user_id')\\|\\$request->get('submission_id')" ${path} --include="*.php" | grep -v "resolveFormId\\|->find(\\|->findOrFail(\\|->where(" | head -30`,
        },
      };

      if (check === "all") {
        const results = [];
        for (const [key, { label, cmd }] of Object.entries(checks)) {
          results.push(`=== ${label} ===`);
          results.push(shellExec(cmd) || "None found.");
          results.push("");
        }
        return ok(results.join("\n"));
      }

      const { label, cmd } = checks[check];
      return ok(`=== ${label} ===\n${shellExec(cmd) || "None found."}`);
    }
  );
}
