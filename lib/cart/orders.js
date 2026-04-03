import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcart_orders",
    "Query Fluent Cart orders: list, detail with items/transactions, refunds, downloads.",
    {
      action: z.enum(["list", "detail", "by_customer", "refunds", "recent_failed"]),
      order_id: z.coerce.number().optional(),
      customer_id: z.coerce.number().optional(),
      status: z.string().optional().describe("Filter: completed, pending, processing, refunded, cancelled"),
      days: z.coerce.number().optional().default(0).describe("Lookback days (0 = all time)"),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, order_id, customer_id, status, days, limit }) => {
      const lim = safeInt(limit) || 20;
      const oid = order_id ? safeInt(order_id) : null;
      const cid = customer_id ? safeInt(customer_id) : null;
      const d = safeInt(days);

      switch (action) {
        case "list": {
          let where = "1=1";
          if (d > 0) where += ` AND created_at >= DATE_SUB(NOW(), INTERVAL ${d} DAY)`;
          if (status) where += ` AND status = '${escSql(status)}'`;
          if (cid) where += ` AND customer_id = ${cid}`;
          return ok(dbQuery(`SELECT id, customer_id, status, payment_method, total, currency, created_at FROM ${t("fct_orders")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "detail": {
          if (!oid) return err("order_id required");
          const order = dbQuery(`SELECT * FROM ${t("fct_orders")} WHERE id = ${oid}`);
          const items = dbQuery(`SELECT * FROM ${t("fct_order_items")} WHERE order_id = ${oid}`);
          const txns = dbQuery(`SELECT * FROM ${t("fct_order_transactions")} WHERE order_id = ${oid}`);
          const addr = dbQuery(`SELECT * FROM ${t("fct_order_addresses")} WHERE order_id = ${oid}`);
          const meta = dbQuery(`SELECT meta_key, meta_value FROM ${t("fct_order_meta")} WHERE order_id = ${oid}`);
          return ok(`=== ORDER ===\n${order}\n\n=== ITEMS ===\n${items}\n\n=== TRANSACTIONS ===\n${txns}\n\n=== ADDRESSES ===\n${addr}\n\n=== META ===\n${meta}`);
        }
        case "by_customer":
          if (!cid) return err("customer_id required");
          return ok(dbQuery(`SELECT id, status, payment_method, total, currency, created_at FROM ${t("fct_orders")} WHERE customer_id = ${cid} ORDER BY id DESC LIMIT ${lim}`));
        case "refunds":
          return ok(dbQuery(`SELECT id, order_id, operation_type, amount, note, created_at FROM ${t("fct_order_operations")} WHERE operation_type = 'refund' ORDER BY id DESC LIMIT ${lim}`));
        case "recent_failed": {
          const failDays = d > 0 ? d : 30;
          return ok(dbQuery(`SELECT id, customer_id, status, payment_method, total, created_at FROM ${t("fct_orders")} WHERE status IN ('failed', 'cancelled') AND created_at >= DATE_SUB(NOW(), INTERVAL ${failDays} DAY) ORDER BY id DESC LIMIT ${lim}`));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
