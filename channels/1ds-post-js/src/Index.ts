/*
* @name Index.ts
* @author Abhilash Panwar (abpanwar)
* @copyright Microsoft 2018
* File to export public classes.
*/

/**
 * Send 1DS events to OneCollector through the {@link PostChannel} transmission queues.
 * Configure batching and transport options with {@link IChannelConfiguration}.
 *
 * @packageDocumentation
 */

import { IPayloadData, IXHROverride, OnCompleteCallback, SendPOSTFunction } from "@microsoft/applicationinsights-core-js";
import {
    BE_PROFILE, IChannelConfiguration, IPostChannel, IRequestSizeLimit, NRT_PROFILE, PayloadListenerFunction, PayloadPreprocessorFunction,
    RT_PROFILE
} from "./DataModels";
import { PostChannel } from "./PostChannel";

export {
    PostChannel, IChannelConfiguration, IRequestSizeLimit,
    BE_PROFILE, NRT_PROFILE, RT_PROFILE, IXHROverride, IPostChannel,
    SendPOSTFunction, IPayloadData, PayloadPreprocessorFunction, PayloadListenerFunction, OnCompleteCallback
};
