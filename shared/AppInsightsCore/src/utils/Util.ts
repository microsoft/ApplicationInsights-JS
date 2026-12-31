// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrForEach, arrIndexOf, getPerformance, isNullOrUndefined, strIndexOf, utcNow as dateNow } from "@nevware21/ts-utils";
import { DEFAULT_BREEZE_ENDPOINT, DEFAULT_BREEZE_PATH } from "../constants/Constants";
import { STR_EMPTY } from "../constants/InternalConstants";
import { createDistributedTraceContext } from "../core/TelemetryHelpers";
import { ICorrelationConfig } from "../interfaces/ai/ICorrelationConfig";
import { IDiagnosticLogger } from "../interfaces/ai/IDiagnosticLogger";
import { IDistributedTraceContext } from "../interfaces/ai/IDistributedTraceContext";
import { ITelemetryTrace } from "../interfaces/ai/context/ITelemetryTrace";
import { RequestHeaders, eRequestHeaders } from "../telemetry/RequestResponseHeaders";
import { dataSanitizeString } from "../telemetry/ai/Common/DataSanitizer";
import { urlParseFullHost, urlParseUrl } from "./UrlHelperFuncs";

// listing only non-geo specific locations
const _internalEndpoints: string[] = [
    DEFAULT_BREEZE_ENDPOINT + DEFAULT_BREEZE_PATH,
    "https://breeze.aimon.applicationinsights.io" + DEFAULT_BREEZE_PATH,
    "https://dc-int.services.visualstudio.com" + DEFAULT_BREEZE_PATH
];

let _correlationIdPrefix: string = "cid-v1:";

/**
 * Checks an endpoint against the SDK's built-in ingestion URLs to avoid tracking its own requests.
 * @param endpointUrl - Full endpoint URL to compare, ignoring case.
 * @returns Whether the URL matches a known internal endpoint.
 */
export function isInternalApplicationInsightsEndpoint(endpointUrl: string): boolean {
    return arrIndexOf(_internalEndpoints, endpointUrl.toLowerCase()) !== -1;
}

/**
 * Changes the shared prefix used for application IDs in request correlation context.
 * @param prefix - Prefix to use for subsequent correlation operations.
 */
export function correlationIdSetPrefix(prefix: string) {
    _correlationIdPrefix = prefix;
}

/** Returns the prefix used to identify an application ID in request correlation context. */
export function correlationIdGetPrefix() {
    return _correlationIdPrefix;
}

/**
 * Checks if a request url is not on a excluded domain list and if it is safe to add correlation headers.
 * Headers are always included if the current domain matches the request domain. If they do not match (CORS),
 * they are regex-ed across correlationHeaderDomains and correlationHeaderExcludedDomains to determine if headers are included.
 * Some environments don't give information on currentHost via window.location.host (e.g. Cordova). In these cases, the user must
 * manually supply domains to include correlation headers on. Else, no headers will be included at all.
 * @param config - Correlation switches, domain filters and exclusion patterns.
 * @param requestUrl - Absolute URL of the outgoing request.
 * @param currentHost - Host of the current page for same-origin comparison.
 */
export function correlationIdCanIncludeCorrelationHeader(config: ICorrelationConfig, requestUrl: string, currentHost?: string) {
    if (!requestUrl || (config && config.disableCorrelationHeaders)) {
        return false;
    }

    if (config && config.correlationHeaderExcludePatterns) {
        for (let i = 0; i < config.correlationHeaderExcludePatterns.length; i++) {
            if (config.correlationHeaderExcludePatterns[i].test(requestUrl)) {
                return false;
            }
        }
    }

    let requestHost = urlParseUrl(requestUrl).host.toLowerCase();
    if (requestHost && (strIndexOf(requestHost, ":443") !== -1 || strIndexOf(requestHost, ":80") !== -1)) {
        // [Bug #1260] IE can include the port even for http and https URLs so if present
        // try and parse it to remove if it matches the default protocol port
        requestHost = (urlParseFullHost(requestUrl, true) || "").toLowerCase();
    }

    if ((!config || !config.enableCorsCorrelation) && (requestHost && requestHost !== currentHost)) {
        return false;
    }

    const includedDomains = config && config.correlationHeaderDomains;
    if (includedDomains) {
        let matchExists: boolean;
        arrForEach(includedDomains, (domain) => {
            const regex = new RegExp(domain.toLowerCase().replace(/\\/g, "\\\\").replace(/\./g, "\\.").replace(/\*/g, ".*"));
            matchExists = matchExists || regex.test(requestHost);
        });

        if (!matchExists) {
            return false;
        }
    }

    const excludedDomains = config && config.correlationHeaderExcludedDomains;
    if (!excludedDomains || excludedDomains.length === 0) {
        return true;
    }

    for (let i = 0; i < excludedDomains.length; i++) {
        const regex = new RegExp(excludedDomains[i].toLowerCase().replace(/\\/g, "\\\\").replace(/\./g, "\\.").replace(/\*/g, ".*"));
        if (regex.test(requestHost)) {
            return false;
        }
    }

    // if we don't know anything about the requestHost, require the user to use included/excludedDomains.
    // Previously we always returned false for a falsy requestHost
    return requestHost && requestHost.length > 0;
}

/**
 * Combines target appId and target role name from response header.
 * @param responseHeader - Request-Context response header to inspect.
 */
export function correlationIdGetCorrelationContext(responseHeader: string) {
    if (responseHeader) {
        const correlationId = correlationIdGetCorrelationContextValue(responseHeader, RequestHeaders[eRequestHeaders.requestContextTargetKey]);
        if (correlationId && correlationId !== _correlationIdPrefix) {
            return correlationId;
        }
    }
}

/**
 * Gets key from correlation response header
 * @param responseHeader - Request-Context response header to inspect.
 * @param key - Name of the field to extract.
 */
export function correlationIdGetCorrelationContextValue(responseHeader: string, key: string) {
    if (responseHeader) {
        const keyValues = responseHeader.split(",");
        for (let i = 0; i < keyValues.length; ++i) {
            const keyValue = keyValues[i].split("=");
            if (keyValue.length === 2 && keyValue[0] === key) {
                return keyValue[1];
            }
        }
    }
}

export function AjaxHelperParseDependencyPath(logger: IDiagnosticLogger, absoluteUrl: string, method: string, commandName: string) {
    let target, name = commandName, data = commandName;

    if (absoluteUrl && absoluteUrl.length > 0) {
        const parsedUrl: HTMLAnchorElement = urlParseUrl(absoluteUrl);
        target = parsedUrl.host;
        if (!name) {
            if (parsedUrl.pathname != null) {
                let pathName: string = (parsedUrl.pathname.length === 0) ? "/" : parsedUrl.pathname;
                if (pathName.charAt(0) !== "/") {
                    pathName = "/" + pathName;
                }
                data = parsedUrl.pathname;
                name = dataSanitizeString(logger, method ? method + " " + pathName : pathName);
            } else {
                name = dataSanitizeString(logger, absoluteUrl);
            }
        }
    } else {
        target = commandName;
        name = commandName;
    }

    return {
        target,
        name,
        data
    };
}

/** Returns milliseconds since the Unix epoch using navigation timing when available and the system clock otherwise. */
export function dateTimeUtilsNow() {
    // returns the window or webworker performance object
    let perf = getPerformance();
    if (perf && perf.now && perf.timing) {
        let now = perf.now() + perf.timing.navigationStart;
        // Known issue with IE where this calculation can be negative, so if it is then ignore and fallback
        if (now > 0) {
            return now;
        }
    }

    return dateNow();
}

/**
 * Computes the interval between two timestamps in the same units.
 * @param start - Beginning of the interval.
 * @param end - End of the interval.
 * @returns `end - start`, or `null` when either timestamp is zero or missing.
 */
export function dateTimeUtilsDuration(start: number, end: number): number {
    let result = null;
    if (start !== 0 && end !== 0 && !isNullOrUndefined(start) && !isNullOrUndefined(end)) {
        result = end - start;
    }

    return result;
}

/**
 * Creates a IDistributedTraceContext from an optional telemetryTrace
 * @param telemetryTrace - The telemetryTrace instance that is being wrapped
 * @param parentCtx - An optional parent distributed trace instance, almost always undefined as this scenario is only used in the case of multiple property handlers.
 * @returns A new IDistributedTraceContext instance that is backed by the telemetryTrace or temporary object
 * @deprecated This function is deprecated and will be removed in a future version. Use the createDistributedTraceContext function instead and set the necessary properties
 * on the context object directly.
 */
export function createDistributedTraceContextFromTrace(telemetryTrace?: ITelemetryTrace, parentCtx?: IDistributedTraceContext): IDistributedTraceContext {
    let traceCtx: IDistributedTraceContext = createDistributedTraceContext(parentCtx);
    if (telemetryTrace) {
        traceCtx.pageName = telemetryTrace.name || traceCtx.pageName || STR_EMPTY; // The name of the page
        traceCtx.traceId = telemetryTrace.traceID || traceCtx.traceId || STR_EMPTY; // 16 byte hex string
        traceCtx.spanId = telemetryTrace.parentID || traceCtx.spanId || STR_EMPTY; // 8 byte hex string
        traceCtx.traceFlags = (!isNullOrUndefined(telemetryTrace.traceFlags) ? telemetryTrace.traceFlags : traceCtx.traceFlags) || 0; // 1 byte hex string
    }

    return traceCtx
}
