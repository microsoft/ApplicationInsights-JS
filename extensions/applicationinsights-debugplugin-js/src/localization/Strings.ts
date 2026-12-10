// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { isString, objForEachKey } from "@microsoft/applicationinsights-core-js";
import { objHasOwnProperty } from "@nevware21/ts-utils";

/**
 * Default English resources. Placeholder names in braces must be preserved in translations.
 * SDK identifiers, telemetry values and JavaScript syntax are not translated.
 */
export const defaultDebugPluginStrings = {
    dashboard: "dashboard",
    showDashboard: "show dashboard",
    closeDashboard: "close dashboard",
    clearEvents: "clear events",
    copyCurrentNode: "copy current node",
    filterText: "filter text",
    filterNodes: "filter nodes...",
    other: "other",
    appInsights: "AppInsights",
    config: "config",
    empty: "<empty>",
    maxDepth: "<max allowed depth reached>",
    circularValue: "<circular ({key} - \"{name}\")>",
    circularNode: "<circular ({key}) - \"{name}\">",
    object: "obj",
    property: "{key}: ",
    arrayNode: "{key}: [{count}]",
    objectNode: "{key}: {{count}}",
    namedObjectNode: "{key}:  <\"{name}\"> {{count}}",
    valueNode: "{key}: {value}",
    seconds: "{seconds}s",
    timestamp: "[{time}]",
    notification: "Notification:{name}",
    perfNotification: "Notification:perfEvent[{name}]",
    preProcessArgs: "[{name}] preProcess - funcArgs: ",
    preProcessOriginalArgs: "[{name}] preProcess - orgArgs: ",
    complete: "[{name}] complete"
};

/** Translatable debug plugin messages and whole-message templates. */
export type IDebugPluginStrings = typeof defaultDebugPluginStrings;

/** Resolve a partial resource table without modifying the host's overrides or the defaults. */
export function resolveDebugPluginStrings(overrides?: Partial<IDebugPluginStrings>): IDebugPluginStrings {
    const strings = {} as IDebugPluginStrings;
    objForEachKey(defaultDebugPluginStrings, (key, value) => {
        strings[key] = overrides && isString(overrides[key]) ? overrides[key] : value;
    });
    return strings;
}

/** Substitute named placeholders once, leaving placeholder-like text in values untouched. */
export function formatDebugPluginMessage(template: string, values: { [key: string]: string | number }): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => {
        return objHasOwnProperty(values, key) ? String(values[key]) : match;
    });
}
