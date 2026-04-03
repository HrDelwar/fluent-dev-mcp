import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "acf_fields",
    "Query ACF field groups and fields. Use 'groups' first to discover available groups, then 'fields_by_group' or 'fields_by_post_type' to get field names for use in acf_values/acf_post_write/acf_user_write.",
    {
      action: z.enum(["groups", "fields_by_group", "fields_by_post_type", "user_fields", "field_detail"]),
      group_id: z.coerce.number().optional().describe("ACF field group post ID"),
      post_type: z.string().optional().describe("WordPress post type slug: post, page, or custom types. Use wp_cli 'post-type list' to discover"),
      field_name: z.string().optional().describe("ACF field name (from post_excerpt column). Use 'groups' or 'fields_by_post_type' action to discover field names first"),
    },
    async ({ action, group_id, post_type, field_name }) => {
      const gid = group_id ? safeInt(group_id) : null;

      switch (action) {
        case "groups":
          return ok(dbQuery(
            `SELECT p.ID, p.post_title as group_name, p.post_status, p.post_content as config,
             (SELECT COUNT(*) FROM ${t("posts")} f WHERE f.post_parent = p.ID AND f.post_type = 'acf-field') as field_count
             FROM ${t("posts")} p
             WHERE p.post_type = 'acf-field-group'
             ORDER BY p.menu_order, p.post_title`
          ));

        case "fields_by_group": {
          if (!gid) return err("group_id required");
          const group = dbQuery(`SELECT post_title FROM ${t("posts")} WHERE ID = ${gid} AND post_type = 'acf-field-group'`);
          const fields = dbQuery(
            `SELECT p.ID, p.post_title as label, p.post_excerpt as field_name, p.menu_order,
             SUBSTRING_INDEX(SUBSTRING_INDEX(p.post_content, '"type";s:', -1), ';', 2) as field_type_raw
             FROM ${t("posts")} p
             WHERE p.post_parent = ${gid} AND p.post_type = 'acf-field'
             ORDER BY p.menu_order`
          );
          return ok(`=== GROUP: ${group.split("\n").pop()?.trim() || gid} ===\n${fields}`);
        }

        case "fields_by_post_type": {
          if (!post_type) return err("post_type required");
          const groups = dbQuery(
            `SELECT p.ID, p.post_title as group_name
             FROM ${t("posts")} p
             WHERE p.post_type = 'acf-field-group'
             AND p.post_status = 'publish'
             AND p.post_content LIKE '%${escSql(post_type)}%'`
          );
          const allFields = dbQuery(
            `SELECT f.ID, f.post_title as label, f.post_excerpt as field_name, g.post_title as group_name,
             SUBSTRING_INDEX(SUBSTRING_INDEX(f.post_content, '"type";s:', -1), ';', 2) as field_type_raw
             FROM ${t("posts")} f
             JOIN ${t("posts")} g ON g.ID = f.post_parent
             WHERE f.post_type = 'acf-field'
             AND g.post_type = 'acf-field-group'
             AND g.post_status = 'publish'
             AND g.post_content LIKE '%${escSql(post_type)}%'
             ORDER BY g.post_title, f.menu_order`
          );
          return ok(`=== GROUPS FOR POST TYPE: ${post_type} ===\n${groups}\n\n=== FIELDS ===\n${allFields}`);
        }

        case "user_fields":
          return ok(dbQuery(
            `SELECT f.ID, f.post_title as label, f.post_excerpt as field_name, g.post_title as group_name,
             SUBSTRING_INDEX(SUBSTRING_INDEX(f.post_content, '"type";s:', -1), ';', 2) as field_type_raw
             FROM ${t("posts")} f
             JOIN ${t("posts")} g ON g.ID = f.post_parent
             WHERE f.post_type = 'acf-field'
             AND g.post_type = 'acf-field-group'
             AND g.post_status = 'publish'
             AND (g.post_content LIKE '%user_form%' OR g.post_content LIKE '%user_role%')
             ORDER BY g.post_title, f.menu_order`
          ));

        case "field_detail": {
          if (!field_name) return err("field_name required");
          return ok(dbQuery(
            `SELECT p.ID, p.post_title as label, p.post_excerpt as field_name, p.post_content as full_config,
             pp.post_title as group_name, pp.ID as group_id
             FROM ${t("posts")} p
             JOIN ${t("posts")} pp ON pp.ID = p.post_parent
             WHERE p.post_type = 'acf-field'
             AND p.post_excerpt = '${escSql(field_name)}'`
          ));
        }

        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
