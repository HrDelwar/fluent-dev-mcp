import { dbQuery, t, z, ok, err, escSql, safeInt } from "../wp.js";

// FCRM stores the namespaced model name (FluentCrm\App\Models\Tag) in the
// fc_subscriber_pivot.object_type column with one literal backslash per separator.
// Each layer in JS source → bash double-quote → MySQL string literal halves the
// backslashes, so 8 in JS source becomes 1 in the final MySQL match.
const NS_TAG  = "FluentCrm\\\\\\\\App\\\\\\\\Models\\\\\\\\Tag";
const NS_LIST = "FluentCrm\\\\\\\\App\\\\\\\\Models\\\\\\\\Lists";

export function register(server) {
  server.tool(
    "fcrm_contacts",
    "Query FluentCRM contacts: list, search, tags, lists, segments, notes.",
    {
      action: z.enum(["list", "detail", "search", "by_tag", "by_list", "notes", "tags", "lists"]),
      contact_id: z.coerce.number().optional(),
      tag_id: z.coerce.number().optional(),
      list_id: z.coerce.number().optional(),
      search: z.string().optional().describe("Search by name or email"),
      status: z.string().optional().describe("subscribed, unsubscribed, pending, bounced"),
      limit: z.coerce.number().optional().default(25),
    },
    async ({ action, contact_id, tag_id, list_id, search, status, limit }) => {
      const lim = safeInt(limit) || 25;
      const cid = contact_id ? safeInt(contact_id) : null;
      const tid = tag_id ? safeInt(tag_id) : null;
      const lid = list_id ? safeInt(list_id) : null;

      switch (action) {
        case "list": {
          let where = "1=1";
          if (status) where += ` AND status = '${escSql(status)}'`;
          return ok(dbQuery(`SELECT id, email, first_name, last_name, status, contact_type, source, created_at FROM ${t("fc_subscribers")} WHERE ${where} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "detail": {
          if (!cid) return err("contact_id required");
          const sub = dbQuery(`SELECT * FROM ${t("fc_subscribers")} WHERE id = ${cid}`);
          const meta = dbQuery(`SELECT * FROM ${t("fc_subscriber_meta")} WHERE subscriber_id = ${cid}`);
          const tags = dbQuery(
            `SELECT t.id, t.title FROM ${t("fc_tags")} t
             JOIN ${t("fc_subscriber_pivot")} sp ON sp.object_id = t.id AND sp.object_type = '${NS_TAG}'
             WHERE sp.subscriber_id = ${cid}`
          );
          const lists = dbQuery(
            `SELECT l.id, l.title FROM ${t("fc_lists")} l
             JOIN ${t("fc_subscriber_pivot")} sp ON sp.object_id = l.id AND sp.object_type = '${NS_LIST}'
             WHERE sp.subscriber_id = ${cid}`
          );
          return ok(`=== CONTACT ===\n${sub}\n\n=== META ===\n${meta}\n\n=== TAGS ===\n${tags}\n\n=== LISTS ===\n${lists}`);
        }
        case "search": {
          if (!search) return err("search text required");
          const s = escSql(search);
          return ok(dbQuery(`SELECT id, email, first_name, last_name, status, created_at FROM ${t("fc_subscribers")} WHERE email LIKE '%${s}%' OR first_name LIKE '%${s}%' OR last_name LIKE '%${s}%' ORDER BY id DESC LIMIT ${lim}`));
        }
        case "by_tag": {
          if (!tid) return err("tag_id required");
          return ok(dbQuery(
            `SELECT s.id, s.email, s.first_name, s.last_name, s.status, s.created_at
             FROM ${t("fc_subscribers")} s
             JOIN ${t("fc_subscriber_pivot")} sp ON sp.subscriber_id = s.id
             WHERE sp.object_id = ${tid} AND sp.object_type = '${NS_TAG}'
             ORDER BY s.id DESC LIMIT ${lim}`
          ));
        }
        case "by_list": {
          if (!lid) return err("list_id required");
          return ok(dbQuery(
            `SELECT s.id, s.email, s.first_name, s.last_name, s.status, s.created_at
             FROM ${t("fc_subscribers")} s
             JOIN ${t("fc_subscriber_pivot")} sp ON sp.subscriber_id = s.id
             WHERE sp.object_id = ${lid} AND sp.object_type = '${NS_LIST}'
             ORDER BY s.id DESC LIMIT ${lim}`
          ));
        }
        case "notes": {
          if (!cid) return err("contact_id required");
          return ok(dbQuery(`SELECT id, title, description, type, created_at FROM ${t("fc_subscriber_notes")} WHERE subscriber_id = ${cid} ORDER BY id DESC LIMIT ${lim}`));
        }
        case "tags":
          return ok(dbQuery(`SELECT id, title, slug, created_at FROM ${t("fc_tags")} ORDER BY title`));
        case "lists":
          return ok(dbQuery(`SELECT id, title, slug, created_at FROM ${t("fc_lists")} ORDER BY title`));
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
