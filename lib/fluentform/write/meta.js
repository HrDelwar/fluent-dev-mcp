import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "ff_meta_write",
    "Write FluentForm meta: update/delete form meta, add confirmations, reset analytics, update scheduled actions.",
    {
      action: z.enum([
        "update",
        "delete",
        "add_confirmation",
        "reset_analytics",
        "update_scheduled_action",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID"),
      action_id: z.coerce.number().optional().describe("Scheduled action ID"),
      meta_key: z.string().optional().describe("Meta key: notifications, confirmations, postFeeds, formSettings, advancedValidationSetting, form_extra_css_class"),
      meta_value: z.string().optional().describe("Meta value"),
      confirmation_json: z.string().optional().describe("Confirmation config JSON"),
      status: z.string().optional().describe("Status for scheduled action (pending, processing, complete, failed)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = input.form_id ? safeInt(input.form_id) : null;
      const aid = input.action_id ? safeInt(input.action_id) : null;

      switch (input.action) {
        case "update": {
          if (!fid) return err("form_id required");
          if (!input.meta_key || !input.meta_value) return err("meta_key and meta_value required");
          const mk = escSql(input.meta_key);
          const mv = escSql(input.meta_value);
          const existing = dbQuery(`SELECT id FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = '${mk}' LIMIT 1`);
          if (existing.match(/\d+/)) {
            dbWrite(`UPDATE ${t("fluentform_form_meta")} SET value = '${mv}' WHERE form_id = ${fid} AND meta_key = '${mk}'`);
          } else {
            dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${fid}, '${mk}', '${mv}')`);
          }
          return ok(`Form ${fid} meta '${input.meta_key}' updated.`);
        }

        case "delete": {
          if (!fid) return err("form_id required");
          if (!input.meta_key) return err("meta_key required");
          const mk = escSql(input.meta_key);
          dbWrite(`DELETE FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = '${mk}'`);
          return ok(`Form ${fid} meta '${input.meta_key}' deleted.`);
        }

        case "add_confirmation": {
          if (!fid) return err("form_id required");
          const conf = input.confirmation_json || JSON.stringify({
            redirectTo: "samePage",
            messageToShow: "Thank you for your submission!",
            samePageFormBehavior: "hide_form",
          });
          const mk = "confirmations";
          const val = escSql(conf);
          const existingRow = dbQuery(`SELECT id FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = '${mk}' LIMIT 1`);
          if (existingRow.match(/\d+/)) {
            dbWrite(`UPDATE ${t("fluentform_form_meta")} SET value = '${val}' WHERE form_id = ${fid} AND meta_key = '${mk}'`);
          } else {
            dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${fid}, '${mk}', '${val}')`);
          }
          return ok(`Confirmation settings updated for form ${fid}.`);
        }

        case "reset_analytics": {
          if (!fid) return err("form_id required");
          dbWrite(`DELETE FROM ${t("fluentform_form_analytics")} WHERE form_id = ${fid}`);
          return ok(`Analytics data cleared for form ${fid}.`);
        }

        case "update_scheduled_action": {
          if (!aid) return err("action_id required");
          if (!input.status) return err("status required (pending, processing, complete, failed)");
          dbWrite(`UPDATE ${t("ff_scheduled_actions")} SET status = '${safeIdentifier(input.status)}' WHERE id = ${aid}`);
          return ok(`Scheduled action ${aid} status updated to: ${input.status}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
