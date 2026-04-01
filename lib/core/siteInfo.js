import { wpCli, z, ok, err, getWpPath, getPluginsPath, getActiveSiteName, getSiteNames, switchSite } from "../wp.js";

export function register(server) {
  server.tool(
    "wp_site_info",
    "Show current active site info and all available sites for switching.",
    {},
    async () => {
      const sites = getSiteNames();
      const active = getActiveSiteName();
      const info = [
        `Active site: ${active}`,
        `Site path: ${getWpPath()}`,
        `Plugins path: ${getPluginsPath()}`,
        `Site URL: ${wpCli("option get siteurl")}`,
        `WP version: ${wpCli("core version")}`,
        `Available sites: ${sites.map(s => s === active ? `[${s}]` : s).join(", ")}`,
        `Active plugins:\n${wpCli("plugin list --status=active --format=table")}`,
      ];
      return ok(info.join("\n"));
    }
  );

  server.tool(
    "wp_switch_site",
    "Switch the active WordPress site mid-session. Requires config.json with multiple sites. Use wp_site_info first to see available site names.",
    {
      site: z.string().describe("Site name from config.json. Use wp_site_info to see all available sites"),
    },
    async ({ site }) => {
      if (!switchSite(site)) {
        return err(`Site "${site}" not found. Available: ${getSiteNames().join(", ")}`);
      }
      return ok(`Switched to: ${site}\nPath: ${getWpPath()}\nURL: ${wpCli("option get siteurl")}`);
    }
  );
}
