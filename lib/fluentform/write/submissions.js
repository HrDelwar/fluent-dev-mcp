import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "ff_submission_write",
    "Write FluentForm submissions: create, update status/response, delete, bulk create/delete.",
    {
      action: z.enum([
        "create",
        "update_status",
        "update_response",
        "delete",
        "bulk_create",
        "bulk_delete",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID"),
      submission_id: z.coerce.number().optional().describe("Submission ID (for update/delete)"),
      response_json: z.string().optional().describe("Submission response JSON. For bulk_create, use {n} as index placeholder"),
      status: z.string().optional().describe("Submission status: unread (default), read, favourites, trashed"),
      count: z.coerce.number().optional().describe("Number of submissions for bulk_create (default 5)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = input.form_id ? safeInt(input.form_id) : null;
      const sid = input.submission_id ? safeInt(input.submission_id) : null;
      const ts = now();

      switch (input.action) {
        case "create": {
          if (!fid) return err("form_id required");
          const response = input.response_json ? escSql(input.response_json) : escSql("{}");
          const st = safeIdentifier(input.status || "unread");
          dbWrite(
            `INSERT INTO ${t("fluentform_submissions")} (form_id, serial_number, response, source_url, status, user_id, created_at, updated_at)
             VALUES (${fid}, (SELECT COALESCE(MAX(serial_number), 0) + 1 FROM ${t("fluentform_submissions")} s2 WHERE s2.form_id = ${fid}), '${response}', 'mcp-test', '${st}', 0, '${ts}', '${ts}')`
          );
          return ok(`Submission created:\n${dbQuery(`SELECT id, form_id, serial_number, status, created_at FROM ${t("fluentform_submissions")} WHERE form_id = ${fid} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "update_status": {
          if (!sid) return err("submission_id required");
          if (!input.status) return err("status required");
          dbWrite(`UPDATE ${t("fluentform_submissions")} SET status = '${safeIdentifier(input.status)}', updated_at = '${ts}' WHERE id = ${sid}`);
          return ok(`Submission ${sid} status updated to: ${input.status}`);
        }

        case "update_response": {
          if (!sid) return err("submission_id required");
          if (!input.response_json) return err("response_json required");
          dbWrite(`UPDATE ${t("fluentform_submissions")} SET response = '${escSql(input.response_json)}', updated_at = '${ts}' WHERE id = ${sid}`);
          return ok(`Submission ${sid} response updated.`);
        }

        case "delete": {
          if (!sid) return err("submission_id required");
          dbWrite(`DELETE FROM ${t("fluentform_entry_details")} WHERE submission_id = ${sid}`);
          dbWrite(`DELETE FROM ${t("fluentform_submission_meta")} WHERE response_id = ${sid}`);
          dbWrite(`DELETE FROM ${t("fluentform_submissions")} WHERE id = ${sid}`);
          return ok(`Submission ${sid} and related data deleted.`);
        }

        case "bulk_create": {
          if (!fid) return err("form_id required");
          const n = safeInt(input.count || 5) || 5;
          const st = safeIdentifier(input.status || "unread");
          const baseResponse = input.response_json || '{"names":"Test User {n}","email":"test{n}@example.com"}';

          // Get current max serial number
          const maxResult = dbQuery(`SELECT COALESCE(MAX(serial_number), 0) as mx FROM ${t("fluentform_submissions")} WHERE form_id = ${fid}`);
          const maxMatch = maxResult.match(/(\d+)/);
          let serial = maxMatch ? parseInt(maxMatch[1], 10) : 0;

          for (let i = 1; i <= n; i++) {
            serial++;
            const response = escSql(baseResponse.replace(/\{n\}/g, String(i)));
            dbWrite(
              `INSERT INTO ${t("fluentform_submissions")} (form_id, serial_number, response, source_url, status, user_id, created_at, updated_at)
               VALUES (${fid}, ${serial}, '${response}', 'mcp-test', '${st}', 0, '${ts}', '${ts}')`
            );
          }
          return ok(`${n} submissions created for form ${fid}.\n${dbQuery(`SELECT id, serial_number, status FROM ${t("fluentform_submissions")} WHERE form_id = ${fid} ORDER BY id DESC LIMIT ${n}`)}`);
        }

        case "bulk_delete": {
          if (!fid) return err("form_id required");
          dbWrite(`DELETE FROM ${t("fluentform_submission_meta")} WHERE response_id IN (SELECT id FROM ${t("fluentform_submissions")} WHERE form_id = ${fid})`);
          dbWrite(`DELETE FROM ${t("fluentform_entry_details")} WHERE form_id = ${fid}`);
          dbWrite(`DELETE FROM ${t("fluentform_submissions")} WHERE form_id = ${fid}`);
          return ok(`All submissions and related data deleted for form ${fid}.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
