// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../EnumHelperFuncs";

/**
 * Const enum for attribute change operation types
 */
export const enum eAttributeChangeOp {
    /**
     * Clear operation - clearing all attributes
     */
    Clear = 0,
    
    /**
     * Set operation - setting an attribute value (generic)
     */
    Set = 1,
    
    /**
     * Add operation - adding a new attribute that didn't exist before
     */
    Add = 2,
    
    /**
     * Delete operation - deleting an attribute
     */
    Delete = 3,

    /**
     * Dropped attributes - attributes that were dropped due to size limits
     */
    DroppedAttributes = 4
}

/** Operation codes describing how a span attribute changed. */
export const AttributeChangeOp = createEnumStyle({
    Clear: eAttributeChangeOp.Clear,
    Set: eAttributeChangeOp.Set,
    Add: eAttributeChangeOp.Add,
    Delete: eAttributeChangeOp.Delete
});

/** A numeric code from `eAttributeChangeOp` or its equivalent number supplied by a JavaScript caller. */
export type AttributeChangeOp = number | eAttributeChangeOp;