// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPartC } from "./IPartC";
import { SeverityLevel } from "./contracts/SeverityLevel";

/** Error and optional severity reported by `trackException`. */
export interface IExceptionTelemetry extends IPartC {
    /**
     * Unique guid identifying this error
     */
    id?: string;

    /**
     * Legacy error object supplied by callers of `trackException`.
     * @deprecated Use `exception` instead.
     */
    error?: Error;

    /** Caught error or browser error details to report. Prefer this field over the legacy `error` property. */
    exception?: Error | IAutoExceptionTelemetry;

    /** Severity used to filter and group exceptions in Application Insights. */
    severityLevel?: SeverityLevel | number;
}

/** Browser error information collected by the global `window.onerror` handler. */
export interface IAutoExceptionTelemetry {
    /** Error message supplied to the browser error handler. */
    message: string;

    /** URL of the script in which the failure occurred. */
    url: string;

    /** Source line where the browser reported the error. */
    lineNumber: number;

    /** Column in the source line where the error occurred. */
    columnNumber: number;

    /** Original error value supplied by the browser, when available. */
    error: any;
    
    /** Browser event or event text associated with the failure. */
    evt?: Event|string;

    /** Original stack text and the lines extracted from it. */
    stackDetails?: IStackDetails;

    /** Error type inferred from the captured exception. */
    typeName?: string;

    /** Description of the handler or source that captured the error. */
    errorSrc?: string;
}

/** Serializable exception payload, including related exceptions and grouping information. */
export interface IExceptionInternal extends IPartC {
    /** Exception payload schema version, independent of the SDK version. */
    ver: string;
    /** Identifier associated with this exception occurrence. */
    id: string;
    /** Exception records and stack frames for the failure and its nested causes. */
    exceptions: IExceptionDetailsInternal[];
    /** Severity assigned to the exception in the serialized payload. */
    severityLevel?: SeverityLevel | number;
    /** Grouping key used to associate occurrences of the same underlying problem. */
    problemGroup: string;
    /** Whether the application explicitly reported this exception rather than automatic instrumentation. */
    isManual: boolean;
}

export interface IExceptionDetailsInternal {
    id: number;
    outerId: number;
    typeName: string;
    message: string;
    hasFullStack: boolean;
    stack: string;
    parsedStack: IExceptionStackFrameInternal[];
}

export interface IExceptionStackFrameInternal {
    level: number;
    method: string;
    assembly: string;
    fileName: string;
    line: number;
    pos?: number;
}

export interface IStackDetails {
    src: string,
    obj: string[],
}
