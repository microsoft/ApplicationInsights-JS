// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPromise } from "@nevware21/ts-async";
import { SendRequestReason } from "../../enums/ai/SendRequestReason";

/** IPayloadData describes interface of payload sent via POST channel */
export interface IPayloadData {
    /** Destination URL to which the transport should POST this payload. */
    urlString: string;
    /** Serialized POST body, as text or binary bytes for the selected transport. */
    data: Uint8Array | string;
    /** HTTP request headers indexed by header name. */
    headers?: { [name: string]: string };
    /** Request timeout in milliseconds for transports that support it. */
    timeout?: number;
    /** Prevents the sender from using synchronous XMLHttpRequest for this payload. */
    disableXhrSync?: boolean;
    /** Prevents the fetch transport from using `keepalive` for this payload. */
    disableFetchKeepAlive?: boolean;
    /** Reason the channel initiated this transmission, such as a manual flush. */
    sendReason?: SendRequestReason;
}

/**
* SendPOSTFunction type defines how an HTTP POST request is sent to an ingestion server
* @param payload - The payload object that should be sent, contains the url, bytes/string and headers for the request
* @param oncomplete - The function to call once the request has completed whether a success, failure or timeout
* @param sync - A boolean flag indicating whether the request should be sent as a synchronous request.
*/
export type SendPOSTFunction = (payload: IPayloadData, oncomplete: OnCompleteCallback, sync?: boolean) => void | IPromise<boolean>;

/**
 * Reports the POST status, response headers and any response text or associated payload to the channel.
 * @param status - HTTP status or transport failure code.
 * @param headers - Response headers by name.
 * @param response - Response body when available.
 * @param payload - Original payload associated with this completion.
 */
export type OnCompleteCallback = (status: number, headers: { [headerName: string]: string; }, response?: string, payload?: IPayloadData) => void;

/**
* The IXHROverride interface overrides the way HTTP requests are sent.
*/
export interface IXHROverride {
   /** Sends a serialized payload and invokes the completion callback on success, failure or timeout. */
   sendPOST: SendPOSTFunction;
}
