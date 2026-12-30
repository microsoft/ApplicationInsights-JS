// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPartC } from "./IPartC";

/**
 * DependencyTelemetry telemetry interface
 */

export interface IDependencyTelemetry extends IPartC {
    /** Identifier of this dependency call, used to correlate it with downstream telemetry. */
    id: string;
    /** Low-cardinality operation name, such as `GET /products`. */
    name?: string;
    /** Elapsed time for the dependency call in milliseconds. */
    duration?: number;
    /** Whether the dependency operation completed successfully. */
    success?: boolean;
    /** Time at which the dependency call began, not when its response arrived. */
    startTime?: Date;
    /** Numeric result reported by the dependency, such as the HTTP status code. */
    responseCode: number;
    /** Correlation information returned by the remote service, such as its application ID. */
    correlationContext?: string;
    /** Dependency technology or protocol, such as `HTTP` or `SQL`. */
    type?: string;
    /** Command or request details, such as the dependency URL. Omit sensitive query parameters. */
    data?: string;
    /** Remote component contacted by the call, such as a service host name. */
    target?: string;
    /** Instrumentation key override for this item. Omit it to use the SDK's configured destination. */
    iKey?: string;
}
