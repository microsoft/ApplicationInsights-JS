// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { TelemetryUnloadReason } from "../../enums/ai/TelemetryUnloadReason";

/** State passed between plugins during SDK or component teardown. */
export interface ITelemetryUnloadState {
    /** Reason the core initiated teardown, such as SDK shutdown or plugin removal. */
    reason: TelemetryUnloadReason;
    /** Whether plugins may perform asynchronous teardown for this operation. */
    isAsync: boolean;
    /** Whether the channel flush completed before teardown continued. */
    flushComplete?: boolean;
}