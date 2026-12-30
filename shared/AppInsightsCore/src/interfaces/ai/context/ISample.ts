// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ITelemetryItem } from "../ITelemetryItem";

/** Sampling policy applied by the channel before buffering telemetry. */
export interface ISample {
    /**
     * Sample rate
     */
    sampleRate: number;

    /**
     * Determines whether to retain a telemetry item under the current sampling policy.
     * @param envelope - Item whose context is used for the sampling decision.
     * @returns `true` to retain the item or `false` to discard it.
     */
    isSampledIn(envelope: ITelemetryItem): boolean;
}