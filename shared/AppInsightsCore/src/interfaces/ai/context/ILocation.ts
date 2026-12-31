// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Client location context used to populate location tags when available. */
export interface ILocation {
    /**
     * Client IP address for reverse lookup
     */
    ip: string;
}