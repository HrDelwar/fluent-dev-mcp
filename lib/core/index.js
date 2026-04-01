import { register as cli } from "./cli.js";
import { register as db } from "./db.js";
import { register as errorLog } from "./errorLog.js";
import { register as cron } from "./cron.js";
import { register as siteInfo } from "./siteInfo.js";
import { register as pluginInfo } from "./pluginInfo.js";

export function registerCoreTools(server) {
  cli(server);
  db(server);
  errorLog(server);
  cron(server);
  siteInfo(server);
  pluginInfo(server);
}
