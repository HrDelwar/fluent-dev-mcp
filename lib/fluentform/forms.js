import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_forms",
    "List FluentForm forms with stats, get form fields/structure, or form settings.",
    {
      action: z.enum(["list", "fields", "settings", "notifications", "stats"]),
      form_id: z.coerce.number().optional(),
      type: z.string().optional().describe("Filter by form type: form (regular), conversational. Also filters by is_conversion_form meta."),
      status: z.string().optional().describe("Filter by form status: published, unpublished, draft"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, form_id, type, status, limit }) => {
      const lim = safeInt(limit) || 25;
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "list": {
          let where = "1=1";
          let join = "";
          if (type) {
            const safeType = safeIdentifier(type);
            if (safeType === "conversational") {
              // Match both: type column OR is_conversion_form meta
              join = `LEFT JOIN ${t("fluentform_form_meta")} cm ON cm.form_id = f.id AND cm.meta_key = 'is_conversion_form'`;
              where += ` AND (f.type = 'conversational' OR cm.value = 'yes')`;
            } else {
              // Regular forms: not conversational
              join = `LEFT JOIN ${t("fluentform_form_meta")} cm ON cm.form_id = f.id AND cm.meta_key = 'is_conversion_form'`;
              where += ` AND f.type != 'conversational' AND (cm.value IS NULL OR cm.value != 'yes')`;
            }
          }
          if (status) {
            where += ` AND f.status = '${escSql(safeIdentifier(status))}'`;
          }
          return ok(dbQuery(
            `SELECT f.id, f.title, f.type, f.status, f.created_at, f.updated_at,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) as submissions
             FROM ${t("fluentform_forms")} f ${join} WHERE ${where} ORDER BY f.id DESC LIMIT ${lim}`
          ));
        }
        case "fields":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT form_fields FROM ${t("fluentform_forms")} WHERE id = ${fid}`));
        case "settings":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT meta_key, value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key IN ('formSettings', 'advancedValidationSetting', 'form_extra_css_class') ORDER BY meta_key`));
        case "notifications":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT meta_key, value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key LIKE '%notification%' ORDER BY meta_key`));
        case "stats":
          return ok(dbQuery(
            `SELECT f.id, f.title,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) as total_submissions,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id AND s.status = 'unread') as unread,
             (SELECT COUNT(*) FROM ${t("fluentform_form_analytics")} a WHERE a.form_id = f.id) as total_views
             FROM ${t("fluentform_forms")} f WHERE f.status = 'published' ORDER BY total_submissions DESC LIMIT ${lim}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
