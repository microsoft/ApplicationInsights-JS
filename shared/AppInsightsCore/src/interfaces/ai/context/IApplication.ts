// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Version and build information for the application emitting telemetry. */
export interface IApplication {
    /**
     * The application version.
     */
    ver: string;

    /**
     * The application build version.
     */
    build: string;
}