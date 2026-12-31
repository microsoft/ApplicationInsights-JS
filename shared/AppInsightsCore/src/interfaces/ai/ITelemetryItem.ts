// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.
"use strict";

/**
 * Named unit of telemetry passed through the core pipeline. Plugins can enrich it before channel serialization.
 */
export interface ITelemetryItem {
    /**
     * Common Schema version of the item. The core supplies `4.0` when omitted.
     */
    ver?: string;

    /**
     * Required name identifying the kind of telemetry being reported, not a unique ID for each occurrence.
     */
    name: string;

    /**
     * ISO timestamp for the event. Defaults to the time the core processes the tracking call.
     */
    time?: string;

    /**
     * Destination instrumentation key. Defaults to the key configured on the core.
     */
    iKey?: string;

    /**
     * System context properties of the telemetry item, example: ip address, city etc
     */
    ext?: {[key: string]: any};

    /**
     * System context property extensions that are not global (not in ctx)
     */
    tags?: Tags; // Tags[] is deprecated since 4.1.0

    /**
     * Additional application-defined dimensions for this occurrence.
     */
    data?:ICustomProperties;

    /**
     * Schema name for the domain-specific payload, such as `EventData`.
     */
    baseType?: string;

    /**
     * Domain-specific fields matching `baseType`, such as an event name and measurements.
     */
    baseData?: { [key: string]: any };

}

/** Map of telemetry context keys to values associated with the item. */
export interface Tags {
    [key: string]: any;
}

/** Application-defined dimensions to attach to a telemetry item as name and value pairs. */
export interface ICustomProperties {
    [key: string]: any;
}
