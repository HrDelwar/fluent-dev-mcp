import { register as registerFields } from "./fields.js";
import { register as registerValues } from "./values.js";
import { register as registerMappings } from "./mappings.js";
import { register as registerSmartcodes } from "./smartcodes.js";

export function registerAcfTools(server) {
  registerFields(server);
  registerValues(server);
  registerMappings(server);
  registerSmartcodes(server);
}
