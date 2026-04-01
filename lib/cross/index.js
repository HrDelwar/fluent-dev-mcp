import { register as registerUser360 } from "./user360.js";
import { register as registerIntegrationStatus } from "./integrationStatus.js";
import { register as registerCartCommunity } from "./cartCommunity.js";
import { register as registerRevenue } from "./revenue.js";
import { register as registerLicense } from "./license.js";
import { register as registerFormToCart } from "./formToCart.js";
import { register as registerMedia } from "./media.js";

export function registerCrossTools(server) {
  registerUser360(server);
  registerIntegrationStatus(server);
  registerCartCommunity(server);
  registerRevenue(server);
  registerLicense(server);
  registerFormToCart(server);
  registerMedia(server);
}
