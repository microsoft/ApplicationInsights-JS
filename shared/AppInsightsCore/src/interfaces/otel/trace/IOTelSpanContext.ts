// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IDistributedTraceInit } from "../../ai/IDistributedTraceContext";

/**
 * Trace and span identifiers, flags and trace state propagated across service boundaries for an {@link IOTelSpan}.
 */
export interface IOTelSpanContext extends IDistributedTraceInit {

    /**
     * Trace flags to propagate.
     *
     * It is represented as 1 byte (bitmap). Bit to represent whether trace is
     * sampled or not. When set, the least significant bit documents that the
     * caller may have recorded trace data. A caller who does not record trace
     * data out-of-band leaves this flag unset.
     *
     * see {@link eW3CTraceFlags} for valid flag values.
     */
    traceFlags: number;
}
