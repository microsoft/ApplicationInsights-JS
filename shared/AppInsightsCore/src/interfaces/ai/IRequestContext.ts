// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Request and response details available when adding custom context to dependency telemetry. */
export interface IRequestContext {
    /** HTTP status reported for the request. */
    status?: number;
    /** XMLHttpRequest instance for an XHR dependency, absent for fetch. */
    xhr?: XMLHttpRequest;
    /** Fetch request associated with the dependency, when available. */
    request?: Request; // fetch request
    /** Fetch response or response text available to the context callback. */
    response?: Response | string; // fetch response
}