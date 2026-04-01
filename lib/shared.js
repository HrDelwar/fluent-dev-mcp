import { dbQuery, err } from "./wp.js";

export function requireConfirm(confirm) {
  if (confirm !== true) {
    return err("This is a write operation. Set confirm: true to execute.");
  }
  return null;
}

export function dbWrite(sql) {
  return dbQuery(sql);
}

export function now() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}
