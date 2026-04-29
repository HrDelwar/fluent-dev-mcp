import { runPhp, z, ok, err, safeInt } from "../../wp.js";
import { requireConfirm } from "../../shared.js";

// PHP namespace separator is a single backslash. In JS source `\\` produces one
// backslash in the string, which becomes valid PHP `\FluentCrm\…` after eval.
// We keep all writes in PHP/$wpdb-land to dodge the SQL → shell escape chain
// that mangles backslashes in object_type values for the pivot table.
const MODEL_MAP = {
  list: { class: "\\FluentCrm\\App\\Models\\Lists", table: "fc_lists" },
  tag:  { class: "\\FluentCrm\\App\\Models\\Tag",   table: "fc_tags"  },
};

export function register(server) {
  server.tool(
    "fcrm_segment_write",
    "Create or delete FluentCRM Lists and Tags. Lists and Tags share the same schema (title, slug, description) — the 'type' parameter selects which model.",
    {
      action: z.enum(["create", "delete"]),
      type: z.enum(["list", "tag"]).describe("Which segment to operate on"),
      title: z.string().optional().describe("Display name (required for create)"),
      slug: z.string().optional().describe("URL slug (auto-derived from title if omitted)"),
      description: z.string().optional().describe("Optional description"),
      segment_id: z.coerce.number().optional().describe("ID to delete"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const model = MODEL_MAP[input.type];
      if (!model) return err(`Unknown type: ${input.type}`);

      switch (input.action) {
        case "create": {
          if (!input.title) return err("title required");
          const payload = {
            title: input.title,
            slug: input.slug || "",
            description: input.description || "",
          };
          const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
          const code = `
            $data = json_decode(base64_decode('${b64}'), true);
            if (empty($data['slug'])) { $data['slug'] = sanitize_title($data['title']); }
            $existing = ${model.class}::where('slug', $data['slug'])->first();
            if ($existing) {
              echo json_encode(['id' => $existing->id, 'title' => $existing->title, 'slug' => $existing->slug, 'note' => 'already_existed']);
              return;
            }
            $row = ${model.class}::create([
              'title'       => $data['title'],
              'slug'        => $data['slug'],
              'description' => $data['description'],
            ]);
            echo json_encode(['id' => $row->id, 'title' => $row->title, 'slug' => $row->slug]);
          `;
          return ok(runPhp(code));
        }

        case "delete": {
          const id = input.segment_id ? safeInt(input.segment_id) : 0;
          if (!id) return err("segment_id required");
          const pivotType = JSON.stringify(model.class.replace(/^\\/, ""));
          const code = `
            $row = ${model.class}::find(${id});
            if (!$row) { echo json_encode(['deleted' => 0, 'note' => 'not found']); return; }
            $pivots = fluentCrmDb()->table('fc_subscriber_pivot')
              ->where('object_id', ${id})
              ->where('object_type', ${pivotType})
              ->delete();
            $row->delete();
            echo json_encode(['deleted' => 1, 'pivots_removed' => $pivots]);
          `;
          return ok(runPhp(code));
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
