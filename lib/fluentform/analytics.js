import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_analytics",
    "FluentForm analytics: form views, submissions over time, conversion rates.",
    {
      action: z.enum(["form_views", "submissions_over_time", "conversion_rates", "top_forms"]),
      form_id: z.coerce.number().optional(),
      days: z.coerce.number().optional().default(30),
      limit: z.coerce.number().optional().default(10),
    },
    async ({ action, form_id, days, limit }) => {
      const lim = safeInt(limit) || 10;
      const d = safeInt(days) || 30;
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "form_views":
          if (!fid) return err("form_id required");
          return ok(dbQuery(`SELECT source_url, platform, browser, city, count, created_at FROM ${t("fluentform_form_analytics")} WHERE form_id = ${fid} ORDER BY id DESC LIMIT ${lim}`));
        case "submissions_over_time": {
          let where = `created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)`;
          if (fid) where += ` AND form_id = ${fid}`;
          return ok(dbQuery(`SELECT DATE(created_at) as date, COUNT(*) as count FROM ${t("fluentform_submissions")} WHERE ${where} GROUP BY DATE(created_at) ORDER BY date DESC`));
        }
        case "conversion_rates":
          return ok(dbQuery(
            `SELECT f.id, f.title,
             (SELECT COUNT(*) FROM ${t("fluentform_form_analytics")} a WHERE a.form_id = f.id) as views,
             (SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) as submissions,
             ROUND((SELECT COUNT(*) FROM ${t("fluentform_submissions")} s WHERE s.form_id = f.id) * 100.0 / NULLIF((SELECT COUNT(*) FROM ${t("fluentform_form_analytics")} a WHERE a.form_id = f.id), 0), 1) as conversion_pct
             FROM ${t("fluentform_forms")} f WHERE f.status = 'published' ORDER BY submissions DESC LIMIT ${lim}`
          ));
        case "top_forms":
          return ok(dbQuery(`SELECT form_id, COUNT(*) as submissions FROM ${t("fluentform_submissions")} WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY) GROUP BY form_id ORDER BY submissions DESC LIMIT ${lim}`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
