import { runPhp, z, ok, err } from "../wp.js";

export function register(server) {
  server.tool(
    "ff_field_types",
    "List all FluentForm element types available on this site (core + Pro + addons). Use the returned element names with ff_form_write to add them to a form.",
    {
      action: z.enum(["list", "detail"]).default("list"),
      element: z.string().optional().describe("For action=detail: element name to inspect (e.g. 'input_radio')"),
    },
    async ({ action, element }) => {
      switch (action) {
        case "list": {
          const code = `
            $defaults = include FLUENTFORM_DIR_PATH . '/app/Services/FormBuilder/DefaultElements.php';
            $merged = apply_filters('fluentform/editor_components', $defaults, null);
            $out = [];
            foreach ($merged as $cat => $items) {
              if (!is_array($items)) continue;
              $names = [];
              foreach ($items as $k => $v) {
                if (!is_array($v)) continue;
                $name = $v['element'] ?? $v['key'] ?? (is_string($k) ? $k : null);
                $title = $v['editor_options']['title'] ?? $v['title'] ?? '';
                if ($name) $names[] = ['element' => $name, 'title' => $title];
              }
              $out[$cat] = $names;
            }
            echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
          `;
          return ok(runPhp(code));
        }
        case "detail": {
          if (!element) return err("element name required for action=detail");
          const elName = JSON.stringify(element);
          const code = `
            $defaults = include FLUENTFORM_DIR_PATH . '/app/Services/FormBuilder/DefaultElements.php';
            $merged = apply_filters('fluentform/editor_components', $defaults, null);
            $target = ${elName};
            foreach ($merged as $cat => $items) {
              if (!is_array($items)) continue;
              if (isset($items[$target])) { echo json_encode($items[$target], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES); return; }
              foreach ($items as $k => $v) {
                if (is_array($v) && (($v['element'] ?? null) === $target || ($v['key'] ?? null) === $target)) {
                  echo json_encode($v, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES); return;
                }
              }
            }
            echo json_encode(['error' => 'element not found', 'name' => $target]);
          `;
          return ok(runPhp(code));
        }
        default:
          return err(`Unknown action: ${action}`);
      }
    }
  );
}
