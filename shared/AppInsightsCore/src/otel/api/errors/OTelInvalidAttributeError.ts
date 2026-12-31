// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createCustomError } from "@nevware21/ts-utils";
import { STR_EMPTY } from "../../../constants/InternalConstants";
import { OpenTelemetryError, OpenTelemetryErrorConstructor, getOpenTelemetryError } from "./OTelError";

let otelInvalidAttributeErrorType: OTelInvalidAttributeErrorConstructor;

/** Validation error that identifies the rejected span attribute and its value. */
export interface OTelInvalidAttributeError extends OpenTelemetryError {
    /** Name of the attribute that failed validation. */
    readonly attribName: string;

    /** Original value rejected by the attribute validator. */
    readonly value: any;
}

interface OTelInvalidAttributeErrorConstructor extends OpenTelemetryErrorConstructor<OTelInvalidAttributeError> {
    
    new (message?: string, attribName?: string, value?: any): OTelInvalidAttributeError;

    (message?: string, attribName?: string, value?: any): OTelInvalidAttributeError;
}

/**
 * Reports an invalid span attribute by throwing an error with the rejected input.
 * @param message - Explanation of the validation failure.
 * @param attribName - Rejected attribute key.
 * @param value - Rejected attribute value.
 * @throws An `OTelInvalidAttributeError` containing the key and value.
 */
export function throwOTelInvalidAttributeError(message: string, attribName: string, value: any): void {
    if (!otelInvalidAttributeErrorType) {
        otelInvalidAttributeErrorType = createCustomError<OTelInvalidAttributeErrorConstructor>("OTelInvalidAttributeError", function (self, args) {
            let len = args.length;

            self.attribName = len > 1 ? args[1] : STR_EMPTY;
            self.value = len > 2 ? args[2] : STR_EMPTY;
        }, getOpenTelemetryError());
    }

    throw new otelInvalidAttributeErrorType(message, attribName, value);
}
