import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcom_member_write",
    "Write to FluentCommunity members: add or remove members from spaces.",
    {
      action: z.enum(["add_to_space", "remove_from_space"]),
      space_id: z.coerce.number().describe("Space ID"),
      user_id: z.coerce.number().describe("User ID"),
      role: z.string().optional().default("member").describe("Role in space: member (default), moderator, admin"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const spaceId = safeInt(input.space_id);
      const userId = safeInt(input.user_id);
      if (!spaceId) return err("Invalid space_id");
      if (!userId) return err("Invalid user_id");

      switch (input.action) {
        case "add_to_space": {
          const role = safeIdentifier(input.role || "member");
          const ts = now();
          dbWrite(
            `INSERT INTO ${t("fcom_space_user")} (space_id, user_id, role, status, created_at, updated_at) ` +
            `VALUES (${spaceId}, ${userId}, '${escSql(role)}', 'active', '${ts}', '${ts}') ` +
            `ON DUPLICATE KEY UPDATE role = '${escSql(role)}', status = 'active', updated_at = '${ts}'`
          );
          const result = dbQuery(
            `SELECT space_id, user_id, role, status, updated_at FROM ${t("fcom_space_user")} WHERE space_id = ${spaceId} AND user_id = ${userId}`
          );
          return ok(`Member added to space:\n${result}`);
        }

        case "remove_from_space": {
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcom_space_user")} SET status = 'left', updated_at = '${ts}' WHERE space_id = ${spaceId} AND user_id = ${userId}`
          );
          const result = dbQuery(
            `SELECT space_id, user_id, role, status, updated_at FROM ${t("fcom_space_user")} WHERE space_id = ${spaceId} AND user_id = ${userId}`
          );
          return ok(`Member removed from space:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
