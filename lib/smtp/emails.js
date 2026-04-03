import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fsmtp_emails",
    "Fluent SMTP email logs: sent, failed, delivery debugging, resend status.",
    {
      action: z.enum(["recent", "failed", "by_to", "by_subject", "stats"]),
      to: z.string().optional().describe("Filter by recipient email"),
      subject: z.string().optional().describe("Search in subject"),
      days: z.coerce.number().optional().default(7),
      limit: z.coerce.number().optional().default(30),
    },
    async ({ action, to, subject, days, limit }) => {
      const lim = safeInt(limit) || 30;
      const d = safeInt(days) || 7;

      switch (action) {
        case "recent":
          return ok(dbQuery(
            `SELECT id, \`to\`, \`from\`, subject, status, retries, resent_count, source, created_at
             FROM ${t("fsmpt_email_logs")}
             WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             ORDER BY id DESC LIMIT ${lim}`
          ));
        case "failed":
          return ok(dbQuery(
            `SELECT id, \`to\`, \`from\`, subject, status, response, retries, created_at
             FROM ${t("fsmpt_email_logs")}
             WHERE status != 'sent' AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             ORDER BY id DESC LIMIT ${lim}`
          ));
        case "by_to": {
          if (!to) return err("to email required");
          return ok(dbQuery(
            `SELECT id, \`to\`, subject, status, retries, resent_count, created_at
             FROM ${t("fsmpt_email_logs")}
             WHERE \`to\` LIKE '%${escSql(to)}%'
             ORDER BY id DESC LIMIT ${lim}`
          ));
        }
        case "by_subject": {
          if (!subject) return err("subject required");
          return ok(dbQuery(
            `SELECT id, \`to\`, subject, status, retries, created_at
             FROM ${t("fsmpt_email_logs")}
             WHERE subject LIKE '%${escSql(subject)}%'
             ORDER BY id DESC LIMIT ${lim}`
          ));
        }
        case "stats":
          return ok(dbQuery(
            `SELECT status, COUNT(*) as count
             FROM ${t("fsmpt_email_logs")}
             WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)
             GROUP BY status`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
