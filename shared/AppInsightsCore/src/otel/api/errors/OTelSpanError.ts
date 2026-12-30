// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createCustomError } from "@nevware21/ts-utils";
import { STR_EMPTY } from "../../../constants/InternalConstants";
import { OpenTelemetryError, OpenTelemetryErrorConstructor, getOpenTelemetryError } from "./OTelError";

let otelSpanErrorType: OTelSpanErrorConstructor;

/** Failure associated with an operation on a named span. */
export interface OTelSpanError extends OpenTelemetryError {
    /** Name of the span on which the operation failed. */
    readonly spanName: string;
}

interface OTelSpanErrorConstructor extends OpenTelemetryErrorConstructor<OTelSpanError> {
    
    new (message?: string, spanName?: string): OTelSpanError;

    (message?: string, spanName?: string): OTelSpanError;
}

/**
 * Throws an error associated with a specific span operation.
 * @param message - Explanation of the failure.
 * @param spanName - Name of the affected span.
 * @throws An `OTelSpanError` containing the span name.
 */
export function throwOTelSpanError(message: string, spanName: string): never {
    if (!otelSpanErrorType) {
        otelSpanErrorType = createCustomError<OTelSpanErrorConstructor>("OTelSpanError", (self, args) => {
            let len = args.length;

            self.spanName = len > 1 ? args[1] : STR_EMPTY;
        }, getOpenTelemetryError());
    }

    throw new otelSpanErrorType(message, spanName);
}
