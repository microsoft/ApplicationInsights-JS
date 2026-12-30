// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/**
 * Optional script and application log details to include with exception telemetry.
 * @example
 * ```ts
 * import { ApplicationInsights } from "@microsoft/applicationinsights-web";
 *
 * const sdk = new ApplicationInsights({
 *     config: {
 *         connectionString: "YOUR_CONNECTION_STRING",
 *         expCfg: { inclScripts: false, maxLogs: 5, expLog: () => ({ logs: ["Catalog opened"] }) }
 *     }
 * });
 * sdk.loadAppInsights();
 * sdk.trackException({ exception: new Error("Catalog unavailable") });
 * ```
 */
export interface IExceptionConfig{
    /**
     * Include script URLs and loading attributes from the document. This increases the exception payload size.
     * @defaultValue false
     */
    inclScripts?: boolean;

    /**
     * Callback function for collecting logs to be included in telemetry data.
     *
     * The length of logs to generate is controlled by the `maxLogs` parameter.
     *
     * This callback is called before telemetry data is sent, allowing for dynamic customization of the logs.
     *
     * @returns An object with the following property:
     * - logs: An array of strings, where each string represents a log entry to be included in the telemetry.
     *
     * @property maxLogs - Specifies the maximum number of logs that can be generated. If not explicitly set, it defaults to 50.
     */
    expLog?: () => { logs: string[] },

    /**
     * The maximum number of logs to include in the telemetry data.
     * If not explicitly set, it defaults to 50.
     * This is used in conjunction with the `expLog` callback.
     */
    maxLogs?: number
}
