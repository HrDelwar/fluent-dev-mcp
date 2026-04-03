import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcrm_campaigns",
    "Query FluentCRM campaigns: list, stats, email logs, failed deliveries.",
    {
      action: z.enum(["list", "detail", "emails", "failed_emails", "stats"]),
      campaign_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, campaign_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const cid = campaign_id ? safeInt(campaign_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(`SELECT id, title, status, type, email_subject, scheduled_at, created_at, updated_at FROM ${t("fc_campaigns")} ORDER BY id DESC LIMIT ${lim}`));
        case "detail": {
          if (!cid) return err("campaign_id required");
          const campaign = dbQuery(`SELECT * FROM ${t("fc_campaigns")} WHERE id = ${cid}`);
          const stats = dbQuery(
            `SELECT status, COUNT(*) as count FROM ${t("fc_campaign_emails")} WHERE campaign_id = ${cid} GROUP BY status`
          );
          return ok(`=== CAMPAIGN ===\n${campaign}\n\n=== EMAIL STATS ===\n${stats}`);
        }
        case "emails": {
          if (!cid) return err("campaign_id required");
          return ok(dbQuery(`SELECT id, subscriber_id, email_address, status, scheduled_at, updated_at FROM ${t("fc_campaign_emails")} WHERE campaign_id = ${cid} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "failed_emails": {
          let where = "status IN ('failed', 'bounced')";
          if (cid) where += ` AND campaign_id = ${cid}`;
          return ok(dbQuery(`SELECT id, campaign_id, subscriber_id, email_address, status, note, updated_at FROM ${t("fc_campaign_emails")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "stats":
          return ok(dbQuery(
            `SELECT c.id, c.title, c.status,
             (SELECT COUNT(*) FROM ${t("fc_campaign_emails")} e WHERE e.campaign_id = c.id) as total,
             (SELECT COUNT(*) FROM ${t("fc_campaign_emails")} e WHERE e.campaign_id = c.id AND e.status = 'sent') as sent,
             (SELECT COUNT(*) FROM ${t("fc_campaign_emails")} e WHERE e.campaign_id = c.id AND e.status = 'failed') as failed
             FROM ${t("fc_campaigns")} c ORDER BY c.id DESC LIMIT ${lim}`
          ));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
