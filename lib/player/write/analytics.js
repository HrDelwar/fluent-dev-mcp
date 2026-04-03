import { z, ok, err, dbQuery, t, safeInt } from "../../wp.js";
import { requireConfirm, dbWrite } from "../../shared.js";

export function register(server) {
  server.tool(
    "fp_analytics_write",
    "Write to FluentPlayer analytics: clear visit data for a media item.",
    {
      action: z.enum(["clear_visits"]),
      media_id: z.coerce.number().describe("Media post ID"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const mediaId = safeInt(input.media_id);
      if (!mediaId) return err("Invalid media_id");

      switch (input.action) {
        case "clear_visits": {
          // Count before deleting
          const countResult = dbQuery(
            `SELECT COUNT(*) as cnt FROM ${t("flp_visits")} WHERE media_id = ${mediaId}`
          );
          dbWrite(
            `DELETE FROM ${t("flp_visits")} WHERE media_id = ${mediaId}`
          );
          return ok(`Visits cleared for media ${mediaId}.\nPrevious count:\n${countResult}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
