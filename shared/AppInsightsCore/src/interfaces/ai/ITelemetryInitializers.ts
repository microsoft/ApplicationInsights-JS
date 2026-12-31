// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ITelemetryItem } from "./ITelemetryItem";
import { ILegacyUnloadHook } from "./IUnloadHook";

/**
 * Receives an item for in-place enrichment. Returning `false` stops processing and discards the item.
 * @param item - Telemetry item to inspect or modify before transmission.
 */
export declare type TelemetryInitializerFunction = <T extends ITelemetryItem>(item: T) => boolean | void;

/** Registration handle returned when a telemetry initializer is added to the pipeline. */
export interface ITelemetryInitializerHandler extends ILegacyUnloadHook {
    /** Stops invoking this initializer for subsequent telemetry items. */
    remove(): void;
}

/** Registers callbacks that can enrich or drop items before channel processing. */
export interface ITelemetryInitializerContainer {
    /**
     * Add a telemetry processor to decorate or drop telemetry events.
     * @param telemetryInitializer - The Telemetry Initializer function
     * @returns - A ITelemetryInitializerHandler to enable the initializer to be removed
     */
    addTelemetryInitializer(telemetryInitializer: TelemetryInitializerFunction): ITelemetryInitializerHandler | void;
}
