import { dbQuery, t, z, ok, err } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_config",
    "Dump Fluent plugin configuration from wp_options. Redacts sensitive keys.",
    {
      plugin: z.enum(["fluentform", "fluent_community", "fluent_cart", "fluent_player", "all"]),
    },
    async ({ plugin }) => {
      const prefixes = {
        fluentform: "_fluentform_%",
        fluent_community: "fluent_community_%",
        fluent_cart: "fluent_cart_%",
        fluent_player: "fluent_player_%",
      };

      const SENSITIVE = /key|secret|password|token|credential|api_key|access_token|client_secret|private/i;

      const targets = plugin === "all" ? Object.entries(prefixes) : [[plugin, prefixes[plugin]]];
      const results = [];

      for (const [name, prefix] of targets) {
        results.push(`=== ${name.toUpperCase()} OPTIONS ===`);
        let options = dbQuery(`SELECT option_name, LEFT(option_value, 300) as value FROM ${t("options")} WHERE option_name LIKE '${prefix}' ORDER BY option_name`);
        // Redact sensitive values in both column format and JSON
        options = options.split("\n").map((line) => {
          if (SENSITIVE.test(line)) {
            return line.replace(/(\t)([^\t\n]+)$/, "$1[REDACTED]");
          }
          return line;
        }).join("\n");
        results.push(options);
        results.push("");
      }

      return ok(results.join("\n"));
    }
  );
}
