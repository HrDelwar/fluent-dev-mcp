import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "acf_values",
    "Get ACF field values for a specific post or user. Use acf_fields tool first to discover available field names.",
    {
      action: z.enum(["post_values", "user_values", "all_posts_with_field"]),
      post_id: z.coerce.number().optional().describe("WordPress post ID"),
      user_id: z.coerce.number().optional().describe("WordPress user ID"),
      field_name: z.string().optional().describe("ACF field name. Use acf_fields 'groups' or 'fields_by_post_type' to discover available names"),
      post_type: z.string().optional().describe("WordPress post type slug: post, page, or custom. Use wp_cli 'post-type list' to discover"),
      limit: z.coerce.number().optional().default(20),
    },
    async ({ action, post_id, user_id, field_name, post_type, limit }) => {
      const pid = post_id ? safeInt(post_id) : null;
      const uid = user_id ? safeInt(user_id) : null;
      const lim = safeInt(limit) || 20;

      switch (action) {
        case "post_values": {
          if (!pid) return err("post_id required");
          if (field_name) {
            const fn = escSql(field_name);
            return ok(dbQuery(
              `SELECT meta_key, meta_value FROM ${t("postmeta")}
               WHERE post_id = ${pid} AND (meta_key = '${fn}' OR meta_key = '_${fn}')
               ORDER BY meta_key`
            ));
          }
          return ok(dbQuery(
            `SELECT pm.meta_key, pm.meta_value, ref.meta_value as acf_field_key
             FROM ${t("postmeta")} pm
             LEFT JOIN ${t("postmeta")} ref ON ref.post_id = pm.post_id AND ref.meta_key = CONCAT('_', pm.meta_key)
             WHERE pm.post_id = ${pid}
             AND pm.meta_key NOT LIKE '\\_%'
             AND EXISTS (SELECT 1 FROM ${t("postmeta")} r WHERE r.post_id = pm.post_id AND r.meta_key = CONCAT('_', pm.meta_key) AND r.meta_value LIKE 'field_%')
             ORDER BY pm.meta_key`
          ));
        }

        case "user_values": {
          if (!uid) return err("user_id required");
          if (field_name) {
            const fn = escSql(field_name);
            return ok(dbQuery(
              `SELECT meta_key, meta_value FROM ${t("usermeta")}
               WHERE user_id = ${uid} AND (meta_key = '${fn}' OR meta_key = '_${fn}')
               ORDER BY meta_key`
            ));
          }
          return ok(dbQuery(
            `SELECT um.meta_key, um.meta_value, ref.meta_value as acf_field_key
             FROM ${t("usermeta")} um
             LEFT JOIN ${t("usermeta")} ref ON ref.user_id = um.user_id AND ref.meta_key = CONCAT('_', um.meta_key)
             WHERE um.user_id = ${uid}
             AND um.meta_key NOT LIKE '\\_%'
             AND EXISTS (SELECT 1 FROM ${t("usermeta")} r WHERE r.user_id = um.user_id AND r.meta_key = CONCAT('_', um.meta_key) AND r.meta_value LIKE 'field_%')
             ORDER BY um.meta_key`
          ));
        }

        case "all_posts_with_field": {
          if (!field_name) return err("field_name required");
          const fn = escSql(field_name);
          let join = "";
          let where = "";
          if (post_type) {
            join = `JOIN ${t("posts")} p ON p.ID = pm.post_id`;
            where = `AND p.post_type = '${escSql(post_type)}'`;
          }
          return ok(dbQuery(
            `SELECT pm.post_id, pm.meta_value as value
             ${post_type ? `, p.post_title, p.post_type` : ""}
             FROM ${t("postmeta")} pm
             ${join}
             WHERE pm.meta_key = '${fn}' ${where}
             ORDER BY pm.post_id DESC LIMIT ${lim}`
          ));
        }

        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
