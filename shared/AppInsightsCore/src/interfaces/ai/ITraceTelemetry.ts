// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPartC } from "./IPartC";
import { SeverityLevel } from "./contracts/SeverityLevel";

/** Diagnostic message and severity submitted through `trackTrace`. */
export interface ITraceTelemetry extends IPartC {
    /** Text of the diagnostic entry. Keep variable dimensions in the item's properties. */
    message: string;

    /** Severity used to filter diagnostic messages in Application Insights. */
    severityLevel?: SeverityLevel;

    /** Instrumentation key override for this item. Omit it to use the SDK's configured destination. */
    iKey?: string;
}
