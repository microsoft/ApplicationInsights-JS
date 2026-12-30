// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../EnumHelperFuncs";

/**
 * The defined set of Span Kinds as defined by the OpenTelemetry.
 */
export const enum eOTelSpanKind {
    /** Default value. Indicates that the span is used internally. */
    INTERNAL = 0,
  
    /**
     * Indicates that the span covers server-side handling of an RPC or other
     * remote request.
     */
    SERVER = 1,
  
    /**
     * Indicates that the span covers the client-side wrapper around an RPC or
     * other remote request.
     */
    CLIENT = 2,
  
    /**
     * Indicates that the span describes producer sending a message to a
     * broker. Unlike client and server, there is no direct critical path latency
     * relationship between producer and consumer spans.
     */
    PRODUCER = 3,
  
    /**
     * Indicates that the span describes consumer receiving a message from a
     * broker. Unlike client and server, there is no direct critical path latency
     * relationship between producer and consumer spans.
     */
    CONSUMER = 4,
}

/** Span roles that distinguish local operations from client, server and messaging work. */
export const OTelSpanKind = (/* @__PURE__ */createEnumStyle<typeof eOTelSpanKind>({
    INTERNAL: eOTelSpanKind.INTERNAL,
    SERVER: eOTelSpanKind.SERVER,
    CLIENT: eOTelSpanKind.CLIENT,
    PRODUCER: eOTelSpanKind.PRODUCER,
    CONSUMER: eOTelSpanKind.CONSUMER
}));
  
/** A numeric code from `eOTelSpanKind` or its equivalent number supplied by a JavaScript caller. */
export type OTelSpanKind = number | eOTelSpanKind;
