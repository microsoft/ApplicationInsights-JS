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
