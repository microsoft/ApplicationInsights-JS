// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { MicrosoftOpenTelemetryBrowserOptions } from "@microsoft/opentelemetry-browser";
import { arrForEach, isArray, isBoolean, isPlainObject, isString, objGetOwnPropertyNames, strTrim } from "@nevware21/ts-utils";

/** Startup-only settings supported by the internal, manual-telemetry compatibility shim. */
export interface ICompatibilityConfig {
    connectionString?: string;
    disableTelemetry?: boolean;
    isStorageUseDisabled?: boolean;
    disableCookiesUsage?: boolean;
}

function _hasSupportedIngestionEndpoint(connectionString: string): boolean {
    let endpoint: string;
    let endpointSuffix: string;
    let location: string;
    let malformed = false;
    arrForEach(connectionString.split(";"), (field) => {
        if (!strTrim(field)) {
            return;
        }
        const separator = field.indexOf("=");
        if (separator <= 0) {
            malformed = true;
            return;
        }
        // Match the pinned distro's case-insensitive, last-value-wins parsing.
        const key = strTrim(field.substring(0, separator)).toLowerCase();
        if (key === "ingestionendpoint") {
            endpoint = strTrim(field.substring(separator + 1));
        } else if (key === "endpointsuffix") {
            endpointSuffix = strTrim(field.substring(separator + 1));
        } else if (key === "location") {
            location = strTrim(field.substring(separator + 1));
        }
    });
    if (malformed) {
        return false;
    }
    if (endpoint === undefined) {
        if (endpointSuffix === undefined) {
            return true;
        }
        if (!endpointSuffix) {
            return false;
        }
        endpoint = "https://" + (location ? location + "." : "") + "dc." + endpointSuffix;
    }
    // URL parsers strip control whitespace, and the pinned exporter appends its path after any query or fragment.
    if (/[\t\r\n?#]/.test(endpoint)) {
        return false;
    }
    try {
        const url = new URL(endpoint);
        // Some browsers percent-encode spaces in a hostname instead of rejecting the URL.
        return !/[\s%]/.test(url.hostname) && (url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" ||
            url.hostname === "localhost." || url.hostname === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(url.hostname))));
    } catch (e) {
        return false;
    }
}

/** Reject untranslatable settings rather than silently bypassing an existing collection policy. */
export function translateConfig(
    config: ICompatibilityConfig,
    warn: (message: string) => void
): MicrosoftOpenTelemetryBrowserOptions {
    if (!config || !isPlainObject(config) || isArray(config)) {
        warn("Provide a plain Application Insights config object.");
        return;
    }

    let unsupported = false;
    arrForEach(objGetOwnPropertyNames(config), (key) => {
        if (key !== "connectionString" && key !== "disableTelemetry" &&
            key !== "isStorageUseDisabled" && key !== "disableCookiesUsage") {
            unsupported = true;
        }
    });
    // Symbol settings cannot be translated either. Symbols are optional on legacy hosts.
    if (Object.getOwnPropertySymbols && Object.getOwnPropertySymbols(config).length) {
        unsupported = true;
    }
    if (unsupported) {
        warn("Unsupported configuration; telemetry is off. Use only connectionString, disableTelemetry, " +
            "isStorageUseDisabled, and disableCookiesUsage, or use native browser distro configuration.");
        return;
    }

    const connectionString = config.connectionString;
    const flags = [config.disableTelemetry, config.isStorageUseDisabled, config.disableCookiesUsage];
    let invalid = false;
    arrForEach(flags, (flag) => {
        if (flag !== undefined && !isBoolean(flag)) {
            invalid = true;
        }
    });
    if (invalid) {
        warn("Telemetry and storage flags must be booleans; telemetry is off.");
        return;
    }
    if (flags[0] === true) {
        return;
    }
    if (!isString(connectionString) || !strTrim(connectionString)) {
        warn("Set config.connectionString to a valid Azure Monitor connection string.");
        return;
    }
    if (!_hasSupportedIngestionEndpoint(connectionString)) {
        warn("Invalid IngestionEndpoint, EndpointSuffix, or connection string pair; telemetry is off. " +
            "Use HTTPS, or HTTP only for localhost or a loopback IP address, without a query or fragment.");
        return;
    }
    if (flags[1] === false || flags[2] === false) {
        warn("The compatibility shim does not use browser storage or cookies. Use the native distro for persistence.");
    }

    return {
        azureMonitor: { connectionString },
        pageView: { enabled: false },
        storage: { enabled: false },
        session: { enabled: false },
        userContext: { enabled: false },
        spanProcessors: []
    };
}
