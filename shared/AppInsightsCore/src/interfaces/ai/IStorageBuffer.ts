// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IDiagnosticLogger } from "./IDiagnosticLogger";

/**
 * Identifies a simple interface to allow you to override the storage mechanism used
 * to track unsent and unacknowledged events. When provided it must provide both
 * the get and set item functions.
 * @since 2.8.12
 */
export interface IStorageBuffer {
    /**
     * Retrieves the stored value for a given key
     * @param logger - Receives storage diagnostics.
     * @param name - Storage key to retrieve.
     */
    getItem(logger: IDiagnosticLogger, name: string): string;

    /**
     * Sets the stored value for a given key
     * @param logger - Receives storage diagnostics.
     * @param name - Storage key to write.
     * @param data - Serialized data to store.
     */
    setItem(logger: IDiagnosticLogger, name: string, data: string): boolean;
}