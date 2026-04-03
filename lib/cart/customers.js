import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcart_customers",
    "Query Fluent Cart customers: list, detail with addresses, lifetime value.",
    {
      action: z.enum(["list", "detail", "top_by_value", "search"]),
      customer_id: z.coerce.number().optional(),
      search: z.string().optional().describe("Search by name or email"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, customer_id, search, limit }) => {
      const lim = safeInt(limit) || 25;
      const cid = customer_id ? safeInt(customer_id) : null;

      switch (action) {
        case "list":
          return ok(dbQuery(`SELECT id, user_id, first_name, last_name, email, total_order_count, total_order_value, status, created_at FROM ${t("fct_customers")} ORDER BY id DESC LIMIT ${lim}`));
        case "detail": {
          if (!cid) return err("customer_id required");
          const cust = dbQuery(`SELECT * FROM ${t("fct_customers")} WHERE id = ${cid}`);
          const addr = dbQuery(`SELECT * FROM ${t("fct_customer_addresses")} WHERE customer_id = ${cid}`);
          const meta = dbQuery(`SELECT meta_key, meta_value FROM ${t("fct_customer_meta")} WHERE customer_id = ${cid}`);
          return ok(`=== CUSTOMER ===\n${cust}\n\n=== ADDRESSES ===\n${addr}\n\n=== META ===\n${meta}`);
        }
        case "top_by_value":
          return ok(dbQuery(`SELECT id, first_name, last_name, email, total_order_count, total_order_value FROM ${t("fct_customers")} ORDER BY total_order_value DESC LIMIT ${lim}`));
        case "search": {
          if (!search) return err("search text required");
          const s = escSql(search);
          return ok(dbQuery(`SELECT id, user_id, first_name, last_name, email, total_order_count, total_order_value FROM ${t("fct_customers")} WHERE first_name LIKE '%${s}%' OR last_name LIKE '%${s}%' OR email LIKE '%${s}%' LIMIT ${lim}`));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
