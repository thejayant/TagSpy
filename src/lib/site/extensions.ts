/**
 * Plugins, apps and modules a site runs, read from public sources only: asset paths in the HTML, comments and
 * generator tags plugins print, the WordPress REST API index (/wp-json/, whose namespaces name plugins that load no
 * front-end files), the active theme's style.css header, Shopify app extension paths, and Drupal/Joomla module paths.
 */

export interface Extension {
  /** Folder slug, REST namespace or app handle as found. */
  slug: string;
  name: string;
  category: string | null;
  version: string | null;
  /** How it was found: "assets", "HTML comment", "generator tag", "REST API". */
  via: string[];
}

export interface Extensions {
  platform: "WordPress" | "Shopify" | "Drupal" | "Joomla";
  theme: { slug: string; name: string | null; version: string | null; author: string | null; parent: string | null } | null;
  items: Extension[];
  /** WordPress site settings published by /wp-json/ (name, tagline, timezone). */
  site: { name: string | null; description: string | null; timezone: string | null } | null;
  /** Shopify store handle (x.myshopify.com). */
  store?: string | null;
}

type Known = [name: string, category: string];

/** WordPress plugin folder slugs → name and category (slugs as published on wordpress.org or by the vendor). */
const WP_PLUGINS: Record<string, Known> = {
  "woocommerce": ["WooCommerce", "E-commerce"], "elementor": ["Elementor", "Page builder"], "elementor-pro": ["Elementor Pro", "Page builder"],
  "js_composer": ["WPBakery Page Builder", "Page builder"], "beaver-builder-lite-version": ["Beaver Builder", "Page builder"], "bb-plugin": ["Beaver Builder", "Page builder"],
  "divi-builder": ["Divi Builder", "Page builder"], "header-footer-elementor": ["Elementor Header & Footer Builder", "Page builder"],
  "essential-addons-for-elementor-lite": ["Essential Addons for Elementor", "Page builder"], "premium-addons-for-elementor": ["Premium Addons for Elementor", "Page builder"],
  "wordpress-seo": ["Yoast SEO", "SEO"], "wordpress-seo-premium": ["Yoast SEO Premium", "SEO"], "seo-by-rank-math": ["Rank Math SEO", "SEO"], "seo-by-rank-math-pro": ["Rank Math SEO Pro", "SEO"],
  "all-in-one-seo-pack": ["All in One SEO", "SEO"], "autodescription": ["The SEO Framework", "SEO"], "redirection": ["Redirection", "SEO"],
  "contact-form-7": ["Contact Form 7", "Forms"], "wpforms-lite": ["WPForms", "Forms"], "wpforms": ["WPForms Pro", "Forms"], "gravityforms": ["Gravity Forms", "Forms"],
  "ninja-forms": ["Ninja Forms", "Forms"], "formidable": ["Formidable Forms", "Forms"], "fluentform": ["Fluent Forms", "Forms"], "forminator": ["Forminator", "Forms"],
  "wp-rocket": ["WP Rocket", "Performance"], "litespeed-cache": ["LiteSpeed Cache", "Performance"], "w3-total-cache": ["W3 Total Cache", "Performance"], "wp-super-cache": ["WP Super Cache", "Performance"],
  "autoptimize": ["Autoptimize", "Performance"], "wp-fastest-cache": ["WP Fastest Cache", "Performance"], "perfmatters": ["Perfmatters", "Performance"], "wp-optimize": ["WP-Optimize", "Performance"],
  "wp-smushit": ["Smush", "Performance"], "ewww-image-optimizer": ["EWWW Image Optimizer", "Performance"], "imagify": ["Imagify", "Performance"], "shortpixel-image-optimiser": ["ShortPixel", "Performance"],
  "jetpack": ["Jetpack", "Toolkit"], "akismet": ["Akismet", "Security"], "wordfence": ["Wordfence", "Security"], "really-simple-ssl": ["Really Simple Security", "Security"],
  "better-wp-security": ["Solid Security", "Security"], "sucuri-scanner": ["Sucuri Security", "Security"], "updraftplus": ["UpdraftPlus", "Backups"],
  "google-site-kit": ["Site Kit by Google", "Analytics"], "google-analytics-for-wordpress": ["MonsterInsights", "Analytics"], "duracelltomi-google-tag-manager": ["GTM4WP", "Analytics"],
  "pixelyoursite": ["PixelYourSite", "Analytics"], "facebook-for-woocommerce": ["Facebook for WooCommerce", "Advertising"], "google-listings-and-ads": ["Google for WooCommerce", "Advertising"],
  "insert-headers-and-footers": ["WPCode", "Code snippets"], "code-snippets": ["Code Snippets", "Code snippets"], "header-and-footer-scripts": ["Header and Footer Scripts", "Code snippets"],
  "cookie-law-info": ["CookieYes", "Consent"], "complianz-gdpr": ["Complianz", "Consent"], "gdpr-cookie-compliance": ["GDPR Cookie Compliance", "Consent"], "cookiebot": ["Cookiebot", "Consent"],
  "revslider": ["Slider Revolution", "Sliders & media"], "LayerSlider": ["LayerSlider", "Sliders & media"], "smart-slider-3": ["Smart Slider 3", "Sliders & media"], "metaslider": ["MetaSlider", "Sliders & media"],
  "instagram-feed": ["Smash Balloon Instagram Feed", "Social"], "custom-facebook-feed": ["Smash Balloon Facebook Feed", "Social"], "social-warfare": ["Social Warfare", "Social"],
  "wp-reviews-plugin-for-google": ["Trustindex Reviews", "Reviews"], "mailchimp-for-wp": ["MC4WP: Mailchimp for WordPress", "Email"], "leadin": ["HubSpot", "Marketing"],
  "optinmonster": ["OptinMonster", "Marketing"], "popup-maker": ["Popup Maker", "Marketing"], "click-to-chat-for-whatsapp": ["Click to Chat (WhatsApp)", "Chat"],
  "sitepress-multilingual-cms": ["WPML", "Translation"], "polylang": ["Polylang", "Translation"], "translatepress-multilingual": ["TranslatePress", "Translation"], "gtranslate": ["GTranslate", "Translation"],
  "the-events-calendar": ["The Events Calendar", "Events"], "tablepress": ["TablePress", "Content"], "advanced-custom-fields": ["Advanced Custom Fields", "Content"], "advanced-custom-fields-pro": ["ACF Pro", "Content"],
  "classic-editor": ["Classic Editor", "Content"], "woocommerce-gateway-stripe": ["WooCommerce Stripe Gateway", "Payments"], "woocommerce-payments": ["WooPayments", "Payments"],
  "woocommerce-paypal-payments": ["WooCommerce PayPal Payments", "Payments"], "wp-google-maps": ["WP Go Maps", "Maps"], "bbpress": ["bbPress", "Community"], "buddypress": ["BuddyPress", "Community"],
  "wp-mail-smtp": ["WP Mail SMTP", "Email"], "kadence-blocks": ["Kadence Blocks", "Blocks"], "ultimate-addons-for-gutenberg": ["Spectra", "Blocks"], "otter-blocks": ["Otter Blocks", "Blocks"],
};

/** /wp-json/ namespace prefixes → plugin slug in WP_PLUGINS, or a name and category of their own. */
const WP_NAMESPACES: Record<string, string | Known> = {
  "contact-form-7": "contact-form-7", "yoast": "wordpress-seo", "wc": "woocommerce", "wc-store": "woocommerce", "wc-analytics": "woocommerce", "wc-admin": "woocommerce",
  "elementor": "elementor", "elementor-pro": "elementor-pro", "jetpack": "jetpack", "rankmath": "seo-by-rank-math", "aioseo": "all-in-one-seo-pack", "wordfence": "wordfence",
  "litespeed": "litespeed-cache", "google-site-kit": "google-site-kit", "gf": "gravityforms", "redirection": "redirection", "tribe": "the-events-calendar", "mc4wp": "mailchimp-for-wp",
  "monsterinsights": "google-analytics-for-wordpress", "akismet": "akismet", "updraftplus": "updraftplus", "wpforms": "wpforms-lite", "ninja-forms": "ninja-forms",
  "complianz": "complianz-gdpr", "fluentform": "fluentform", "kadence-blocks": "kadence-blocks", "wpml": "sitepress-multilingual-cms", "pll": "polylang",
  "leadin": "leadin", "wc-paypal": "woocommerce-paypal-payments", "wcpay": "woocommerce-payments", "wc-stripe": "woocommerce-gateway-stripe", "wpcode": "insert-headers-and-footers",
  "regenerate-thumbnails": ["Regenerate Thumbnails", "Content"], "wp-smush": "wp-smushit", "smush": "wp-smushit", "wp-rocket": "wp-rocket", "imagify": "imagify",
};
/** Namespace prefixes that are a plugin's internal APIs, a hosting platform, or another well-known plugin. */
const WP_NAMESPACE_RULES: [RegExp, string | Known][] = [
  [/^(?:wc-|wccom-|woocommerce)/, "woocommerce"], [/^rankmath/, "seo-by-rank-math"], [/^pum$/, "popup-maker"], [/^jetpack-boost$/, ["Jetpack Boost", "Performance"]],
  [/^my-jetpack$|^jetpack/, "jetpack"], [/^(?:wpaas|godaddy|gdl)$/, ["GoDaddy Managed WordPress", "Hosting"]], [/^(?:vip|wpcom|cron-control)$/, ["WordPress VIP", "Hosting"]],
  [/^elasticpress$/, ["ElasticPress", "Search"]], [/^coauthors$/, ["Co-Authors Plus", "Content"]], [/^apple-news$/, ["Publish to Apple News", "Content"]], [/^wp-parsely$/, ["Parse.ly", "Analytics"]],
  [/^two-factor$/, ["Two Factor", "Security"]], [/^duplicate-post$/, ["Yoast Duplicate Post", "Content"]], [/^duplicator$/, ["Duplicator", "Backups"]], [/^wp-all-import$/, ["WP All Import", "Content"]],
  [/^simple-page-ordering$/, ["Simple Page Ordering", "Content"]], [/^zapier$/, ["Zapier", "Integrations"]], [/^hubspot$/, "leadin"], [/^wp-mail-smtp$/, ["WP Mail SMTP", "Email"]],
];
/** Namespaces WordPress itself registers, and bare version segments; not plugins. */
const WP_CORE_NAMESPACES = /^(?:wp\/v2|oembed\/1\.0|wp-site-health\/v1|wp-block-editor\/v1|wp-abilities\/v\d|v\d+(?:\.\d+)?|api)$/;

/** Plugin signatures in HTML comments and <meta name="generator">, with a version group where the plugin prints one. */
const WP_MARKERS: [RegExp, string][] = [
  [/optimized with the Yoast SEO(?: Premium)? plugin v([\d.]+)/i, "wordpress-seo"], [/Rank Math WordPress SEO plugin/i, "seo-by-rank-math"], [/All in One SEO(?: Pro)? ([\d.]+)/i, "all-in-one-seo-pack"],
  [/Google Analytics by MonsterInsights|monsterinsights_frontend/i, "google-analytics-for-wordpress"], [/Site Kit by Google ([\d.]+)/i, "google-site-kit"],
  [/Page optimized by LiteSpeed Cache/i, "litespeed-cache"], [/Performance optimized by W3 Total Cache/i, "w3-total-cache"], [/WP-Super-Cache/i, "wp-super-cache"],
  [/This website is like a Rocket|WP Rocket/i, "wp-rocket"], [/generator" content="Elementor ([\d.]+)/i, "elementor"], [/generator" content="WooCommerce ([\d.]+)/i, "woocommerce"],
  [/Powered by Slider Revolution ([\d.]+)/i, "revslider"], [/Powered by WPBakery Page Builder/i, "js_composer"], [/generator" content="WPML ver:([\d.]+)/i, "sitepress-multilingual-cms"],
  [/Google Tag Manager for WordPress by gtm4wp/i, "duracelltomi-google-tag-manager"], [/PixelYourSite/i, "pixelyoursite"],
];

const humanize = (slug: string) => slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function merge(items: Map<string, Extension>, slug: string, via: string, version: string | null, known?: Known) {
  const info = known ?? WP_PLUGINS[slug];
  const current = items.get(slug) ?? { slug, name: info?.[0] ?? humanize(slug), category: info?.[1] ?? null, version: null, via: [] };
  if (version && !current.version) current.version = version;
  if (!current.via.includes(via)) current.via.push(via);
  items.set(slug, current);
}

type Fetch = (url: string, bytes: number) => Promise<{ ok: boolean; body: string } | null>;

export async function wordpressExtensions(html: string, origin: string, fetchText: Fetch): Promise<Extensions> {
  const items = new Map<string, Extension>();
  for (const match of html.matchAll(/\/wp-content\/plugins\/([\w.-]+)\/[^"'\s)]*?(?:\?(?:[^"'\s)]*&(?:amp;)?)?ver=([\w.-]+))?["'\s)]/g)) merge(items, match[1], "assets", match[2] && /^\d/.test(match[2]) ? match[2] : null);
  for (const [pattern, slug] of WP_MARKERS) { const match = pattern.exec(html); if (match) merge(items, slug, /generator/i.test(pattern.source) ? "generator tag" : "HTML comment", match[1] ?? null); }

  // The REST API index is public on most WordPress sites and lists every namespace plugins register.
  let site: Extensions["site"] = null;
  const restUrl = /<link[^>]+rel=["']https:\/\/api\.w\.org\/["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1] ?? `${origin}/wp-json/`;
  const rest = await fetchText(restUrl.replace(/&amp;/g, "&"), 3_000_000);
  if (rest?.ok) {
    try {
      const index = JSON.parse(rest.body) as { name?: string; description?: string; timezone_string?: string; namespaces?: string[] };
      site = { name: index.name || null, description: index.description || null, timezone: index.timezone_string || null };
      for (const namespace of index.namespaces ?? []) {
        const prefix = namespace.split("/")[0];
        if (WP_CORE_NAMESPACES.test(namespace) || WP_CORE_NAMESPACES.test(prefix)) continue;
        const mapped = WP_NAMESPACES[prefix] ?? WP_NAMESPACE_RULES.find(([pattern]) => pattern.test(prefix))?.[1];
        if (typeof mapped === "string") merge(items, mapped, "REST API", null);
        else if (mapped) merge(items, mapped[0].toLowerCase().replace(/\W+/g, "-"), "REST API", null, mapped);
        // Unmapped namespaces are listed as found, not presented as a named plugin.
        else merge(items, prefix, "REST API", null, [prefix, "REST API namespace"]);
      }
    } catch { /* not the JSON index (blocked or customised); the HTML evidence still stands */ }
  }

  // Theme: the folder in asset paths, then the header of its style.css (name, version, author, parent theme).
  const themeSlugs = [...new Set([...html.matchAll(/\/wp-content\/themes\/([\w.-]+)\//g)].map((match) => match[1]))];
  let theme: Extensions["theme"] = null;
  if (themeSlugs.length) {
    // A child theme loads its parent's files too; the child is the one whose style.css names a Template.
    const headers = await Promise.all(themeSlugs.slice(0, 2).map(async (slug) => {
      const style = await fetchText(`${origin}/wp-content/themes/${slug}/style.css`, 400_000);
      const head = style?.ok ? style.body.slice(0, 4000) : "";
      const field = (key: string) => new RegExp(`^[\\s*]*${key}:\\s*(.+)$`, "im").exec(head)?.[1]?.trim() ?? null;
      return { slug, name: field("Theme Name"), version: field("Version"), author: field("Author"), parent: field("Template") };
    }));
    theme = headers.find((item) => item.parent) ?? headers[0];
  }
  return { platform: "WordPress", theme, items: [...items.values()], site };
}

/** Shopify: theme name, store handle and app embeds (cdn.shopify.com/extensions/<id>/<app>-<version>/). */
export function shopifyExtensions(html: string): Extensions {
  const items = new Map<string, Extension>();
  for (const match of html.matchAll(/cdn\.shopify\.com\/extensions\/[\w-]+\/([a-z0-9][\w-]*?)-(\d+(?:\.\d+)*)\//gi)) merge(items, match[1], "app embed", match[2], [humanize(match[1]), "Shopify app"]);
  const themeName = /Shopify\.theme\s*=\s*\{[^}]*"name"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? null;
  const themeVersion = /Shopify\.theme\s*=\s*\{[^}]*"schema_version"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? null;
  const themeSchema = /Shopify\.theme\s*=\s*\{[^}]*"schema_name"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? null;
  return {
    platform: "Shopify",
    theme: themeName ? { slug: themeName, name: themeName, version: themeVersion, author: null, parent: themeSchema && themeSchema !== themeName ? themeSchema : null } : null,
    items: [...items.values()],
    site: null,
    store: /Shopify\.shop\s*=\s*["']([\w-]+\.myshopify\.com)["']/.exec(html)?.[1] ?? null,
  };
}

/** Drupal modules (/modules/contrib|custom/<name>/) and Joomla extensions (/components/com_<name>/, /plugins/<group>/<name>/). */
export function pathExtensions(html: string, platform: "Drupal" | "Joomla"): Extensions {
  const items = new Map<string, Extension>();
  if (platform === "Drupal") for (const match of html.matchAll(/\/modules\/(contrib|custom)\/([\w-]+)\//g)) merge(items, match[2], "assets", null, [humanize(match[2]), match[1] === "custom" ? "Custom module" : "Module"]);
  else for (const match of html.matchAll(/\/(?:components|media)\/com_([\w-]+)\/|\/plugins\/[\w-]+\/([\w-]+)\//g)) { const slug = match[1] ?? match[2]; merge(items, slug, "assets", null, [humanize(slug), "Extension"]); }
  const theme = platform === "Drupal" ? /\/themes\/(?:contrib\/|custom\/)?([\w-]+)\/[^"']+\.css/.exec(html)?.[1] : /\/templates\/([\w-]+)\//.exec(html)?.[1];
  return { platform, theme: theme ? { slug: theme, name: humanize(theme), version: null, author: null, parent: null } : null, items: [...items.values()], site: null };
}
