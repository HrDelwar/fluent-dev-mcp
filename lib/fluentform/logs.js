import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_logs",
    "FluentForm application logs: errors, notifications, scheduled actions.",
    {
      action: z.enum(["recent", "errors", "by_form", "scheduled_actions"]),
      form_id: z.coerce.number().optional(),
      component: z.string().optional().describe("Log component filter: Payment, Slack, Mailchimp, email_notification, Zapier, Webhook, PostFeeds, UserRegistration"),
      limit: z.coerce.number().optional().default(30),
    },
    async ({ action, form_id, component, limit }) => {
      const lim = safeInt(limit) || 30;
      const fid = form_id ? safeInt(form_id) : null;

      switch (action) {
        case "recent":
          return ok(dbQuery(`SELECT id, parent_source_id, source_type, component, status, title, description, created_at FROM ${t("fluentform_logs")} ORDER BY id DESC LIMIT ${lim}`));
        case "errors":
          return ok(dbQuery(`SELECT id, parent_source_id, source_type, component, status, title, description, created_at FROM ${t("fluentform_logs")} WHERE status = 'failed' OR status = 'error' ORDER BY id DESC LIMIT ${lim}`));
        case "by_form": {
          if (!fid) return err("form_id required");
          let where = `parent_source_id = ${fid} AND source_type = 'submission_item'`;
          if (component) where += ` AND component = '${escSql(component)}'`;
          return ok(dbQuery(`SELECT id, status, component, title, description, created_at FROM ${t("fluentform_logs")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "scheduled_actions": {
          let where = "1=1";
          if (fid) where += ` AND origin_id = ${fid}`;
          return ok(dbQuery(`SELECT id, origin_id, action, status, data, retry_count, created_at, run_at FROM ${t("ff_scheduled_actions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
