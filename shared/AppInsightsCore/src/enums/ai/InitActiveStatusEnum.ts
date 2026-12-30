// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../EnumHelperFuncs";

/** Core initialization state, including pending destination settings and active or inactive delivery. */
export const enum eActiveStatus {
   
    // None
    NONE = 0,
    /**
     * inactive status means there might be rejected ikey/endpoint promises or ikey/endpoint resolved is not valid
     */
    INACTIVE = 1,

    /**
     * active mean ikey/endpoint promises is resolved and initializing with ikey/endpoint is successful
     */
    ACTIVE = 2,

    /**
     * Waiting for promises to be resolved
     * NOTE: if status is set to be pending, incoming changes will be dropped until pending status is removed
     */
     PENDING = 3,
}

/** Core initialization state, including pending destination settings and active or inactive delivery. */
export const ActiveStatus = (/* @__PURE__ */ createEnumStyle<typeof eActiveStatus>({
    NONE: eActiveStatus.NONE,
    PENDING: eActiveStatus.PENDING,
    INACTIVE: eActiveStatus.INACTIVE,
    ACTIVE: eActiveStatus.ACTIVE
}));
/** A numeric code from `eActiveStatus` or its equivalent number supplied by a JavaScript caller. */
export type ActiveStatus = number | eActiveStatus;