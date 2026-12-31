// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { OTelSpanKind } from "../../../enums/otel/OTelSpanKind";
import { IOTelHrTime } from "../../IOTelHrTime";
import { IDistributedTraceContext } from "../../ai/IDistributedTraceContext";
import { IOTelAttributes } from "../IOTelAttributes";
import { IOTelSpan } from "./IOTelSpan";
import { IOTelSpanStatus } from "./IOTelSpanStatus";

/**
 * Provides an OpenTelemetry compatible Interface for the Open Telemetry Sdk-Trace-Base (1.8.0 and 2.0.0) ReadableSpan type.
 *
 * The IReadableSpan interface is used to represent a span that can be read and exported, while the OpenTelemetry
 * specification defines a ReadableSpan as a Span that has been ended and is ready to be exported. By default all
 * spans created by this library implement the IReadableSpan interface which also extends the {@link IOTelSpan} interface.
 *
 * This interface is defined to provide compatibility with exporters defined by the OpenTelemetry Trace SDK.
 * @since 3.4.0
 */
export interface IReadableSpan extends IOTelSpan {

    /**
     * The span's unique identifier.
     */
    readonly name: string;

    /**
     * Identifies the type (or kind) that this span is representing.
     */
    readonly kind: OTelSpanKind;
    readonly spanContext: () => IDistributedTraceContext;
    /** Span ID of the immediate parent, if this span has a parent. */
    readonly parentSpanId?: string;
    /** Trace context of the parent span, absent for a root span. */
    readonly parentSpanContext?: IDistributedTraceContext;
    /** Start timestamp expressed as seconds since the Unix epoch and a nanosecond offset. */
    readonly startTime: IOTelHrTime;
    /** End timestamp as seconds and nanoseconds, available after `end()` is called. */
    readonly endTime: IOTelHrTime;
    /** Outcome recorded for the operation, separate from whether the span has ended. */
    readonly status: IOTelSpanStatus;

    /**
     * Provides a snapshot of the span's attributes at the time this span was ended.
     * @returns A read-only snapshot of the span's attributes
     * @remarks
     * It is recommended that you only access this property sparingly due to the
     * performance cost of taking a snapshot of all attributes.
     */
    readonly attributes: IOTelAttributes;
    // readonly links: IOTelLink[];
    // readonly events: IOTelTimedEvent[];
    /** Elapsed time as seconds and nanoseconds. Returns a zero duration until the span ends. */
    readonly duration: IOTelHrTime;
    /** Whether `end()` has finalized this span and its timing information. */
    readonly ended: boolean;
    // readonly resource: IOTelResource;
    // readonly instrumentationScope: IOTelInstrumentationScope;
    /** Number of attributes the span could not retain, for example because the attribute limit was reached. */
    readonly droppedAttributesCount: number;
    // readonly droppedEventsCount: number;
    // readonly droppedLinksCount: number;
  }
