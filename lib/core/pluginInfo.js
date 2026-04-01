import { wpCli, z, ok, err, existsSync, readFileSync, resolve, shellExec, pluginPath, escShellArg } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_plugin_info",
    "Get plugin details: status/version, PHP files, hooks, or REST routes.",
    {
      plugin: z.string().describe('Plugin dir name, e.g. "fluentform"'),
      action: z.enum(["status", "files", "hooks", "routes"]),
    },
    async ({ plugin, action }) => {
      const safeName = plugin.replace(/[^a-zA-Z0-9_-]/g, "");
      const path = pluginPath(safeName);
      if (!existsSync(path)) return err(`Plugin not found at ${path}`);

      switch (action) {
        case "status":
          return ok(wpCli(`plugin get ${safeName} --format=json`));
        case "files":
          return ok(shellExec(`find ${escShellArg(path)} -name "*.php" -not -path "*/vendor/*" -not -path "*/node_modules/*" | sort`));
        case "hooks":
          return ok(shellExec(`grep -rn "addAction\\|addFilter\\|addCustomAction\\|addCustomFilter\\|add_action\\|add_filter\\|do_action\\|apply_filters" ${escShellArg(path + "/app/")} --include="*.php" | head -100`) || "No hooks found.");
        case "routes": {
          const routeFile = resolve(path, "app/Http/Routes/api.php");
          if (existsSync(routeFile)) return ok(readFileSync(routeFile, "utf-8"));
          return ok(shellExec(`grep -rn "\\$router->\\|register_rest_route" ${escShellArg(path + "/app/")} --include="*.php" | head -80`) || "No routes found.");
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
