import { runPhp, z, ok, err, safeInt } from "../wp.js";

export function register(server) {
  server.tool(
    "fcrm_webhooks",
    "Inspect FluentCRM incoming-contact webhooks (the ?fluentcrm=1&route=contact&hash=… endpoints used to ingest contacts from external sites/forms).",
    {
      action: z.enum(["list", "detail"]),
      webhook_id: z.coerce.number().optional().describe("Required for action=detail"),
      limit: z.coerce.number().optional().default(50).describe("Max rows for action=list"),
    },
    async ({ action, webhook_id, limit }) => {
      switch (action) {
        case "list": {
          const lim = safeInt(limit) || 50;
          const code = `
            $rows = \\FluentCrm\\App\\Models\\Webhook::orderBy('id','desc')->limit(${lim})->get();
            $out = [];
            foreach ($rows as $w) {
              $v = is_array($w->value) ? $w->value : [];
              $out[] = [
                'id'     => $w->id,
                'key'    => $w->key,
                'name'   => isset($v['name']) ? $v['name'] : '',
                'url'    => isset($v['url']) ? $v['url'] : '',
                'status' => isset($v['status']) ? $v['status'] : '',
                'tags'   => isset($v['tags']) ? $v['tags'] : [],
                'lists'  => isset($v['lists']) ? $v['lists'] : [],
                'created_at' => $w->created_at,
              ];
            }
            echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
          `;
          return ok(runPhp(code));
        }
        case "detail": {
          const id = webhook_id ? safeInt(webhook_id) : 0;
          if (!id) return err("webhook_id required");
          const code = `
            $w = \\FluentCrm\\App\\Models\\Webhook::find(${id});
            if (!$w) { echo json_encode(['error' => 'not found', 'id' => ${id}]); return; }
            echo json_encode([
              'id'         => $w->id,
              'key'        => $w->key,
              'value'      => $w->value,
              'created_at' => $w->created_at,
              'updated_at' => $w->updated_at,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
          `;
          return ok(runPhp(code));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
