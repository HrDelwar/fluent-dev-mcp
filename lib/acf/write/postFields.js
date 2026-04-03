import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

/**
 * Auto-detect the ACF field_key (e.g. field_abc123) for a given field name
 * by looking up acf-field posts.
 */
function getAcfFieldKey(fieldName) {
  const result = dbQuery(
    `SELECT post_name FROM ${t("posts")} WHERE post_type = 'acf-field' AND post_excerpt = '${escSql(fieldName)}' LIMIT 1`
  );
  const lines = result.trim().split("\n");
  if (lines.length > 1) {
    const key = lines[1]?.trim();
    if (key && key.startsWith("field_")) return key;
  }
  return null;
}

/**
 * Upsert a postmeta row: both the value and the ACF reference key (_fieldname).
 */
function upsertPostField(postId, fieldName, fieldValue) {
  const safeName = escSql(fieldName);
  const safeValue = escSql(fieldValue);

  // Upsert the value
  dbWrite(
    `INSERT INTO ${t("postmeta")} (post_id, meta_key, meta_value) ` +
    `VALUES (${postId}, '${safeName}', '${safeValue}') ` +
    `ON DUPLICATE KEY UPDATE meta_value = '${safeValue}'`
  );

  // Auto-detect and upsert the ACF reference key
  const fieldKey = getAcfFieldKey(fieldName);
  if (fieldKey) {
    const refKey = escSql(`_${fieldName}`);
    const refValue = escSql(fieldKey);
    dbWrite(
      `INSERT INTO ${t("postmeta")} (post_id, meta_key, meta_value) ` +
      `VALUES (${postId}, '${refKey}', '${refValue}') ` +
      `ON DUPLICATE KEY UPDATE meta_value = '${refValue}'`
    );
  }
}

export function register(server) {
  server.tool(
    "acf_post_write",
    "Write ACF fields on posts: update, delete, or bulk update post meta with ACF field key auto-detection. Use acf_fields tool first to discover field names.",
    {
      action: z.enum(["update_field", "delete_field", "bulk_update"]),
      post_id: z.coerce.number().describe("Post ID"),
      field_name: z.string().optional().describe("ACF field name (for update_field/delete_field). Discover via acf_fields tool"),
      field_value: z.string().optional().describe("Field value (for update_field)"),
      fields_json: z.string().optional().describe("JSON object of {field_name: value, ...} for bulk_update"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const postId = safeInt(input.post_id);
      if (!postId) return err("Invalid post_id");

      switch (input.action) {
        case "update_field": {
          if (!input.field_name) return err("field_name is required");
          if (input.field_value === undefined) return err("field_value is required");

          upsertPostField(postId, input.field_name, input.field_value);

          const result = dbQuery(
            `SELECT meta_key, meta_value FROM ${t("postmeta")} WHERE post_id = ${postId} AND meta_key IN ('${escSql(input.field_name)}', '_${escSql(input.field_name)}')`
          );
          return ok(`ACF field updated on post ${postId}:\n${result}`);
        }

        case "delete_field": {
          if (!input.field_name) return err("field_name is required");
          const safeName = escSql(input.field_name);

          // Delete both the value and the ACF reference key
          dbWrite(
            `DELETE FROM ${t("postmeta")} WHERE post_id = ${postId} AND meta_key IN ('${safeName}', '_${safeName}')`
          );
          return ok(`ACF field '${input.field_name}' deleted from post ${postId}.`);
        }

        case "bulk_update": {
          if (!input.fields_json) return err("fields_json is required");

          let fields;
          try {
            fields = JSON.parse(input.fields_json);
          } catch {
            return err("Invalid fields_json: must be valid JSON object");
          }

          if (typeof fields !== "object" || Array.isArray(fields)) {
            return err("fields_json must be a JSON object {field_name: value, ...}");
          }

          const updated = [];
          for (const [name, value] of Object.entries(fields)) {
            upsertPostField(postId, name, String(value));
            updated.push(name);
          }

          return ok(`Bulk updated ${updated.length} ACF fields on post ${postId}: ${updated.join(", ")}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
