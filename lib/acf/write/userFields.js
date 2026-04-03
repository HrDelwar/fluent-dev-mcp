import { z, ok, err, dbQuery, t, safeInt, escSql } from "../../wp.js";
import { requireConfirm, dbWrite } from "../../shared.js";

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
 * Upsert a usermeta row: both the value and the ACF reference key (_fieldname).
 */
function upsertUserField(userId, fieldName, fieldValue) {
  const safeName = escSql(fieldName);
  const safeValue = escSql(fieldValue);

  // Upsert the value
  dbWrite(
    `INSERT INTO ${t("usermeta")} (user_id, meta_key, meta_value) ` +
    `VALUES (${userId}, '${safeName}', '${safeValue}') ` +
    `ON DUPLICATE KEY UPDATE meta_value = '${safeValue}'`
  );

  // Auto-detect and upsert the ACF reference key
  const fieldKey = getAcfFieldKey(fieldName);
  if (fieldKey) {
    const refKey = escSql(`_${fieldName}`);
    const refValue = escSql(fieldKey);
    dbWrite(
      `INSERT INTO ${t("usermeta")} (user_id, meta_key, meta_value) ` +
      `VALUES (${userId}, '${refKey}', '${refValue}') ` +
      `ON DUPLICATE KEY UPDATE meta_value = '${refValue}'`
    );
  }
}

export function register(server) {
  server.tool(
    "acf_user_write",
    "Write ACF fields on users: update or delete user meta with ACF field key auto-detection. Use acf_fields 'user_fields' to discover field names first.",
    {
      action: z.enum(["update_field", "delete_field"]),
      user_id: z.coerce.number().describe("User ID"),
      field_name: z.string().optional().describe("ACF field name. Discover via acf_fields 'user_fields' action"),
      field_value: z.string().optional().describe("Field value (for update_field)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const userId = safeInt(input.user_id);
      if (!userId) return err("Invalid user_id");

      switch (input.action) {
        case "update_field": {
          if (!input.field_name) return err("field_name is required");
          if (input.field_value === undefined) return err("field_value is required");

          upsertUserField(userId, input.field_name, input.field_value);

          const result = dbQuery(
            `SELECT meta_key, meta_value FROM ${t("usermeta")} WHERE user_id = ${userId} AND meta_key IN ('${escSql(input.field_name)}', '_${escSql(input.field_name)}')`
          );
          return ok(`ACF field updated on user ${userId}:\n${result}`);
        }

        case "delete_field": {
          if (!input.field_name) return err("field_name is required");
          const safeName = escSql(input.field_name);

          // Delete both the value and the ACF reference key
          dbWrite(
            `DELETE FROM ${t("usermeta")} WHERE user_id = ${userId} AND meta_key IN ('${safeName}', '_${safeName}')`
          );
          return ok(`ACF field '${input.field_name}' deleted from user ${userId}.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
