import { loadStripe } from '@stripe/stripe-js';
import { envConfig } from '@/env_config';

const stripePromises = new Map();
/* stripeAccount：付款建在哪个收款账户上（扩展市场里用户作品的作者）；不传就是平台自己的账户 */
const getStripe = (stripeAccount) => {
  if (!stripePromises.has(stripeAccount)) {
    stripePromises.set(
      stripeAccount,
      loadStripe(envConfig.getConfigStripKey(), stripeAccount ? { stripeAccount } : undefined)
    );
  }
  return stripePromises.get(stripeAccount);
};

export default getStripe;
