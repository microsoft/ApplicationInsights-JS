// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { OTelException } from "../../IException";
import { OTelTimeInput } from "../../IOTelHrTime";
import { IDistributedTraceContext } from "../../ai/IDistributedTraceContext";
import { IOTelApi } from "../IOTelApi";
import { IOTelAttributes } from "../IOTelAttributes";
import { IReadableSpan } from "./IReadableSpan";

/**
 * The context to use for creating a Span
 */
export interface IOTelSpanCtx {
    /**
     * The current {@link IOTelApi} instance that is being used.
     */
    api: IOTelApi;

    // /**
    //  * The current {@link IOTelResource} instance to use for this Span Context
    //  */
    // resource?: IOTelResource;
    
    // /**
    //  * The current {@link IOTelInstrumentationScope} instrumentationScope instance to
    //  * use for this Span Context
    //  */
    // instrumentationScope?: IOTelInstrumentationScope;

    // /**
    //  * The context for the current instance (not currently used)
    //  */
    // context?: IOTelContext;
    
    /** Trace identifiers and flags assigned to this span, distinct from its parent context. */
    spanContext: IDistributedTraceContext;

    /**
     * Identifies the user provided start time of the span
     */
    startTime?: OTelTimeInput;

    /** Trace context of the parent span, absent for a root span. */
    parentSpanContext?: IDistributedTraceContext;
    
    /** Initial attributes copied to the span when recording starts. */
    attributes?: IOTelAttributes;

    // links?: IOTelLink[];

    /** Set to `false` to create a non-recording span. Trace suppression can also disable recording. */
    isRecording?: boolean;

    /**
     * Called after `end()` finalizes the end time and duration but before it marks the span as ended.
     * @param span - During the callback, `span.ended` is `false` and `span.isRecording()` remains `true` for recording spans.
     */
    onEnd?: (span: IReadableSpan) => void;

    /**
     * When an exception is recorded via the span's recordException API this callback will be called
     * to process the exception. Unlike the OpenTelemetry spec this callback also provides the span instance
     * to allow implementations to associate the exception with the span as needed.
     * It is also called immediately when recordException is called rather than waiting until the span ends.
     * @param span - The span associated with the exception
     * @param exception - The exception to process
     * @param time - The time the exception occurred
     * @returns
     */
    onException?: (span: IReadableSpan, exception: OTelException, time?: OTelTimeInput) => void;
}
