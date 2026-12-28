// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { MicrosoftOpenTelemetryBrowserOptions } from "@microsoft/opentelemetry-browser";
import { arrForEach, arrIndexOf, isBoolean, isNumber, isPlainObject, isString, objGetOwnPropertyNames, strTrim } from "@nevware21/ts-utils";

/** Legacy settings that can be changed without replacing the browser distro. */
export interface ICompatibilityConfigUpdate {
    samplingPercentage?: number;
    onunloadDisableBeacon?: boolean;
}

/** Startup settings supported by the internal compatibility shim. */
export interface ICompatibilityConfig extends ICompatibilityConfigUpdate {
    connectionString?: string;
    instrumentationKey?: string;
    disableTelemetry?: boolean;
    isStorageUseDisabled?: boolean;
    disableCookiesUsage?: boolean;
    isCookieUseDisabled?: boolean;
    cookieCfg?: { enabled?: boolean };
    enableAutoRouteTracking?: boolean;
    autoTrackPageVisitTime?: boolean;
}

const RUNTIME_KEYS = ["samplingPercentage", "onunloadDisableBeacon"];
const STARTUP_KEYS = RUNTIME_KEYS.concat([
    "connectionString", "instrumentationKey", "disableTelemetry", "isStorageUseDisabled", "disableCookiesUsage", "isCookieUseDisabled",
    "cookieCfg", "enableAutoRouteTracking", "autoTrackPageVisitTime"
]);

function _hasOnlyKeys(value: object, allowed: string[]): boolean {
    let valid = isPlainObject(value) && !(Object.getOwnPropertySymbols && Object.getOwnPropertySymbols(value).length);
    if (valid) {
        arrForEach(objGetOwnPropertyNames(value), (key) => {
            if (arrIndexOf(allowed, key) === -1) {
                valid = false;
            }
        });
    }
    return valid;
}

function _isOptionalBoolean(value: boolean): boolean {
    return value === undefined || isBoolean(value);
}

function _isOptionalSamplingPercentage(value: number): boolean {
    return value === undefined || (isNumber(value) && value >= 0 && value <= 100);
}

/** Snapshot merge updates, preserving the distinction between omitted values and explicit resets. */
export function translateConfigUpdate(patch: ICompatibilityConfigUpdate): ICompatibilityConfigUpdate {
    if (!_hasOnlyKeys(patch, RUNTIME_KEYS)) {
        throw new TypeError("Only samplingPercentage and onunloadDisableBeacon can be updated at runtime.");
    }
    const update: ICompatibilityConfigUpdate = {};
    arrForEach(objGetOwnPropertyNames(patch), (key: keyof ICompatibilityConfigUpdate) => {
        if (key === "samplingPercentage") {
            const percentage = patch.samplingPercentage;
            if (!_isOptionalSamplingPercentage(percentage)) {
                throw new TypeError("samplingPercentage must be a finite number from 0 to 100.");
            }
            update.samplingPercentage = percentage;
        } else {
            const disabled = patch.onunloadDisableBeacon;
            if (!_isOptionalBoolean(disabled)) {
                throw new TypeError("onunloadDisableBeacon must be a boolean.");
            }
            update.onunloadDisableBeacon = disabled;
        }
    });
    return update;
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
    if (!_hasOnlyKeys(config, STARTUP_KEYS)) {
        warn("Unsupported configuration; telemetry is off. Use supported legacy settings or native browser distro configuration.");
        return;
    }

    const { disableTelemetry, isStorageUseDisabled, disableCookiesUsage, isCookieUseDisabled, cookieCfg,
        enableAutoRouteTracking, autoTrackPageVisitTime, samplingPercentage, onunloadDisableBeacon } = config;
    if (cookieCfg !== undefined && !_hasOnlyKeys(cookieCfg, ["enabled"])) {
        warn("Only cookieCfg.enabled is supported; telemetry is off.");
        return;
    }
    const cookiesEnabled = cookieCfg && cookieCfg.enabled;
    let invalid = false;
    arrForEach([disableTelemetry, isStorageUseDisabled, disableCookiesUsage, isCookieUseDisabled, cookiesEnabled,
        enableAutoRouteTracking, autoTrackPageVisitTime, onunloadDisableBeacon], (flag) => {
        if (!_isOptionalBoolean(flag)) {
            invalid = true;
        }
    });
    if (invalid || !_isOptionalSamplingPercentage(samplingPercentage)) {
        warn("Invalid collection settings; telemetry is off. Use boolean flags and samplingPercentage from 0 to 100.");
        return;
    }
    if (disableTelemetry === true) {
        return;
    }
    let connectionString = config.connectionString;
    if (connectionString === undefined) {
        const key = config.instrumentationKey;
        if (isString(key) && key.length === 36 && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(key)) {
            connectionString = "InstrumentationKey=" + key;
        }
    }
    if (!isString(connectionString) || !strTrim(connectionString)) {
        warn("Set a valid Azure Monitor connection string or legacy instrumentation key.");
        return;
    }
    if (!_hasSupportedIngestionEndpoint(connectionString)) {
        warn("Invalid IngestionEndpoint, EndpointSuffix, or connection string pair; telemetry is off. " +
            "Use HTTPS, or HTTP only for localhost or a loopback IP address, without a query or fragment.");
        return;
    }
    if (isStorageUseDisabled === false || disableCookiesUsage === false || isCookieUseDisabled === false || cookiesEnabled === true) {
        warn("The compatibility shim does not use browser storage or cookies. Use the native distro for persistence.");
    }
    if (autoTrackPageVisitTime && !enableAutoRouteTracking) {
        warn("autoTrackPageVisitTime requires enableAutoRouteTracking; telemetry is off.");
        return;
    }

    return {
        azureMonitor: { connectionString, disableBeacon: onunloadDisableBeacon },
        samplingPercentage,
        pageView: autoTrackPageVisitTime ? { enabled: true, autoTrackPageVisitTime: true } : { enabled: enableAutoRouteTracking === true },
        storage: { enabled: false },
        session: { enabled: false },
        userContext: { enabled: false },
        spanProcessors: []
    };
}
