import { wpCli, z, ok, err } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_cron",
    "List or run WordPress cron events.",
    {
      action: z.enum(["list", "run"]),
      hook: z.string().optional().describe("Hook name (for run action)"),
    },
    async ({ action, hook }) => {
      if (action === "list") return ok(wpCli("cron event list --format=table"));
      if (action === "run" && hook) {
        return ok(wpCli(`cron event run ${hook.replace(/[^a-zA-Z0-9_-]/g, "")}`));
      }
      return err('Provide hook name for action="run"');
    }
  );
}
