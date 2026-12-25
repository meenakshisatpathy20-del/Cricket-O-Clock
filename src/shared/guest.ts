// A guest is a real account with a made-up address. Adding an email later keeps the same account, so every point stays.
export const GUEST_DOMAIN = '@guest.cricketoclock.app';
export const isGuest = (u: { email: string }) => u.email.endsWith(GUEST_DOMAIN);
