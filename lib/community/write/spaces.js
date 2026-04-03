import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcom_space_write",
    "Write to FluentCommunity spaces: update space status.",
    {
      action: z.enum(["update_status"]),
      space_id: z.coerce.number().describe("Space ID"),
      status: z.string().optional().describe("Space status: active, draft, archived"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const spaceId = safeInt(input.space_id);
      if (!spaceId) return err("Invalid space_id");

      switch (input.action) {
        case "update_status": {
          if (!input.status) return err("status is required");
          const status = safeIdentifier(input.status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcom_spaces")} SET status = '${escSql(status)}', updated_at = '${ts}' WHERE id = ${spaceId}`
          );
          const result = dbQuery(
            `SELECT id, title, status, updated_at FROM ${t("fcom_spaces")} WHERE id = ${spaceId}`
          );
          return ok(`Space status updated:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
