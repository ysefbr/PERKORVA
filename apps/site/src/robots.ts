/**
 * Link-preview crawlers. They fetch a shared URL and its og:image to draw the card, and do not index
 * anything. Most of them obey robots.txt, so a blanket `Disallow: /` (staging) leaves shared links
 * without a preview. The noindex meta tag and X-Robots-Tag still keep staging out of search results.
 */
export const PREVIEW_BOTS = ['Twitterbot', 'facebookexternalhit', 'Facebot', 'LinkedInBot', 'Slackbot', 'Discordbot', 'WhatsApp', 'TelegramBot'] as const;

/** robots.txt per environment (P15.6): production is open with a sitemap; other builds admit only preview bots. */
export function robotsTxt({ indexable, siteUrl }: { indexable: boolean; siteUrl: string }): string {
  if (indexable) return `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`;
  return `${PREVIEW_BOTS.map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\n\nUser-agent: *\nDisallow: /\n`;
}
