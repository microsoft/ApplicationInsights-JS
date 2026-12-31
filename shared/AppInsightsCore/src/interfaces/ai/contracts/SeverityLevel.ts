// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../../../enums/EnumHelperFuncs";

/**
 * Defines the level of severity for the event.
 */
export const enum eSeverityLevel {
    Verbose = 0,
    Information = 1,
    Warning = 2,
    Error = 3,
    Critical = 4,
}

/** Severity levels for application traces and exceptions, distinct from SDK diagnostic logging levels. */
export const SeverityLevel = (/* @__PURE__ */ createEnumStyle<typeof eSeverityLevel>({
    Verbose: eSeverityLevel.Verbose,
    Information: eSeverityLevel.Information,
    Warning: eSeverityLevel.Warning,
    Error: eSeverityLevel.Error,
    Critical: eSeverityLevel.Critical
}));

/** A numeric code from `eSeverityLevel` or its equivalent number supplied by a JavaScript caller. */
export type SeverityLevel = number | eSeverityLevel;