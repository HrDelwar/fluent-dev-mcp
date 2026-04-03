import { dbQuery, t, z, ok, err, escSql, safeInt } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "ff_integration_write",
    "Write FluentForm integration feeds: add or delete integration feeds (webhook, mailchimp, hubspot, etc).",
    {
      action: z.enum(["add_feed", "delete_feed"]),
      form_id: z.coerce.number().describe("Form ID"),
      integration_name: z.string().optional().describe("Integration name: webhook, mailchimp, hubspot, activecampaign, drip, convertkit, getresponse, moosend, sendinblue, zapier, slack, telegram"),
      integration_json: z.string().optional().describe('Integration feed JSON: {name, enabled:bool, conditionals:{status:bool,type:"all"}, ...provider-specific fields}'),
      meta_key: z.string().optional().describe("Meta key for delete. Pattern: _fluentform_{name}_feed (e.g. _fluentform_webhook_feed, _fluentform_mailchimp_feed)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = safeInt(input.form_id);
      if (!fid) return err("form_id required");
      const ts = now();

      switch (input.action) {
        case "add_feed": {
          const name = escSql(input.integration_name || "webhook");
          const feed = input.integration_json || JSON.stringify({
            name: `Test ${input.integration_name || "webhook"} Integration`,
            enabled: true,
            conditionals: { status: false, type: "all" },
          });
          const mk = `_fluentform_${escSql(input.integration_name || "webhook")}_feed`;
          const val = escSql(feed);
          dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${fid}, '${mk}', '${val}')`);
          return ok(`Integration feed '${input.integration_name || "webhook"}' added to form ${fid}.`);
        }

        case "delete_feed": {
          if (!input.meta_key) return err("meta_key required (e.g. _fluentform_webhook_feed)");
          const mk = escSql(input.meta_key);
          dbWrite(`DELETE FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = '${mk}'`);
          return ok(`Integration feed '${input.meta_key}' deleted from form ${fid}.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
