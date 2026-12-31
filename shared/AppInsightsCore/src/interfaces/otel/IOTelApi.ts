// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ITraceHost } from "../ai/ITraceProvider";
import { IOTelConfig } from "./config/IOTelConfig";
import { ITraceApi } from "./trace/IOTelTraceApi";
import { IOTelTracerProvider } from "./trace/IOTelTracerProvider";

/**
 * The main OpenTelemetry API interface that provides access to all OpenTelemetry functionality.
 * This interface extends the IOTelTracerProvider and serves as the entry point for OpenTelemetry operations.
 *
 * @example
 * ```typescript
 * import type { IOTelApi } from "@microsoft/applicationinsights-core-js";
 *
 * function recordRefresh(api: IOTelApi) {
 *     const tracer = api.getTracer("catalog");
 *     return tracer.startActiveSpan("refresh", () => api.trace.getActiveSpan());
 * }
 * ```
 *
 * @since 3.4.0
 */
export interface IOTelApi extends IOTelTracerProvider {
    /**
     * The configuration object that contains all OpenTelemetry-specific settings.
     * This includes tracing configuration, error handlers, and other OpenTelemetry options.
     *
     * @remarks
     * Changes to this configuration after initialization may not take effect until
     * the next telemetry operation, depending on the implementation.
     */
    cfg: IOTelConfig;

    /**
     * The current {@link ITraceHost} instance for this IOTelApi instance, this is effectively
     * the OpenTelemetry ContextAPI instance without the static methods.
     * @returns The ContextManager instance
     */
    host: ITraceHost;
    
    /**
     * The current {@link ITraceApi} instance for this IOTelApi instance, this is
     * effectively the OpenTelemetry TraceAPI instance without the static methods.
     * @returns The current {@link ITraceApi} instance
     */
    trace: ITraceApi;

    // propagation?: IOTelPropagationApi;

    // metrics?: IOTelMetricsApi;
}
