// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { eOTelSpanStatusCode } from "../../../enums/otel/OTelSpanStatus";

/** Outcome of a span operation, including its status code and optional explanatory message. */
export interface IOTelSpanStatus {
    /**
     * The status code of this message.
     */
    code: eOTelSpanStatusCode;

    /**
     * A developer-facing error message.
     */
    message?: string;
}
