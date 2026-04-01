import { register as orders } from "./orders.js";
import { register as products } from "./products.js";
import { register as customers } from "./customers.js";

export function registerCartWriteTools(server) {
  orders(server);
  products(server);
  customers(server);
}
