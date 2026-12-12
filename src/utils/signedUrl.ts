import { getConfig } from '../config';

/**
 * CloudFront signed-URL support.
 *
 * Since iOS 27, WebKit no longer sends the CloudFront signed cookies on the
 * requests made from the mobile app WebView (a file:// page), so stylesheets,
 * fonts and images of the contents failed with 403 MissingKey. When the
 * `signedQuery` config is set (`Key-Pair-Id=...&Policy=...&Signature=...`),
 * the viewer adds it to the CDN URLs it loads.
 */

const signatureParamRegExp = /^(Key-Pair-Id|Policy|Signature|Expires)=/;

const isRemoteUrl = (url: string): boolean => /^https?:\/\//i.test(url);

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Current signature, if any
 */
export const getSignedQuery = (): string | undefined => {
  const config = getConfig();
  return config && config.signedQuery ? config.signedQuery : undefined;
};

/**
 * Protocol and host of a remote URL (undefined for local URLs)
 * @param url URL
 */
export const getOrigin = (url: string): string | undefined => {
  const match = /^(https?:\/\/[^/?#]+)/i.exec(url);
  return match ? match[1] : undefined;
};

const stripSignature = (url: string): string => {
  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) {
    return url;
  }
  const path = url.slice(0, queryIndex);
  const params = url
    .slice(queryIndex + 1)
    .split('&')
    .filter((param) => param && !signatureParamRegExp.test(param));
  return params.length ? `${path}?${params.join('&')}` : path;
};

/**
 * Adds the signature to a remote URL (replacing a previous one). Local URLs, or
 * any URL when there is no signature, are returned as they are.
 * @param url URL to sign
 * @param query Signature (defaults to the configured one)
 */
export const signUrl = (url: string, query = getSignedQuery()): string => {
  if (!query || !isRemoteUrl(url)) {
    return url;
  }
  const hashIndex = url.indexOf('#');
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const withoutHash = stripSignature(hashIndex === -1 ? url : url.slice(0, hashIndex));
  const separator = withoutHash.indexOf('?') === -1 ? '?' : '&';
  return `${withoutHash}${separator}${query}${hash}`;
};

/**
 * Signs every absolute URL of the given origin found in HTML (src, srcset,
 * inline url(...)...). Anchors are left untouched: their URLs are handled by
 * the host app, not loaded by the WebView.
 * @param html HTML content
 * @param origin CDN origin (protocol and host)
 */
export const signHtmlUrls = (html: string, origin?: string): string => {
  const query = getSignedQuery();
  if (!query || !origin || !html) {
    return html;
  }
  const cdnUrlRegExp = new RegExp(`${escapeRegExp(origin)}[^"'\\s()<>]*`, 'g');
  return html.replace(cdnUrlRegExp, (url: string, offset: number) => {
    const tagStart = html.lastIndexOf('<', offset);
    if (tagStart !== -1 && /^<a\s/i.test(html.slice(tagStart, tagStart + 3))) {
      return url;
    }
    // srcset entries are separated by commas
    const trailingComma = url.charAt(url.length - 1) === ',' ? ',' : '';
    const cleanUrl = trailingComma ? url.slice(0, -1) : url;
    return `${signUrl(cleanUrl, query)}${trailingComma}`;
  });
};

/**
 * Resolves the url(...) references of a stylesheet against its own URL and
 * signs those of the same origin, so fonts and background images do not depend
 * on cookies either.
 * @param css Stylesheet source
 * @param cssUrl Stylesheet URL
 */
export const signCssUrls = (css: string, cssUrl: string): string => {
  const query = getSignedQuery();
  const origin = getOrigin(cssUrl);
  if (!query || !origin) {
    return css;
  }
  const baseUrl = stripSignature(cssUrl);
  return css.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/g,
    (match: string, quote: string, ref: string) => {
      if (/^(data:|blob:|#)/i.test(ref)) {
        return match;
      }
      let absolute: string;
      try {
        absolute = new URL(ref, baseUrl).toString();
      } catch (ex) {
        return match;
      }
      if (absolute.indexOf(origin) !== 0) {
        return match;
      }
      return `url(${quote}${signUrl(absolute, query)}${quote})`;
    },
  );
};

const loadableCssUrls = new Map<string, string>();

/**
 * Clears the stylesheets cache (to be called when the signature changes)
 */
export const clearLoadableCssUrls = (): void => {
  loadableCssUrls.clear();
};

/**
 * Returns the URL to use in a <link> for a contents stylesheet. When signing is
 * needed, the stylesheet is downloaded with the signature, its url(...)
 * references are signed and it is served from a blob: URL (cached, so the
 * same stylesheet always gets the same URL). On failure, the signed URL of the
 * stylesheet itself is returned.
 * @param cssUrl Stylesheet URL
 */
export const getLoadableCssUrl = async (cssUrl: string): Promise<string> => {
  if (!getSignedQuery() || !isRemoteUrl(cssUrl)) {
    return cssUrl;
  }
  const cached = loadableCssUrls.get(cssUrl);
  if (cached) {
    return cached;
  }
  try {
    const response = await fetch(signUrl(cssUrl), { credentials: 'omit' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const css = await response.text();
    const blob = new Blob([signCssUrls(css, cssUrl)], { type: 'text/css' });
    const blobUrl = URL.createObjectURL(blob);
    loadableCssUrls.set(cssUrl, blobUrl);
    return blobUrl;
  } catch (ex) {
    console.error(`Error downloading contents styles: ${(ex as Error).message}`);
    return signUrl(cssUrl);
  }
};
