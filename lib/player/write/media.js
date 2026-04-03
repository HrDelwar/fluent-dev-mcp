import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier, wpCli, escShellArg } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fp_media_write",
    "Write to FluentPlayer media: create media, update source/meta, delete meta, create presets, add layers, create email collections.",
    {
      action: z.enum([
        "create",
        "update_source",
        "update_meta",
        "delete_meta",
        "create_preset",
        "add_layer",
        "create_email_collection",
      ]),
      media_id: z.coerce.number().optional().describe("Media post ID"),
      title: z.string().optional().describe("Media title (for create)"),
      source_url: z.string().optional().describe("Source URL"),
      source_type: z.enum(["html5", "youtube", "vimeo", "bunny", "mux"]).optional().describe("Source type"),
      media_type: z.enum(["video", "audio"]).optional().describe("Media type"),
      meta_key: z.string().optional().describe("Meta key: _flp_media_type, _flp_source_type, _flp_source_url, _flp_layers, _flp_player_config, _flp_chapters"),
      meta_value: z.string().optional().describe("Meta value (for update_meta)"),
      layer_json: z.string().optional().describe("Layer config as JSON string (for add_layer)"),
      preset_json: z.string().optional().describe("Preset config as JSON string (for create_preset)"),
      email: z.string().optional().describe("Email address (for create_email_collection)"),
      name: z.string().optional().describe("Name (for create_email_collection)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const mediaId = input.media_id ? safeInt(input.media_id) : null;

      switch (input.action) {
        case "create": {
          const title = input.title || "New Media";
          const sourceType = safeIdentifier(input.source_type || "html5");
          const mediaType = safeIdentifier(input.media_type || "video");
          const sourceUrl = input.source_url || "";

          // Create the post via wp-cli
          const result = wpCli(`post create --post_type=fluent_player --post_title=${escShellArg(title)} --post_status=publish --porcelain`);
          const newId = safeInt(result);
          if (!newId) return err(`Failed to create media post: ${result}`);

          // Set media meta
          wpCli(`post meta update ${newId} _flp_media_type ${escShellArg(mediaType)}`);
          wpCli(`post meta update ${newId} _flp_source_type ${escShellArg(sourceType)}`);
          wpCli(`post meta update ${newId} _flp_source_url ${escShellArg(sourceUrl)}`);

          return ok(`Media created with ID ${newId}:\n` +
            `Title: ${title}\nMedia type: ${mediaType}\nSource type: ${sourceType}\nSource URL: ${sourceUrl}`);
        }

        case "update_source": {
          if (!mediaId) return err("media_id is required");
          if (!input.source_url) return err("source_url is required");
          const sourceType = input.source_type ? safeIdentifier(input.source_type) : null;

          wpCli(`post meta update ${mediaId} _flp_source_url ${escShellArg(input.source_url)}`);
          if (sourceType) {
            wpCli(`post meta update ${mediaId} _flp_source_type ${escShellArg(sourceType)}`);
          }

          return ok(`Media ${mediaId} source updated:\nURL: ${input.source_url}${sourceType ? `\nType: ${sourceType}` : ""}`);
        }

        case "update_meta": {
          if (!mediaId) return err("media_id is required");
          if (!input.meta_key) return err("meta_key is required");
          if (input.meta_value === undefined) return err("meta_value is required");

          const metaKey = safeIdentifier(input.meta_key);
          wpCli(`post meta update ${mediaId} ${escShellArg(metaKey)} ${escShellArg(input.meta_value)}`);

          return ok(`Media ${mediaId} meta updated: ${metaKey} = ${input.meta_value}`);
        }

        case "delete_meta": {
          if (!mediaId) return err("media_id is required");
          if (!input.meta_key) return err("meta_key is required");

          const metaKey = safeIdentifier(input.meta_key);
          wpCli(`post meta delete ${mediaId} ${escShellArg(metaKey)}`);

          return ok(`Media ${mediaId} meta deleted: ${metaKey}`);
        }

        case "create_preset": {
          if (!input.preset_json) return err("preset_json is required");
          const ts = now();

          dbWrite(
            `INSERT INTO ${t("flp_presets")} (preset_config, created_at, updated_at) ` +
            `VALUES ('${escSql(input.preset_json)}', '${ts}', '${ts}')`
          );
          const result = dbQuery(
            `SELECT id, created_at FROM ${t("flp_presets")} ORDER BY id DESC LIMIT 1`
          );
          return ok(`Preset created:\n${result}`);
        }

        case "add_layer": {
          if (!mediaId) return err("media_id is required");
          if (!input.layer_json) return err("layer_json is required");

          // Read existing layers
          const existing = dbQuery(
            `SELECT meta_value FROM ${t("postmeta")} WHERE post_id = ${mediaId} AND meta_key = '_flp_layers' LIMIT 1`
          );

          let layers = [];
          try {
            // Parse existing layers if any (skip header row from db query)
            const lines = existing.trim().split("\n");
            const value = lines.length > 1 ? lines.slice(1).join("\n").trim() : "";
            if (value && value !== "NULL" && value !== "") {
              layers = JSON.parse(value);
            }
          } catch {
            layers = [];
          }

          // Parse and append the new layer
          let newLayer;
          try {
            newLayer = JSON.parse(input.layer_json);
          } catch {
            return err("Invalid layer_json: must be valid JSON");
          }
          layers.push(newLayer);

          const layersJson = JSON.stringify(layers);
          // Upsert the layers meta
          dbWrite(
            `INSERT INTO ${t("postmeta")} (post_id, meta_key, meta_value) ` +
            `VALUES (${mediaId}, '_flp_layers', '${escSql(layersJson)}') ` +
            `ON DUPLICATE KEY UPDATE meta_value = '${escSql(layersJson)}'`
          );

          return ok(`Layer added to media ${mediaId}. Total layers: ${layers.length}`);
        }

        case "create_email_collection": {
          if (!input.email) return err("email is required");
          const ts = now();

          dbWrite(
            `INSERT INTO ${t("flp_email_collections")} (media_id, email, name, created_at, updated_at) ` +
            `VALUES (${mediaId || 0}, '${escSql(input.email)}', '${escSql(input.name || "")}', '${ts}', '${ts}')`
          );
          const result = dbQuery(
            `SELECT id, media_id, email, name, created_at FROM ${t("flp_email_collections")} ORDER BY id DESC LIMIT 1`
          );
          return ok(`Email collection entry created:\n${result}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
