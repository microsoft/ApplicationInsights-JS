// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { CustomErrorConstructor, createCustomError } from "@nevware21/ts-utils";

let otelErrorType: OpenTelemetryErrorConstructor;

/** Base SDK error for failures reported by the OpenTelemetry-compatible APIs. */
export interface OpenTelemetryError extends Error {

}

/** Callable or constructible factory for SDK OpenTelemetry errors. */
export interface OpenTelemetryErrorConstructor<T extends Error = OpenTelemetryError> extends CustomErrorConstructor<T> {
    
    /**
     * Constructs an error of the configured OpenTelemetry error type.
     * @param message - Description of the failure.
     */
    new (message?: string): T;

    /**
     * Creates an error without requiring the `new` operator.
     * @param message - Description of the failure.
     * @returns An instance of the configured error type.
     */
    (message?: string): T;
}


/** Returns the lazily created base error constructor shared by OpenTelemetry error types. */
/*#__NO_SIDE_EFFECTS__*/
export function getOpenTelemetryError(): OpenTelemetryErrorConstructor {
    if (!otelErrorType) {
        otelErrorType = createCustomError<OpenTelemetryErrorConstructor>("OpenTelemetryError", function (self, args) {
        });
    }

    return otelErrorType;
}

/**
 * Throws the SDK's base OpenTelemetry error.
 * @param message - Explanation of the operation failure.
 * @throws An `OpenTelemetryError` containing the supplied message.
 */
export function throwOTelError(message: string): never {
    throw new (getOpenTelemetryError())(message);
}