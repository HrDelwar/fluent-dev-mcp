import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcart_customer_write",
    "Write to FluentCart customers: update customer status.",
    {
      action: z.enum(["update_status"]),
      customer_id: z.coerce.number().describe("Customer ID"),
      status: z.string().optional().describe("Customer status: active, inactive, blocked"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const customerId = safeInt(input.customer_id);
      if (!customerId) return err("Invalid customer_id");

      switch (input.action) {
        case "update_status": {
          if (!input.status) return err("status is required");
          const status = safeIdentifier(input.status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcart_customers")} SET status = '${escSql(status)}', updated_at = '${ts}' WHERE id = ${customerId}`
          );
          const result = dbQuery(
            `SELECT id, email, status, updated_at FROM ${t("fcart_customers")} WHERE id = ${customerId}`
          );
          return ok(`Customer status updated:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
