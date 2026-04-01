import { dbQuery, t, z, ok, escSql } from "../wp.js";

export function register(server) {
  server.tool(
    "fluent_license_status",
    "Check license/activation status for all Fluent pro plugins.",
    {},
    async () => {
      const plugins = [
        ["fluentformpro", "_fluentform_pro_license_key", "_fluentform_pro_license_status"],
        ["fluent-community-pro", "fluent_community_pro_license_key", "fluent_community_pro_license_status"],
        ["fluent-cart-pro", "fluent_cart_pro_license_key", "fluent_cart_pro_license_status"],
        ["fluent-player-pro", "fluent_player_pro_license_key", "fluent_player_pro_license_status"],
        ["fluentcampaign-pro", "_fluentcrm_pro_license_key", "_fluentcrm_pro_license_status"],
        ["fluent-support-pro", "fluent_support_pro_license_key", "fluent_support_pro_license_status"],
        ["fluent-boards-pro", "fluent_boards_pro_license_key", "fluent_boards_pro_license_status"],
      ];

      const results = ["=== PRO PLUGIN LICENSE STATUS ==="];
      for (const [name, keyOpt, statusOpt] of plugins) {
        const statusResult = dbQuery(`SELECT option_value FROM ${t("options")} WHERE option_name = '${escSql(statusOpt)}' LIMIT 1`);
        const hasKey = dbQuery(`SELECT CASE WHEN option_value != '' THEN 'yes' ELSE 'no' END as has_key FROM ${t("options")} WHERE option_name = '${escSql(keyOpt)}' LIMIT 1`);
        const statusMatch = statusResult.match(/(valid|invalid|expired|active|inactive)/i);
        const keyMatch = hasKey.match(/(yes|no)/i);
        results.push(`${name}: ${statusMatch ? statusMatch[1] : "not found"} (key: ${keyMatch ? keyMatch[1] : "not set"})`);
      }
      return ok(results.join("\n"));
    }
  );
}
