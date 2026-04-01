import { register as postFields } from "./postFields.js";
import { register as userFields } from "./userFields.js";

export function registerAcfWriteTools(server) {
  postFields(server);
  userFields(server);
}
