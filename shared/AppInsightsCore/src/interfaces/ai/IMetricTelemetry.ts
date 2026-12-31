// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPartC } from "./IPartC";

// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** A numeric measurement or an aggregate of measurements with the same name. */
export interface IMetricTelemetry extends IPartC {
    /** Stable metric name shared by observations of the same quantity and unit. */
    name: string;

    /** Value for a single observation, or the arithmetic mean of the samples represented by this item. */
    average: number;

    /**
     * Number of observations represented by `average`. Omit for a single measurement.
     * @defaultValue 1
     */
    sampleCount?: number;

    /** Smallest observation in the aggregate. Omit for a single measurement. */
    min?: number;

    /** Largest observation in the aggregate. Omit for a single measurement. */
    max?: number;

    /** Standard deviation of the observations. Omit when reporting a single measurement. */
    stdDev?: number;

    /** Instrumentation key override for this item. Omit it to use the SDK's configured destination. */
    iKey?: string;
}
