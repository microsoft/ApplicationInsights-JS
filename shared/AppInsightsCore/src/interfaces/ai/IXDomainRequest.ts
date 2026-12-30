// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Ingestion response describing how many items were accepted and which items failed. */
export interface IBackendResponse {
    /**
     * Number of items received by the backend
     */
    readonly itemsReceived: number;

    /**
     * Number of items succesfuly accepted by the backend
     */
    readonly itemsAccepted: number;

    /**
     * List of errors for items which were not accepted
     */
    readonly errors: IResponseError[];

    /**
     * App id returned by the backend - not necessary returned, but we don't need it with each response.
     */
    readonly appId?: string;
}

/** Legacy Internet Explorer transport for cross-domain requests when XMLHttpRequest lacks CORS support. */
export interface IXDomainRequest extends XMLHttpRequestEventTarget {
    /** Response body exposed by the transport as text. */
    readonly responseText: string;
    /**
     * Sends the request prepared by `open`.
     * @param payload - Serialized request body.
     */
    send(payload: string): void;
    /**
     * Prepares a cross-domain request without sending it.
     * @param method - HTTP request method.
     * @param url - Absolute destination URL.
     */
    open(method: string, url: string): void;
    /** Time in milliseconds before the request times out. */
    timeout: number;
    /** Media type of the response returned by the server. */
    contentType: string;
    /**
     * Registers a callback for the selected request event.
     * @param type - Request event to observe.
     * @param listener - Callback invoked with the corresponding browser event.
     * @param useCapture - Whether the listener participates in the capture phase.
     */
    addEventListener(type: "error", listener: (ev: ErrorEvent) => any, useCapture?: boolean): void;
    /**
     * Registers a callback for the selected request event.
     * @param type - Request event to observe.
     * @param listener - Callback invoked with the corresponding browser event.
     * @param useCapture - Whether the listener participates in the capture phase.
     */
    addEventListener(type: "load" | "timeout", listener: (ev: Event) => any, useCapture?: boolean): void;
    /**
     * Registers a callback for the selected request event.
     * @param type - Request event to observe.
     * @param listener - Callback invoked with the corresponding browser event.
     * @param useCapture - Whether the listener participates in the capture phase.
     */
    addEventListener(type: "progress", listener: (ev: ProgressEvent) => any, useCapture?: boolean): void;
}


export interface IResponseError {
    readonly index: number;
    readonly statusCode: number;
    readonly message: string;
}

