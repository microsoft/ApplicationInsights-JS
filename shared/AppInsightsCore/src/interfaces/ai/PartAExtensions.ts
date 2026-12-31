// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ContextTagKeys } from "./contracts/ContextTagKeys";

/** Wire-format keys for the context sections of a telemetry item's `ext` object. */
export const Extensions = {
    UserExt: "user",
    DeviceExt: "device",
    TraceExt: "trace",
    WebExt: "web",
    AppExt: "app",
    OSExt: "os",
    SessionExt: "ses",
    SDKExt: "sdk"
};

/** Shared lookup of wire-format keys for application, operation, session and other context tags. */
export let CtxTagKeys = (/* #__PURE__ */ new ContextTagKeys());