// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

// ###################################################################################################################################################
// Note: DON'T Export these const from the package as we are still targeting IE/ES5 this will export a mutable variables that someone could change ###
// ###################################################################################################################################################

export const UNDEFINED_VALUE: any = undefined;
export const STR_EMPTY = "";
export const STR_CHANNELS = "channels";
export const STR_CORE = "core";
export const STR_CREATE_PERF_MGR = "createPerfMgr";
export const STR_DISABLED = "disabled";
export const STR_EXTENSION_CONFIG = "extensionConfig";
export const STR_EXTENSIONS = "extensions";
export const STR_PROCESS_TELEMETRY = "processTelemetry";
export const STR_PRIORITY = "priority";

export const STR_EVENTS_SENT = "eventsSent";
export const STR_EVENTS_DISCARDED = "eventsDiscarded";
export const STR_EVENTS_SEND_REQUEST = "eventsSendRequest";
export const STR_EVENTS_RETRY = "eventsRetry";
export const STR_PERF_EVENT = "perfEvent";
export const STR_OFFLINE_STORE = "offlineEventsStored";
export const STR_OFFLINE_SENT = "offlineBatchSent";
export const STR_OFFLINE_DROP = "offlineBatchDrop";

export const STR_GET_PERF_MGR = "getPerfMgr";
export const STR_DOMAIN = "domain";
export const STR_PATH = "path";

export const STR_NOT_DYNAMIC_ERROR = "Not dynamic - ";

export const STR_REDACTED = "REDACTED";
export const DEFAULT_SENSITIVE_PARAMS = ["sig", "Signature", "AWSAccessKeyId", "X-Goog-Signature", "X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token"];

export const STR_DEFAULT_ENDPOINT_URL = "https://browser.events.data.microsoft.com/OneCollector/1.0/";
export const STR_VERSION = "version";
export const STR_NOT_SPECIFIED = "not_specified";