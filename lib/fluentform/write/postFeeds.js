import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

function getPostFeeds(fid) {
  const existing = dbQuery(`SELECT value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'postFeeds' LIMIT 1`);
  try {
    const lines = existing.split("\n").filter(l => l.trim() && !l.startsWith("value"));
    const raw = lines.join("\n").trim();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function savePostFeeds(fid, feeds) {
  const val = escSql(JSON.stringify(feeds));
  const existingRow = dbQuery(`SELECT id FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'postFeeds' LIMIT 1`);
  if (existingRow.match(/\d+/)) {
    dbWrite(`UPDATE ${t("fluentform_form_meta")} SET value = '${val}' WHERE form_id = ${fid} AND meta_key = 'postFeeds'`);
  } else {
    dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${fid}, 'postFeeds', '${val}')`);
  }
}

export function register(server) {
  server.tool(
    "ff_post_feed_write",
    "Write FluentForm post feeds: add, update, delete feeds; add/remove ACF mappings.",
    {
      action: z.enum([
        "add",
        "update",
        "delete",
        "add_acf_mapping",
        "remove_acf_mapping",
      ]),
      form_id: z.coerce.number().describe("Form ID"),
      post_type: z.string().optional().describe("WordPress post type slug: post, page, or custom types. Use wp_cli 'post-type list' to discover custom types"),
      post_feed_json: z.string().optional().describe("Full post feed config JSON"),
      acf_mappings_json: z.string().optional().describe("ACF field mappings JSON: [{field_key, field_value}]"),
      feed_index: z.coerce.number().optional().describe("Feed index in array (for update/delete/acf operations)"),
      acf_field_key: z.string().optional().describe("ACF field name (e.g. company_name). Use acf_fields tool with fields_by_post_type to discover available fields"),
      acf_field_value: z.string().optional().describe("ACF field value — use {inputs.field_name} smartcode to map from form input, or a static value"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = safeInt(input.form_id);
      if (!fid) return err("form_id required");

      switch (input.action) {
        case "add": {
          const postType = safeIdentifier(input.post_type || "post");
          let feed;
          if (input.post_feed_json) {
            feed = JSON.parse(input.post_feed_json);
          } else {
            feed = {
              post_type: postType,
              post_status: "publish",
              post_title: "{inputs.post_title}",
              post_content: "{inputs.post_content}",
              comment_status: "open",
              acf_mappings: { general: [], advanced: [] },
              advanced_acf_mappings: [],
              enabled: true,
              feed_name: `${postType} Post Feed`,
              conditionals: { status: false, type: "all" },
            };
            if (input.acf_mappings_json) {
              try {
                const mappings = JSON.parse(input.acf_mappings_json);
                if (Array.isArray(mappings)) {
                  feed.acf_mappings.general = mappings;
                }
              } catch {
                return err("Invalid acf_mappings_json — must be JSON array of {field_key, field_value}");
              }
            }
          }
          const feeds = getPostFeeds(fid);
          feeds.push(feed);
          savePostFeeds(fid, feeds);
          return ok(`Post feed added to form ${fid} for post_type: ${feed.post_type || postType}. Total feeds: ${feeds.length}`);
        }

        case "update": {
          if (input.feed_index === undefined) return err("feed_index required");
          if (!input.post_feed_json) return err("post_feed_json required");
          const idx = safeInt(input.feed_index);
          const feeds = getPostFeeds(fid);
          if (idx >= feeds.length) return err(`Index ${idx} out of range. Form has ${feeds.length} post feeds.`);
          feeds[idx] = JSON.parse(input.post_feed_json);
          savePostFeeds(fid, feeds);
          return ok(`Post feed at index ${idx} updated for form ${fid}.`);
        }

        case "delete": {
          if (input.feed_index === undefined) return err("feed_index required");
          const idx = safeInt(input.feed_index);
          const feeds = getPostFeeds(fid);
          if (idx >= feeds.length) return err(`Index ${idx} out of range. Form has ${feeds.length} post feeds.`);
          feeds.splice(idx, 1);
          savePostFeeds(fid, feeds);
          return ok(`Post feed at index ${idx} removed from form ${fid}. Remaining: ${feeds.length}`);
        }

        case "add_acf_mapping": {
          const idx = safeInt(input.feed_index || 0);
          if (!input.acf_field_key) return err("acf_field_key required");
          if (!input.acf_field_value) return err("acf_field_value required");
          const feeds = getPostFeeds(fid);
          if (idx >= feeds.length) return err(`Feed index ${idx} out of range. Form has ${feeds.length} post feeds.`);
          if (!feeds[idx].acf_mappings) feeds[idx].acf_mappings = { general: [], advanced: [] };
          if (!feeds[idx].acf_mappings.general) feeds[idx].acf_mappings.general = [];
          feeds[idx].acf_mappings.general.push({
            field_key: input.acf_field_key,
            field_value: input.acf_field_value,
          });
          savePostFeeds(fid, feeds);
          return ok(`ACF mapping added to feed ${idx} on form ${fid}: ${input.acf_field_key} => ${input.acf_field_value}`);
        }

        case "remove_acf_mapping": {
          const idx = safeInt(input.feed_index || 0);
          if (!input.acf_field_key) return err("acf_field_key required");
          const feeds = getPostFeeds(fid);
          if (idx >= feeds.length) return err(`Feed index ${idx} out of range. Form has ${feeds.length} post feeds.`);
          if (!feeds[idx].acf_mappings?.general) return err("No ACF mappings found on this feed.");
          const before = feeds[idx].acf_mappings.general.length;
          feeds[idx].acf_mappings.general = feeds[idx].acf_mappings.general.filter(
            m => m.field_key !== input.acf_field_key
          );
          const removed = before - feeds[idx].acf_mappings.general.length;
          if (removed === 0) return err(`ACF mapping with key '${input.acf_field_key}' not found.`);
          savePostFeeds(fid, feeds);
          return ok(`ACF mapping '${input.acf_field_key}' removed from feed ${idx} on form ${fid}.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
