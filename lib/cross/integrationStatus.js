import { z, ok, wpCli } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_integrations_status",
    "Health check: which Fluent plugins are active, version compatibility, cross-plugin detection status.",
    {},
    async () => {
      const plugins = wpCli("plugin list --format=json");
      let parsed;
      try { parsed = JSON.parse(plugins); } catch { return ok(plugins); }

      const fluentNames = [
        "fluentform", "fluentformpro", "fluent-community", "fluent-community-pro",
        "fluent-cart", "fluent-cart-pro", "fluent-player", "fluent-player-pro",
        "fluent-crm", "fluentcampaign-pro", "fluent-smtp", "fluent-security",
        "fluent-support", "fluent-support-pro", "fluent-boards", "fluent-boards-pro",
        "fluent-booking-dev", "fluentforms-pdf", "fluent-conversational-js",
      ];

      const fluent = parsed.filter((p) =>
        fluentNames.some((fn) => p.name === fn || p.name.startsWith(fn + "/"))
      );

      const sections = ["=== FLUENT PLUGIN STATUS ==="];
      if (fluent.length === 0) {
        sections.push("No Fluent plugins found.");
      } else {
        for (const p of fluent) {
          sections.push(`${p.name}: ${p.status} (v${p.version})`);
        }
      }

      sections.push("\n=== CROSS-PLUGIN DETECTION ===");
      const checks = [
        ["FLUENTFORM", "FluentForm Free"],
        ["FLUENTFORMPRO", "FluentForm Pro"],
        ["FLUENT_COMMUNITY_PLUGIN_VERSION", "Fluent Community"],
        ["FLUENT_PLAYER_VERSION", "Fluent Player"],
        ["FLUENTCRM", "FluentCRM"],
      ];
      for (const [constant, name] of checks) {
        const result = wpCli(`eval "echo defined('${constant}') ? '${name}: DETECTED (v' . ${constant} . ')' : '${name}: NOT DETECTED';"`);
        sections.push(result.startsWith("Error") ? `${name}: CHECK FAILED` : result);
      }

      return ok(sections.join("\n"));
    }
  );
}
