import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcom_post_write",
    "Write to FluentCommunity posts: update status or delete posts (including reactions and comments).",
    {
      action: z.enum(["update_status", "delete"]),
      post_id: z.coerce.number().describe("Post ID"),
      status: z.string().optional().describe("Post status: published, pending, draft, reported, trashed"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const postId = safeInt(input.post_id);
      if (!postId) return err("Invalid post_id");

      switch (input.action) {
        case "update_status": {
          if (!input.status) return err("status is required");
          const status = safeIdentifier(input.status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcom_posts")} SET status = '${escSql(status)}', updated_at = '${ts}' WHERE id = ${postId}`
          );
          const result = dbQuery(
            `SELECT id, title, status, updated_at FROM ${t("fcom_posts")} WHERE id = ${postId}`
          );
          return ok(`Post status updated:\n${result}`);
        }

        case "delete": {
          // Delete reactions for this post
          dbWrite(`DELETE FROM ${t("fcom_reactions")} WHERE object_id = ${postId} AND object_type = 'post'`);
          // Delete comments for this post
          dbWrite(`DELETE FROM ${t("fcom_comments")} WHERE post_id = ${postId}`);
          // Delete the post itself
          dbWrite(`DELETE FROM ${t("fcom_posts")} WHERE id = ${postId}`);
          return ok(`Post ${postId} and its reactions/comments have been deleted.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
