import { register as spaces } from "./spaces.js";
import { register as posts } from "./posts.js";
import { register as members } from "./members.js";

export function registerCommunityWriteTools(server) {
  spaces(server);
  posts(server);
  members(server);
}
