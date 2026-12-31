// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IOTelSpanOptions } from "./IOTelSpanOptions";
import { IReadableSpan } from "./IReadableSpan";

/**
 * OpenTelemetry tracer interface for creating and managing spans within a trace.
 *
 * A tracer is responsible for creating spans that represent units of work within a distributed system.
 * Each tracer is typically associated with a specific instrumentation library or component,
 * allowing for fine-grained control over how different parts of an application generate telemetry.
 *
 * @example
 * ```typescript
 * import type { IOTelTracer } from "@microsoft/applicationinsights-core-js";
 *
 * function countItems(tracer: IOTelTracer, items: string[]) {
 *     return tracer.startActiveSpan("catalog.count", { attributes: { "catalog.size": items.length } }, () => items.length);
 * }
 * ```
 *
 * @see {@link IReadableSpan} - Interface for individual spans
 * @see {@link IOTelSpanOptions} - Configuration options for span creation
 *
 * @since 3.4.0
 */
export interface IOTelTracer {
    /**
     * Creates and starts a new span without setting it as the active span in the current context.
     *
     * This method creates a span but does NOT modify the current execution context.
     * The caller is responsible for managing the span's lifecycle, including calling `end()`
     * when the operation completes.
     *
     * @param name - The name of the span, should be descriptive of the operation being traced
     * @param options - Optional configuration for span creation (parent context, attributes, etc.)
     *
     * @returns The newly created span, or null if span creation failed
     *
     * @remarks
     * - The returned span must be manually ended by calling `span.end()`
     * - This span will not automatically become the parent for spans created in nested operations
     * - Use `startActiveSpan` if you want automatic context management
     *
     * @example
     * ```typescript
     * import type { IOTelTracer } from "@microsoft/applicationinsights-core-js";
     *
     * function refresh(tracer: IOTelTracer, run: () => void) {
     *     const span = tracer.startSpan("refresh");
     *     try {
     *         run();
     *     } finally {
     *         if (span) {
     *             span.end();
     *         }
     *     }
     * }
     * ```
     */
    startSpan(name: string, options?: IOTelSpanOptions): IReadableSpan | null;

    /**
     * Runs a callback with a new active span. The SDK ends the span when the callback returns, throws,
     * or its returned promise settles. Do not end the span manually.
     * @param name - Operation name for the span.
     * @param fn - Work to run even when no span can be created. Check the span before using it.
     * @returns The callback result, including a promise if the callback is asynchronous.
     */
    startActiveSpan<F extends (span: IReadableSpan) => unknown>(name: string, fn: F): ReturnType<F>;
    /**
     * Runs a callback with a configured active span and ends the span automatically when the work completes.
     * @param name - Operation name for the span.
     * @param options - Initial attributes, span kind and timing options.
     * @param fn - Work to run even when no span can be created. Check the span before using it.
     * @returns The callback result, including a promise if the callback is asynchronous.
     */
    startActiveSpan<F extends (span: IReadableSpan) => unknown>(name: string, options: IOTelSpanOptions,fn: F ): ReturnType<F>;
  }
