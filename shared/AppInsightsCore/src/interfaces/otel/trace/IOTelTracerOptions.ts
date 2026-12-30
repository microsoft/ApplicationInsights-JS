// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Options associated with the instrumentation scope when acquiring an OpenTelemetry tracer. */
export interface IOTelTracerOptions {
    /**
     * The schemaUrl of the tracer or instrumentation library
     */
    schemaUrl?: string;
}
