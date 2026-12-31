// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Exception identified by a numeric or string error code, even when no message is available. */
export interface IOTelExceptionWithCode {
    /** Application or platform error code associated with the failure. */
    code: string | number;
    /** Exception type, such as `TypeError`. */
    name?: string;
    /** Human-readable explanation of the failure. */
    message?: string;
    /** Stack trace text captured when the exception occurred. */
    stack?: string;
}

/** Exception with a required message and optional type, code and stack trace. */
export interface IOTelExceptionWithMessage {
    /** Application or platform error code associated with the failure. */
    code?: string | number;
    /** Human-readable explanation of the failure. */
    message: string;
    /** Exception type, such as `TypeError`. */
    name?: string;
    /** Stack trace text captured when the exception occurred. */
    stack?: string;
}

/** Exception identified by its type name, even when no message is available. */
export interface IOTelExceptionWithName {
    /** Application or platform error code associated with the failure. */
    code?: string | number;
    /** Human-readable explanation of the failure. */
    message?: string;
    /** Exception type, such as `TypeError`. */
    name: string;
    /** Stack trace text captured when the exception occurred. */
    stack?: string;
}
  
/**
 * Defines Exception.
 *
 * string or an object with one of (message or name or code) and optional stack
 *
 * @since 3.4.0
 */
export type OTelException =
    | IOTelExceptionWithCode
    | IOTelExceptionWithMessage
    | IOTelExceptionWithName
    | string;
  