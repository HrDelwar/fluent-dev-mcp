import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcrm_automations",
    "Query FluentCRM automations: funnels, sequences, subscriber progress, metrics.",
    {
      action: z.enum(["list", "detail", "subscribers", "metrics"]),
      funnel_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, funnel_id, limit }) => {
      const lim = safeInt(limit) || 25;
      const fid = funnel_id ? safeInt(funnel_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(`SELECT id, title, trigger_name, status, conditions, created_at, updated_at FROM ${t("fc_funnels")} ORDER BY id DESC LIMIT ${lim}`));
        case "detail": {
          if (!fid) return err("funnel_id required");
          const funnel = dbQuery(`SELECT * FROM ${t("fc_funnels")} WHERE id = ${fid}`);
          const sequences = dbQuery(`SELECT id, action_name, title, status, type, sequence, delay, created_at FROM ${t("fc_funnel_sequences")} WHERE funnel_id = ${fid} ORDER BY sequence`);
          return ok(`=== FUNNEL ===\n${funnel}\n\n=== SEQUENCES ===\n${sequences}`);
        }
        case "subscribers": {
          if (!fid) return err("funnel_id required");
          return ok(dbQuery(
            `SELECT fs.id, fs.subscriber_id, s.email, fs.last_sequence_id, fs.next_sequence_id, fs.last_sequence_status, fs.status, fs.created_at
             FROM ${t("fc_funnel_subscribers")} fs
             JOIN ${t("fc_subscribers")} s ON s.id = fs.subscriber_id
             WHERE fs.funnel_id = ${fid} ORDER BY fs.id DESC LIMIT ${lim}`
          ));
        }
        case "metrics": {
          if (!fid) return err("funnel_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fc_funnel_metrics")} WHERE funnel_id = ${fid} ORDER BY id DESC LIMIT ${lim}`));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
