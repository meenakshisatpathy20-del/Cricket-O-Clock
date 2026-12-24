// The public address, for the sitemap, link previews and wicket alerts. Render sets RENDER_EXTERNAL_URL by itself.
export const site = (process.env.NEXT_PUBLIC_SITE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/$/, '');
