// The public address, for the sitemap, link previews and wicket alerts. On AWS, SITE holds it (it can list several names,
// the first is the main one). Render sets RENDER_EXTERNAL_URL by itself.
const named = process.env.SITE?.split(',')[0].trim();
export const site = (process.env.NEXT_PUBLIC_SITE_URL || (named && `https://${named}`) || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/$/, '');
