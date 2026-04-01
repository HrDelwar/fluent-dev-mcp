import { register as registerOrders } from "./orders.js";
import { register as registerProducts } from "./products.js";
import { register as registerCustomers } from "./customers.js";
import { register as registerSubscriptions } from "./subscriptions.js";
import { register as registerAnalytics } from "./analytics.js";

export function registerCartTools(server) {
  registerOrders(server);
  registerProducts(server);
  registerCustomers(server);
  registerSubscriptions(server);
  registerAnalytics(server);
}
