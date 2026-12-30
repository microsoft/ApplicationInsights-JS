// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import {
    IAutoExceptionTelemetry, IEventTelemetry, IExceptionTelemetry, IPageViewTelemetry, ITraceTelemetry,
    fieldRedaction, getDocument, getLocation
} from "@microsoft/applicationinsights-core-js";
import { isDate, isError, isNumber, isString, objCreate, objForEachKey, objHasOwn, strIndexOf, strTrim, utcNow } from "@nevware21/ts-utils";
import { LogRecord } from "@opentelemetry/api-logs";

type Properties = { [key: string]: any };
type Warn = (message: string) => void;

const PAGE_VIEW_EVENT = "browser.page_view";

interface ITelemetryProperties {
    properties?: Properties;
    measurements?: { [key: string]: number };
}

function _finite(value: any): value is number {
    return isNumber(value) && isFinite(value);
}

function _severity(value: number): number {
    // Application Insights Verbose/Information/Warning/Error/Critical -> OTel severity.
    return _finite(value) && Math.floor(value) === value ? [5, 9, 13, 17, 21][value] : undefined;
}

function _serialize(value: any): string {
    if (isString(value)) {
        return value;
    }
    if (value === null || isNumber(value) || typeof value === "boolean") {
        return "" + value;
    }
    try {
        return JSON.stringify(value) || "";
    } catch (e) {
        return "";
    }
}

function _attributes(telemetry: ITelemetryProperties, custom: Properties, warn: Warn): { [key: string]: string | number } {
    const result = objCreate(null);
    let dropped = false;
    function set(key: string, value: string | number) {
        // These attributes change the envelope kind, sampling or identity in the distro exporter.
        // Legacy custom properties must remain custom properties, not collection controls.
        if (key === "__proto__" || key === "exception.type" || key === "exception.message" ||
            key === "exception.stacktrace" || key === "browser.navigation.duration" || key === "microsoft.sample_rate" ||
            key === "session.id" || key === "user.id" || key === "user.account.id" ||
            key === "enduser.id" || key === "enduser.pseudo.id" ||
            key === "user_agent.os.name" || key === "user_agent.os.version") {
            dropped = true;
            return;
        }
        if (objHasOwn(result, key) && typeof result[key] !== typeof value) {
            dropped = true;
            if (!isNumber(value)) {
                return;
            }
        }
        result[key] = value;
    }
    objForEachKey(telemetry.properties || {}, (key, value) => {
        if (value !== undefined) {
            set(key, _serialize(value));
        }
    });
    objForEachKey(telemetry.measurements || {}, (key, value) => {
        if (_finite(value)) {
            set(key, value);
        }
    });
    objForEachKey(custom || {}, (key, value) => {
        if (value !== undefined) {
            set(key, _finite(value) ? value : _serialize(value));
        }
    });
    if (dropped) {
        warn("Some custom fields were dropped. Use non-reserved keys and distinct dimension and measurement names.");
    }
    return result;
}

export function eventRecord(event: IEventTelemetry, custom: Properties, warn: Warn): LogRecord {
    if (event.iKey !== undefined) {
        warn("Per-item iKey routing is unsupported; item dropped. Create a client with the intended connectionString.");
        return;
    }
    const name = event.name;
    if (!isString(name) || !strTrim(name)) {
        throw new TypeError("Event name is required.");
    }
    if (name === "exception" || name === PAGE_VIEW_EVENT || name === "browser.navigation" ||
        name === "browser.console" || name === "browser.page_visit") {
        warn("trackEvent uses a reserved event name. Choose a different name; item dropped.");
        return;
    }
    return { eventName: name, attributes: _attributes(event, custom, warn) };
}

export function pageViewName(name?: string): string {
    if (isString(name)) {
        return name;
    }
    const doc = getDocument();
    return (doc && doc.title) || "";
}

export function pageViewRecord(page: IPageViewTelemetry, custom: Properties, warn: Warn, elapsed?: number): LogRecord {
    if (page.iKey !== undefined) {
        warn("Per-item iKey routing is unsupported; item dropped. Create a client with the intended connectionString.");
        return;
    }
    const explicitName = page.name;
    const name = pageViewName(explicitName);
    const location = getLocation();
    const url = fieldRedaction(isString(page.uri) ? page.uri : location && location.href, undefined);
    const doc = page.refUri === undefined && getDocument();
    const referrer = fieldRedaction(doc ? doc.referrer : page.refUri, undefined);
    const properties = page.properties;
    const measurements = page.measurements;
    const fields = _attributes({ properties, measurements }, custom, warn);
    const propertyDuration = properties && properties.duration;
    const suppliedDuration = propertyDuration === undefined || propertyDuration === null ? fields.duration : propertyDuration;
    const duration = elapsed !== undefined ? elapsed : (isNumber(suppliedDuration) ||
        (isString(suppliedDuration) && strTrim(suppliedDuration)) ? Number(suppliedDuration) : undefined);
    const hasDuration = _finite(duration) && duration >= 0;
    const startTime = page.startTime;
    const timestamp = isDate(startTime) && _finite(startTime.getTime()) ? startTime.getTime() :
        (hasDuration ? Math.max(0, utcNow() - duration) : undefined);
    const attributes = objCreate(null);
    let remaining = 127;

    // Internal record format of the pinned browser distro. The exporter regression test guards this mapping.
    attributes["browser.page_view.name_source"] = name ? (isString(explicitName) ? "explicit" : "document_title") : "url_path";
    if (isString(url)) {
        attributes["url.full"] = url;
        remaining--;
    }
    if (hasDuration) {
        attributes["browser.page_view.duration"] = duration;
        remaining--;
    }
    if (isString(referrer)) {
        attributes["browser.page_view.referrer"] = referrer;
        remaining--;
    }
    if (isString(page.pageType)) {
        fields.pageType = page.pageType;
    }
    if (typeof page.isLoggedIn === "boolean") {
        fields.isLoggedIn = String(page.isLoggedIn);
    }
    objForEachKey(fields, (key, value) => {
        if (key !== "duration" && key !== "url.full" && strIndexOf(key, "browser.page_view.") !== 0 && remaining > 0) {
            attributes[key] = value;
            remaining--;
        }
    });
    return { eventName: PAGE_VIEW_EVENT, body: name || url || "Page View", timestamp, attributes };
}

export function traceRecord(trace: ITraceTelemetry, custom: Properties, warn: Warn): LogRecord {
    if (trace.iKey !== undefined) {
        warn("Per-item iKey routing is unsupported; item dropped. Create a client with the intended connectionString.");
        return;
    }
    if (!isString(trace.message)) {
        throw new TypeError("Trace message must be a string.");
    }
    return {
        body: trace.message,
        severityNumber: _severity(trace.severityLevel),
        attributes: _attributes(trace, custom, warn)
    };
}

export function exceptionRecord(input: IExceptionTelemetry | Error | string, custom: Properties, warn: Warn): LogRecord {
    // The legacy formatter adds the type prefix only when the message does not already contain the type name.
    const telemetry: IExceptionTelemetry = isString(input) ? {
        exception: { name: "string", message: strIndexOf(input, "string") === -1 ? "string: " + input : input }
    } : isError(input) ? { exception: input } : input;
    const value = telemetry && (telemetry.exception || telemetry.error);
    const error = isString(value) ? { name: "String", message: value } : value;
    if (!error || !isString(error.message)) {
        throw new TypeError("An exception is required.");
    }
    const attributes = _attributes(telemetry, custom, warn);
    const result = objCreate(null);
    const hasId = isString(telemetry.id) && !!telemetry.id;
    const limit = hasId ? 124 : 125;
    let count = 0;
    // Reserve three of the provider's default 128 attribute slots, including for integer-like keys.
    objForEachKey(attributes, (key, value) => {
        if (count++ < limit) {
            result[key] = value;
        }
    });
    if (count > limit) {
        warn("Too many exception custom fields; extra fields dropped.");
    }
    if (hasId) {
        result.id = telemetry.id;
    }
    const auto = error as IAutoExceptionTelemetry;
    const details = (auto.error || error) as Error;
    result["exception.type"] = isString(auto.typeName) ? auto.typeName : isString(details.name) ? details.name : "Error";
    result["exception.message"] = error.message;
    const stack = auto.stackDetails;
    const stackText = stack ? (stack.obj ? stack.obj.join("\n") : stack.src) : details.stack;
    if (isString(stackText)) {
        result["exception.stacktrace"] = stackText;
    }
    return { eventName: "exception", severityNumber: _severity(telemetry.severityLevel), attributes: result };
}
