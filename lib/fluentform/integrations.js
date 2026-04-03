import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_integrations",
    "Inspect FluentForm integrations per form: notifications, webhooks, CRM connections.",
    {
      action: z.enum(["list", "feeds", "global_settings"]),
      form_id: z.coerce.number().optional(),
    },
    async ({ action, form_id }) => {
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "list":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT meta_key, LEFT(value, 200) as value_preview FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key LIKE '_fluentform_%' ORDER BY meta_key`));
        case "feeds":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT meta_key, value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key IN ('notifications', 'confirmations') ORDER BY meta_key`));
        case "global_settings":
          return ok(dbQuery(`SELECT option_name, LEFT(option_value, 500) as value FROM ${t("options")} WHERE option_name LIKE '_fluentform_global%' ORDER BY option_name`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
