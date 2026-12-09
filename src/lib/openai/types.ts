/** What TagSpy can read about an OpenAI (ChatGPT Ads) measurement pixel: its public config and how pages install it. */

export interface OpenAiEvent {
  /** Standard event (page_viewed, lead_created, order_created…) or "custom". */
  name: string;
  /** custom_event_name for custom events. */
  customName?: string;
  /** The data object's type ("contents", "custom"…), when written literally. */
  dataType?: string;
}

/** One place the pixel is installed: the page HTML, or a tag inside a GTM container. */
export interface OpenAiInstall {
  where: string;
  method: "snippet" | "image tag" | "GTM template";
  /** debug: true logs every SDK action to the browser console. */
  debug: boolean;
  /** Hashed user fields passed to init (email_sha256, phone_number_sha256…). */
  userFields: string[];
  /** "denied by default" when the page calls oaiq("consent", false) before consent; "granted later" when it also grants it. */
  consent: "not managed" | "denied by default" | "denied then granted" | "granted";
  events: OpenAiEvent[];
  paused?: boolean;
}

export interface OpenAiPixel {
  pixelId: string;
  config: {
    /** The pixel-config file exists (HTTP 200). */
    found: boolean;
    /** Automatic advanced matching: the SDK hashes email, phone, names and zip codes it finds on the page by itself. */
    automaticAdvancedMatching: boolean | null;
    url: string;
    raw: unknown;
  };
  installs: OpenAiInstall[];
}

export interface OpenAiReport {
  kind: "openai";
  /** Website host, container ID or pixel ID that was inspected. */
  target: string;
  fetchedAt: string;
  pixels: OpenAiPixel[];
  /** Where TagSpy looked (page HTML, GTM containers). */
  scanned: string[];
}
