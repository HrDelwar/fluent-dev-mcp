import { wpCli, z, ok, err, isWpCliAllowed } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_cli",
    "Run a WP-CLI command. Examples: 'post list --format=json', 'option get siteurl', 'plugin list --format=json'",
    {
      command: z.string().describe('WP-CLI command without the "wp" prefix'),
    },
    async ({ command }) => {
      if (!isWpCliAllowed(command)) {
        return err(`Command blocked for safety: "${command}". Run it manually.`);
      }
      return ok(wpCli(command));
    }
  );
}
