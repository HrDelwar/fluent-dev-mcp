import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcart_order_write",
    "Write to FluentCart orders: update order status or add notes.",
    {
      action: z.enum(["update_status", "add_note"]),
      order_id: z.coerce.number().describe("Order ID"),
      status: z.string().optional().describe("Order status: pending, processing, completed, failed, cancelled, refunded"),
      note: z.string().optional().describe("Note content (for add_note)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const orderId = safeInt(input.order_id);
      if (!orderId) return err("Invalid order_id");

      switch (input.action) {
        case "update_status": {
          if (!input.status) return err("status is required");
          const status = safeIdentifier(input.status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcart_orders")} SET status = '${escSql(status)}', updated_at = '${ts}' WHERE id = ${orderId}`
          );
          const result = dbQuery(
            `SELECT id, status, total, updated_at FROM ${t("fcart_orders")} WHERE id = ${orderId}`
          );
          return ok(`Order status updated:\n${result}`);
        }

        case "add_note": {
          if (!input.note) return err("note is required");
          const ts = now();
          dbWrite(
            `INSERT INTO ${t("fcart_order_notes")} (order_id, note, created_at, updated_at) ` +
            `VALUES (${orderId}, '${escSql(input.note)}', '${ts}', '${ts}')`
          );
          const result = dbQuery(
            `SELECT id, order_id, note, created_at FROM ${t("fcart_order_notes")} WHERE order_id = ${orderId} ORDER BY id DESC LIMIT 1`
          );
          return ok(`Note added to order:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
