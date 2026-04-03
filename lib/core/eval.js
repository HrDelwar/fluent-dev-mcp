import { wpCli, z, ok, err, escShellArg } from "../wp.js";

// Dangerous PHP functions that should never be executed
const BLOCKED_FUNCTIONS = [
  // File system writes
  "file_put_contents", "fwrite", "fopen", "fclose", "fputs",
  "mkdir", "rmdir", "unlink", "rename", "copy", "chmod", "chown",
  "touch", "tempnam", "tmpfile", "link", "symlink",
  // Command execution
  "exec", "system", "passthru", "shell_exec", "popen", "proc_open",
  "pcntl_exec", "backtick",
  // Code execution
  "eval", "assert", "preg_replace_callback", "create_function",
  // Network
  "fsockopen", "pfsockopen", "curl_exec", "curl_multi_exec",
  // Process
  "posix_kill", "posix_setuid", "posix_setgid",
  // Dangerous WP functions
  "wp_delete_post", "wp_trash_post", "wp_delete_user",
  "wp_insert_user", "wp_update_user",
  "delete_option", "update_option", "add_option",
  "wpdb->query", "wpdb->delete", "wpdb->insert", "wpdb->update", "wpdb->replace",
  "$wpdb->query", "$wpdb->delete", "$wpdb->insert", "$wpdb->update", "$wpdb->replace",
  "dbDelta", "drop_tables",
  "wp_mail", "wp_send_json_error",
  "wp_die", "exit", "die",
];

function isPhpSafe(code) {
  const lower = code.toLowerCase();
  const violations = [];
  for (const fn of BLOCKED_FUNCTIONS) {
    if (lower.includes(fn.toLowerCase())) {
      violations.push(fn);
    }
  }
  return violations;
}

export function register(server) {
  server.tool(
    "wp_eval",
    "Run read-only PHP code in WordPress context. Use for testing PHP expressions, checking values, calling read-only WP/plugin functions. Dangerous functions (file writes, exec, DB writes, eval) are blocked. The code is wrapped in a try/catch — just write the expression, no need for echo/print wrapping.",
    {
      code: z.string().describe("PHP code to evaluate. Must be read-only. Example: 'get_option(\"siteurl\")' or 'defined(\"FLUENT_PLAYER_VERSION\") ? FLUENT_PLAYER_VERSION : \"not active\"'"),
    },
    async ({ code }) => {
      const violations = isPhpSafe(code);
      if (violations.length > 0) {
        return err(`Blocked dangerous function(s): ${violations.join(", ")}. Only read-only PHP is allowed.`);
      }

      // Wrap in try/catch and auto-echo if the code doesn't already output
      const wrappedCode = `
        try {
          $__result = (function() { return ${code}; })();
          if (is_array($__result) || is_object($__result)) {
            echo json_encode($__result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
          } elseif (is_bool($__result)) {
            echo $__result ? 'true' : 'false';
          } elseif ($__result !== null) {
            echo $__result;
          } else {
            echo '(null)';
          }
        } catch (Throwable $e) {
          echo 'Error: ' . $e->getMessage();
        }
      `.trim().replace(/\n\s*/g, " ");

      const result = wpCli(`eval ${escShellArg(wrappedCode)}`);
      return ok(result);
    }
  );

  server.tool(
    "wp_eval_unsafe",
    "Run arbitrary PHP code in WordPress context with no read-only restrictions. This can create, update, or delete data and execute any PHP/WP function available to the site. Requires confirm: true.",
    {
      code: z.string().describe("PHP code to execute without <?php tags. Example: 'update_option(\"my_key\", \"my_value\"); echo get_option(\"my_key\");'"),
      confirm: z.boolean().describe("Must be true to execute unrestricted PHP"),
    },
    async ({ code, confirm }) => {
      if (!confirm) return err("Set confirm: true to run unrestricted PHP.");

      const result = wpCli(`eval ${escShellArg(code)}`);
      return ok(result || "(no output)");
    }
  );
}
