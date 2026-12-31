// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.
import { AnalyticsPlugin } from "@microsoft/applicationinsights-analytics-js";
import { Sender } from "@microsoft/applicationinsights-channel-js";
import {
    IAppInsights, IConfiguration, ILoadedPlugin, IOTelApi, IPlugin, IPropertiesPlugin, IRequestHeaders, ITelemetryPlugin,
    ITelemetryUnloadState, ITraceApi, ITraceHost, UnloadHandler
} from "@microsoft/applicationinsights-core-js";
import { IDependenciesPlugin } from "@microsoft/applicationinsights-dependencies-js";
import { IPromise } from "@nevware21/ts-async";

export { IRequestHeaders };

/** Browser SDK instance returned by {@link ApplicationInsights.loadAppInsights}, including its analytics and dependency APIs. */
export interface IApplicationInsights<CfgType extends IConfiguration = IConfiguration> extends IAppInsights, IDependenciesPlugin, IPropertiesPlugin, ITraceHost<CfgType> {
    /** Analytics plugin that handles page views, events, metrics, traces and exceptions for this instance. */
    appInsights: AnalyticsPlugin;

    /**
     * The OpenTelemetry API instance associated with this instance
     * Unlike OpenTelemetry, this API does not return a No-Op implementation and returns null if the SDK has been torn
     * down or not yet initialized.
     */
    readonly otelApi: IOTelApi | null;

    /**
     * OpenTelemetry trace API for creating spans.
     * Unlike OpenTelemetry, this API does not return a No-Op implementation and returns null if the SDK has been torn
     * down or not yet initialized.
     */
    readonly trace: ITraceApi | null;

    /**
     * Requests an immediate flush of buffered telemetry without unloading the SDK.
     * @param async - Allow asynchronous delivery. Defaults to `true`.
     * @param callBack - Called when all channels report completion. This is not a delivery receipt.
     * @returns A promise when flushing asynchronously without a callback, otherwise nothing.
     */
    flush: (async?: boolean, callBack?: () => void) => void | IPromise<void>;

    /**
     * Requests a best-effort flush from each channel before the page exits. Delivery is not guaranteed.
     * @param async - Allow asynchronous sending for channels without a dedicated unload method. Defaults to `true`.
     */
    onunloadFlush: (async?: boolean) => void;
    /** Returns the built-in sender used to buffer and transmit Application Insights telemetry. */
    getSender: () => Sender;
    /**
     * Associates subsequent telemetry with a signed-in user. Clear the context on sign-out.
     * @param authenticatedUserId - Opaque user identifier. Do not use a name or email address.
     * @param accountId - Optional account identifier shared by users of the same account.
     * @param storeInCookie - Persist the identifiers across page loads. Defaults to `false`.
     */
    setAuthenticatedUserContext(authenticatedUserId: string, accountId?: string, storeInCookie?: boolean): void;
    /** Removes the authenticated user and account identifiers and clears their cookie without changing the anonymous user ID. */
    clearAuthenticatedUserContext(): void;

    /**
     * Unload and Tear down the SDK and any initialized plugins, after calling this the SDK will be considered
     * to be un-initialized and non-operational, re-initializing the SDK should only be attempted if the previous
     * unload call return `true` stating that all plugins reported that they also unloaded, the recommended
     * approach is to create a new instance and initialize that instance.
     * This is due to possible unexpected side effects caused by plugins not supporting unload / teardown, unable
     * to successfully remove any global references or they may just be completing the unload process asynchronously.
     * If you pass isAsync as `true` (also the default) and DO NOT pass a callback function then an [IPromise](https://nevware21.github.io/ts-async/typedoc/interfaces/IPromise.html)
     * will be returned which will resolve once the unload is complete. The actual implementation of the `IPromise`
     * will be a native Promise (if supported) or the default as supplied by [ts-async library](https://github.com/nevware21/ts-async)
     * @param isAsync - Can the unload be performed asynchronously (default)
     * @param unloadComplete - An optional callback that will be called once the unload has completed
     * @param cbTimeout - An optional timeout to wait for any flush operations to complete before proceeding with the
     * unload. Defaults to 5 seconds.
     * @returns Nothing or if occurring asynchronously a [IPromise](https://nevware21.github.io/ts-async/typedoc/interfaces/IPromise.html)
     * which will be resolved once the unload is complete, the [IPromise](https://nevware21.github.io/ts-async/typedoc/interfaces/IPromise.html)
     * will only be returned when no callback is provided and isAsync is true
     */
    unload(isAsync?: boolean, unloadComplete?: (unloadState: ITelemetryUnloadState) => void, cbTimeout?: number): void | IPromise<ITelemetryUnloadState>;

    /**
     * Find and return the (first) plugin with the specified identifier if present
     * @param pluginIdentifier - The identifier of the plugin to find
     */
    getPlugin<T extends IPlugin = IPlugin>(pluginIdentifier: string): ILoadedPlugin<T>;
  
    /**
     * Add a new plugin to the installation
     * @param plugin - The new plugin to add
     * @param replaceExisting - should any existing plugin be replaced
     * @param doAsync - Should the add be performed asynchronously
     * @param addCb - Called with the installation result when the operation finishes.
     */
    addPlugin<T extends IPlugin = ITelemetryPlugin>(plugin: T, replaceExisting: boolean, doAsync: boolean, addCb?: (added?: boolean) => void): void;
  
    /**
     * Update the configuration used and broadcast the changes to all loaded plugins, this does NOT support updating, adding or removing
     * any the plugins. It will notify (if supported) that the configuration has changed but it will not remove or add any new plugins
     * @param newConfig - Settings to apply to this instance.
     * @param mergeExisting - Should the new configuration merge with the existing or just replace it. Default is to merge.
     * @since 3.0.0
     */
    updateCfg<T extends IConfiguration = IConfiguration>(newConfig: T, mergeExisting?: boolean): void;
  
    /**
     * Returns the unique event namespace that should be used when registering events
     */
    evtNamespace(): string;
  
    /**
     * Add a handler that will be called when the SDK is being unloaded
     * @param handler - the handler
     */
    addUnloadCb(handler: UnloadHandler): void;
}
