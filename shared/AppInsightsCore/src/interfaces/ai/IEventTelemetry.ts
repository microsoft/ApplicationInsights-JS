// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPartC } from "./IPartC";

/** Named application event with optional dimensions and numeric measurements. */
export interface IEventTelemetry extends IPartC {
    /** Stable name of the action to group in analytics. Put per-occurrence values in properties instead. */
    name: string;

    /** Instrumentation key override for this item. Omit it to use the SDK's configured destination. */
    iKey?: string;
}
