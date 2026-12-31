// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/**
 * Legacy trace fields used by the properties plugin to populate operation context.
 * @deprecated Read the active context with `appInsights.getTraceCtx()` or `appInsights.core.getTraceCtx()`.
 * Use `appInsights.core.setTraceCtx()` to replace the entire context.
 * @example
 * ```ts
 * import type { ApplicationInsights } from "@microsoft/applicationinsights-web";
 *
 * function currentOperation(sdk: ApplicationInsights) {
 *     const ctx = sdk.getTraceCtx();
 *     if (ctx) {
 *         return { traceId: ctx.traceId, spanId: ctx.spanId, flags: ctx.traceFlags, name: ctx.pageName };
 *     }
 * }
 * ```
 * @see
 * [Context](https://microsoft.github.io/ApplicationInsights-JS/webSdk/applicationinsights-core-js/interfaces/IDistributedTraceContext.html)
 * @see
 * [Trace API](https://microsoft.github.io/ApplicationInsights-JS/webSdk/applicationinsights-core-js/interfaces/ITraceHost.html#getTraceCtx)
 */
export interface ITelemetryTrace {
    /**
     * The trace ID for this telemetry context. A 32 lowercase hex character string.
     * @deprecated Read `traceId` from the context returned by `getTraceCtx()`.
     */
    traceID?: string;

    /**
     * The parent span ID. A 16 lowercase hex character string.
     * @deprecated Read `spanId` from the context returned by `getTraceCtx()`.
     */
    parentID?: string;

    /**
     * An integer representation of the W3C TraceContext trace-flags.
     * @deprecated Read `traceFlags` from the context returned by `getTraceCtx()`.
     *
     * @see {@link https://www.w3.org/TR/trace-context/#trace-flags | W3C TraceContext trace-flags}
     */
    traceFlags?: number;

    /**
     * The operation/page name for this trace context.
     * @deprecated Read `pageName` from the context returned by `getTraceCtx()`.
     */
    name?: string;
}
