import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_payments",
    "Query FluentForm payment data: transactions, subscriptions, order items.",
    {
      action: z.enum(["transactions", "subscriptions", "order_items", "failed", "by_submission"]),
      form_id: z.coerce.number().optional(),
      submission_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, form_id, submission_id, limit }) => {
      const lim = safeInt(limit) || 20;
      const fid = form_id ? safeInt(form_id) : null;
      const sid = submission_id ? safeInt(submission_id) : null;

      switch (action) {
        case "transactions": {
          let where = "1=1";
          if (fid) where += ` AND form_id = ${fid}`;
          return ok(dbQuery(`SELECT id, submission_id, form_id, transaction_type, payment_method, charge_id, payment_total, status, created_at FROM ${t("fluentform_transactions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "subscriptions": {
          let where = "1=1";
          if (fid) where += ` AND form_id = ${fid}`;
          return ok(dbQuery(`SELECT id, submission_id, form_id, payment_method, recurring_amount, bill_times, bill_count, status, created_at FROM ${t("fluentform_subscriptions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "order_items": {
          let where = "1=1";
          if (fid) where += ` AND form_id = ${fid}`;
          if (sid) where += ` AND submission_id = ${sid}`;
          return ok(dbQuery(`SELECT * FROM ${t("fluentform_order_items")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "failed": {
          let where = "status IN ('failed', 'refunded', 'cancelled')";
          if (fid) where += ` AND form_id = ${fid}`;
          return ok(dbQuery(`SELECT id, submission_id, form_id, payment_method, charge_id, payment_total, status, created_at FROM ${t("fluentform_transactions")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "by_submission": {
          if (!sid) return err("submission_id required");
          const txn = dbQuery(`SELECT * FROM ${t("fluentform_transactions")} WHERE submission_id = ${sid}`);
          const sub = dbQuery(`SELECT * FROM ${t("fluentform_subscriptions")} WHERE submission_id = ${sid}`);
          const items = dbQuery(`SELECT * FROM ${t("fluentform_order_items")} WHERE submission_id = ${sid}`);
          return ok(`=== TRANSACTIONS ===\n${txn}\n\n=== SUBSCRIPTIONS ===\n${sub}\n\n=== ORDER ITEMS ===\n${items}`);
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
