// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.
"use strict";

import { IConfig, IConfiguration } from "@microsoft/applicationinsights-core-js";

/** Bootstrap state shared by the SDK loader and the full browser SDK. */
export interface Snippet {
    /** SDK settings, including the connection string used when the loader initializes the SDK. */
    config: IConfiguration & IConfig;
    /** Calls made before the SDK loaded, replayed in order during initialization. */
    queue?: Array<() => void>;
    /** Loader version string reported with SDK diagnostics. */
    sv?: string;
    /** Numeric loader API version used to select compatible initialization behavior. */
    version?: number;
}
