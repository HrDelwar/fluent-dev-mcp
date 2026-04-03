import { dbQuery, t, z, ok, err, escSql, safeInt, safeDate } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_submissions",
    "Query FluentForm submissions. List, search, detail with meta.",
    {
      action: z.enum(["list", "detail", "search", "count_by_status"]),
      form_id: z.coerce.number().optional(),
      submission_id: z.coerce.number().optional(),
      status: z.string().optional().describe("Submission status: unread, read, favourites, trashed"),
      search: z.string().optional(),
      date_from: z.string().optional(),
      date_to: z.string().optional(),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, form_id, submission_id, status, search, date_from, date_to, limit }) => {
      const lim = safeInt(limit) || 20;
      const fid = form_id ? safeInt(form_id) : null;
      const sid = submission_id ? safeInt(submission_id) : null;

      switch (action) {
        case "list": {
          if (!fid) return err("form_id required");
          let where = `form_id = ${fid}`;
          if (status) where += ` AND status = '${escSql(status)}'`;
          if (search) where += ` AND response LIKE '%${escSql(search)}%'`;
          const df = safeDate(date_from);
          const dt = safeDate(date_to);
          if (df) where += ` AND created_at >= '${df}'`;
          if (dt) where += ` AND created_at <= '${dt} 23:59:59'`;
          return ok(dbQuery(`SELECT id, serial_number, response, status, payment_status, created_at FROM ${t("fluentform_submissions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "detail": {
          if (!sid) return err("submission_id required");
          const sub = dbQuery(`SELECT * FROM ${t("fluentform_submissions")} WHERE id = ${sid}`);
          const meta = dbQuery(`SELECT meta_key, value FROM ${t("fluentform_submission_meta")} WHERE response_id = ${sid}`);
          const details = dbQuery(`SELECT field_name, field_value, sub_field_name FROM ${t("fluentform_entry_details")} WHERE submission_id = ${sid}`);
          return ok(`=== SUBMISSION ===\n${sub}\n\n=== META ===\n${meta}\n\n=== ENTRY DETAILS ===\n${details}`);
        }
        case "search": {
          if (!search) return err("search text required");
          let where = `response LIKE '%${escSql(search)}%'`;
          if (fid) where += ` AND form_id = ${fid}`;
          return ok(dbQuery(`SELECT id, form_id, serial_number, status, created_at FROM ${t("fluentform_submissions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "count_by_status":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT status, COUNT(*) as count FROM ${t("fluentform_submissions")} WHERE form_id = ${fid} GROUP BY status`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
