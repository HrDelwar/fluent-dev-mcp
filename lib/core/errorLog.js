import { z, ok, err, existsSync, resolve, shellExec, escShellArg, safeInt, getWpPath } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_error_log",
    "Read WordPress debug.log. Shows last N lines with optional grep filter.",
    {
      lines: z.coerce.number().optional().default(50),
      filter: z.string().optional().describe('Grep filter, e.g. "Fatal", "fluentform"'),
    },
    async ({ lines, filter }) => {
      const logPath = resolve(getWpPath(), "wp-content/debug.log");
      if (!existsSync(logPath)) return err("debug.log not found.");
      const safeLines = safeInt(lines) || 50;
      let cmd = `tail -n ${safeLines} ${escShellArg(logPath)}`;
      if (filter) cmd += ` | grep -i ${escShellArg(filter)}`;
      return ok(shellExec(cmd) || "No matching log entries.");
    }
  );
}
