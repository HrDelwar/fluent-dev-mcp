import { dbQuery, t, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcom_feeds",
    "Query Fluent Community feeds/posts: list posts, engagement stats, moderation queue.",
    {
      action: z.enum(["list", "detail", "engagement", "by_user", "moderation"]),
      space_id: z.coerce.number().optional(),
      post_id: z.coerce.number().optional(),
      user_id: z.coerce.number().optional(),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, space_id, post_id, user_id, limit }) => {
      const lim = safeInt(limit) || 20;
      const spid = space_id ? safeInt(space_id) : null;
      const pid = post_id ? safeInt(post_id) : null;
      const uid = user_id ? safeInt(user_id) : null;

      switch (action) {
        case "list": {
          let where = "1=1";
          if (spid) where += ` AND p.space_id = ${spid}`;
          return ok(dbQuery(
            `SELECT p.id, p.title, p.type, p.content_type, p.status, p.space_id, p.user_id, p.comments_count, p.reactions_count, p.created_at
             FROM ${t("fcom_posts")} p WHERE ${where} ORDER BY p.id DESC LIMIT ${lim}`
          ));
        }
        case "detail":
          if (!pid) return err("post_id required");
          return ok(dbQuery(`SELECT * FROM ${t("fcom_posts")} WHERE id = ${pid}`));
        case "engagement": {
          if (!pid) return err("post_id required");
          const reactions = dbQuery(`SELECT reaction_type, COUNT(*) as count FROM ${t("fcom_post_reactions")} WHERE object_id = ${pid} GROUP BY reaction_type`);
          const comments = dbQuery(`SELECT id, user_id, message, created_at FROM ${t("fcom_post_comments")} WHERE post_id = ${pid} ORDER BY id DESC LIMIT ${lim}`);
          return ok(`=== REACTIONS ===\n${reactions}\n\n=== COMMENTS ===\n${comments}`);
        }
        case "by_user":
          if (!uid) return err("user_id required");
          return ok(dbQuery(`SELECT id, title, type, space_id, comments_count, reactions_count, created_at FROM ${t("fcom_posts")} WHERE user_id = ${uid} ORDER BY id DESC LIMIT ${lim}`));
        case "moderation":
          return ok(dbQuery(`SELECT p.id, p.title, p.type, p.status, p.user_id, p.space_id, p.created_at FROM ${t("fcom_posts")} p WHERE p.status IN ('pending', 'reported') ORDER BY p.id DESC LIMIT ${lim}`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
