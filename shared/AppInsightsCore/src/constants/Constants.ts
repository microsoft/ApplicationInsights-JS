// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/**
 * This is an internal property used to cause internal (reporting) requests to be ignored from reporting
 * additional telemetry, to handle polyfil implementations ALL urls used with a disabled request will
 * also be ignored for future requests even when this property is not provided.
 * Tagging as Ignore as this is an internal value and is not expected to be used outside of the SDK
 * @ignore
 */
export const DisabledPropertyName: string = "Microsoft_ApplicationInsights_BypassAjaxInstrumentation";

/** Priority boundary the core uses to separate processing plugins from transmission channels. */
export const ChannelControllerPriority = 500;

/** Property key for the sampling percentage associated with a telemetry item. */
export const SampleRate = "sampleRate";
/** Property key used to identify legacy telemetry processing callbacks. */
export const ProcessLegacy = "ProcessLegacy";
/** Property key used to store the HTTP method on dependency telemetry. */
export const HttpMethod = "http.method";
/** Default Application Insights ingestion origin when a connection string does not specify another endpoint. */
export const DEFAULT_BREEZE_ENDPOINT = "https://dc.services.visualstudio.com";
/** Tracking path appended to the Application Insights ingestion origin. */
export const DEFAULT_BREEZE_PATH = "/v2/track";
/** Fallback text used when a required telemetry field has no usable value. */
export const strNotSpecified = "not_specified";
export const strIkey = "iKey";
