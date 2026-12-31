// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../EnumHelperFuncs";

/**
 * Controls how the user can configure which parts of the URL should be redacted. Example, certain query parameters, username and password, etc.
*/

export const enum eUrlRedactionOptions {
    /**
     * The default value, will redact the username and password as well as the default set of query parameters
     */
    true = 1,

    /**
     * Does not redact username and password or any query parameters, the URL will be left as is. Note: this is not recommended as it may lead
     * to sensitive data being sent in clear text.
     */
    false = 2,

    /**
     * This will append any additional queryParams that the user has provided through redactQueryParams config to the default set i.e to
     * @defaultValue ["sig", "Signature", "AWSAccessKeyId", "X-Goog-Signature", "X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token"].
     */
    appendToDefault = 3,

    /**
     * This will replace the default set of query parameters to redact with the query parameters defined in redactQueryParams config, if provided by the user.
     */
    replaceDefault = 4,

    /**
     * This will redact username and password in the URL but will not redact any query parameters, even those in the default set.
     */
    usernamePasswordOnly = 5,

    /**
     * This will only redact the query parameter in the default set of query parameters to redact. It will not redact username and password.
     */
    queryParamsOnly = 6,

}

/** Modes for removing credentials and sensitive query values from URLs in telemetry. */
export const UrlRedactionOptions = (/* @__PURE__ */ createEnumStyle<typeof eUrlRedactionOptions>({
    /**
     * The default value, will redact the username and password as well as the default set of query parameters
     */
    true: eUrlRedactionOptions.true,

    /**
     * Does not redact username and password or any query parameters, the URL will be left as is. Note: this is not recommended as it may lead
     * to sensitive data being sent in clear text.
     */
    false: eUrlRedactionOptions.false,

    /**
     * This will append any additional queryParams that the user has provided through redactQueryParams config to the default set i.e to
     * @defaultValue ["sig", "Signature", "AWSAccessKeyId", "X-Goog-Signature", "X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token"].
     */
    appendToDefault: eUrlRedactionOptions.appendToDefault,

    /**
     * This will replace the default set of query parameters to redact with the query parameters defined in redactQueryParams config, if provided by the user.
     */
    replaceDefault: eUrlRedactionOptions.replaceDefault,

    /**
     * This will redact username and password in the URL but will not redact any query parameters, even those in the default set.
     */
    usernamePasswordOnly: eUrlRedactionOptions.usernamePasswordOnly,

    /**
     * This will only redact the query parameter in the default set of query parameters to redact. It will not redact username and password.
     */
    queryParamsOnly: eUrlRedactionOptions.queryParamsOnly

}));

/** A boolean redaction switch or a specific `eUrlRedactionOptions` mode. */
export type UrlRedactionOptions = boolean | eUrlRedactionOptions;