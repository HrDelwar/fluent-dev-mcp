import { z, ok, err, existsSync, resolve, wpCli, escShellArg, getWpPath } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_error_log_write",
    "Write a debug log entry to WordPress debug.log via error_log(). Useful for adding markers, debug messages, or variable dumps.",
    {
      message: z.string().describe('Message to log, e.g. "DEBUG: checking user flow"'),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async ({ message, confirm }) => {
      if (!confirm) return err("Set confirm: true to write to debug.log.");
      const safe = message.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const php = `error_log('[MCP] ${safe}');`;
      wpCli(`eval '${php}'`);
      return ok(`Logged to debug.log: [MCP] ${message}`);
    }
  );
}
