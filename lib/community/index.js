import { register as registerSpaces } from "./spaces.js";
import { register as registerFeeds } from "./feeds.js";
import { register as registerMembers } from "./members.js";
import { register as registerCourses } from "./courses.js";
import { register as registerNotifications } from "./notifications.js";

export function registerCommunityTools(server) {
  registerSpaces(server);
  registerFeeds(server);
  registerMembers(server);
  registerCourses(server);
  registerNotifications(server);
}
