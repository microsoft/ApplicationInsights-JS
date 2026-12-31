// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { getDocument, isString } from "@nevware21/ts-utils";
import { STR_EMPTY } from "../constants/InternalConstants";

let _document: any = getDocument() || {};

let _htmlAnchorIdx: number = 0;
// Use an array of temporary values as it's possible for multiple calls to parseUrl() will be called with different URLs
// Using a cache size of 5 for now as it current depth usage is at least 2, so adding a minor buffer to handle future updates
let _htmlAnchorElement: HTMLAnchorElement[] = [null, null, null, null, null];

/**
 * Parses a URL using a reusable anchor. Read the required fields before subsequent calls can reuse the same object.
 * @param url - URL assigned to the anchor.
 * @returns An anchor element, or a fallback object with `host` and `href` when the DOM is unavailable.
 */
export function urlParseUrl(url: string): HTMLAnchorElement {
    let anchorIdx = _htmlAnchorIdx;
    let anchorCache = _htmlAnchorElement;
    let tempAnchor = anchorCache[anchorIdx];
    if (!_document.createElement) {
        // Always create the temp instance if createElement is not available
        tempAnchor = { host: urlParseHost(url, true) } as HTMLAnchorElement;
    } else if (!anchorCache[anchorIdx]) {
        // Create and cache the unattached anchor instance
        tempAnchor = anchorCache[anchorIdx] = _document.createElement("a");
    }

    tempAnchor.href = url;

    // Move the cache index forward
    anchorIdx++;
    if (anchorIdx >= anchorCache.length) {
        anchorIdx = 0;
    }

    _htmlAnchorIdx = anchorIdx;

    return tempAnchor;
}

/**
 * Resolves a relative URL against the document base when the DOM is available.
 * @param url - Relative or absolute URL.
 * @returns The resolved URL, or the original string in hosts without DOM parsing.
 */
export function urlGetAbsoluteUrl(url: string): string {
    let result: string;
    const a = urlParseUrl(url);
    if (a) {
        result = a.href;
    }

    return result;
}

/**
 * Extracts the path component using a browser anchor element.
 * @param url - Relative or absolute URL.
 * @returns The path without query or fragment, or `undefined` when the host cannot resolve it.
 */
export function urlGetPathName(url: string): string {
    let result: string;
    const a = urlParseUrl(url);
    if (a) {
        result = a.pathname;
    }

    return result;
}

/**
 * Formats an HTTP request for display in dependency telemetry.
 * @param method - HTTP method to uppercase and prepend when present.
 * @param absoluteUrl - Request URL to display.
 * @returns The method and URL separated by a space, or just the URL when the method is empty.
 */
export function urlGetCompleteUrl(method: string, absoluteUrl: string) {
    if (method) {
        return method.toUpperCase() + " " + absoluteUrl;
    }

    return absoluteUrl;
}

// Fallback method to grab host from url if document.createElement method is not available
/**
 * Extracts the host and removes a leading `www` or numbered `www` prefix.
 * @param url - Absolute URL to inspect.
 * @param inclPort - Include a non-default port when `true`.
 * @returns The normalized host or an empty string when no host is found.
 */
export function urlParseHost(url: string, inclPort?: boolean) {
    let fullHost = urlParseFullHost(url, inclPort) || STR_EMPTY;
    if (fullHost) {
        const match = fullHost.match(/(www\d{0,5}\.)?([^\/:]{1,256})(:\d{1,20})?/i);
        if (match != null && match.length > 3 && isString(match[2]) && match[2].length > 0) {
            return match[2] + (match[3] || STR_EMPTY);
        }
    }

    return fullHost;
}

/**
 * Extracts the full host from an absolute URL, preserving any `www` prefix.
 * @param url - URL containing a scheme and host.
 * @param inclPort - Include a non-default port when `true`.
 * @returns The host or `null` if the URL cannot be matched.
 */
export function urlParseFullHost(url: string, inclPort?: boolean) {
    let result = null;
    if (url) {
        const match = url.match(/(\w{1,150}):\/\/([^\/:]{1,256})(:\d{1,20})?/i);
        if (match != null && match.length > 2 && isString(match[2]) && match[2].length > 0) {
            result = match[2] || STR_EMPTY;
            if (inclPort && match.length > 2) {
                const protocol = (match[1] || STR_EMPTY).toLowerCase();
                let port = match[3] || STR_EMPTY;
                // IE includes the standard port so pass it off if it's the same as the protocol
                if (protocol === "http" && port === ":80") {
                    port = STR_EMPTY;
                } else if (protocol === "https" && port === ":443") {
                    port = STR_EMPTY;
                }

                result += port;
            }
        }
    }

    return result;
}
