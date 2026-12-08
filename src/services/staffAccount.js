// Internal tools and entries not yet open to everyone are for our own staff: the signed-in account's email decides.
const STAFF_EMAIL_DOMAINS = ['@candyhouse.co', '@cn.candyhouse.co'];

export const isStaffEmail = (email) =>
  STAFF_EMAIL_DOMAINS.some((domain) => (email || '').toLowerCase().endsWith(domain));
