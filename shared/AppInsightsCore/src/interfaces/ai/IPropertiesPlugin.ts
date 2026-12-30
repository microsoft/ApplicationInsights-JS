// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ITelemetryContext } from "./ITelemetryContext";

/** Provides the shared context used to enrich events as they enter the pipeline. */
export interface IPropertiesPlugin {
    /** Shared context used to populate common fields on outgoing telemetry. */
    readonly context: ITelemetryContext;
}