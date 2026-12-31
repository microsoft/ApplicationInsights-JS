// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IPromise } from "@nevware21/ts-async";
import { ICachedValue, ITimerHandler } from "@nevware21/ts-utils";
import { UnloadHandler } from "../../core/UnloadHandlerContainer";
import { eActiveStatus } from "../../enums/ai/InitActiveStatusEnum";
import { SendRequestReason } from "../../enums/ai/SendRequestReason";
import { WatcherFunction } from "../config/IDynamicWatcher";
import { IChannelControls } from "./IChannelControls";
import { IConfiguration } from "./IConfiguration";
import { ICookieMgr } from "./ICookieMgr";
import { IDiagnosticLogger } from "./IDiagnosticLogger";
import { IInternalSdkStats, IInternalSdkStatsState } from "./IInternalSdkStats";
import { INotificationListener } from "./INotificationListener";
import { INotificationManager } from "./INotificationManager";
import { IPerfManagerProvider } from "./IPerfManager";
import { IProcessTelemetryContext } from "./IProcessTelemetryContext";
import { IStatsMgr } from "./IStatsMgr";
import { ITelemetryInitializerHandler, TelemetryInitializerFunction } from "./ITelemetryInitializers";
import { ITelemetryItem } from "./ITelemetryItem";
import { IPlugin, ITelemetryPlugin } from "./ITelemetryPlugin";
import { ITelemetryUnloadState } from "./ITelemetryUnloadState";
import { ITraceHost, ITraceProvider } from "./ITraceProvider";
import { ILegacyUnloadHook, IUnloadHook } from "./IUnloadHook";

/** Handle for inspecting, enabling or removing a plugin found by the core. */
export interface ILoadedPlugin<T extends IPlugin> {
    /** Registered plugin instance controlled by this handle. */
    plugin: T;

    /**
     * Identifies whether the plugin is enabled and can process events. This is slightly different from isInitialized as the plugin may be initialized but disabled
     * via the setEnabled() or it may be a shared plugin which has had it's teardown function called from another instance..
     * @returns boolean = true if the plugin is in a state where it is operational.
     */
    isEnabled: () => boolean;

    /**
     * You can optionally enable / disable a plugin from processing events.
     * Setting enabled to true will not necessarily cause the `isEnabled()` to also return true
     * as the plugin must also have been successfully initialized and not had it's `teardown` method called
     * (unless it's also been re-initialized)
     * @param isEnabled - Whether this plugin should participate in processing.
     */
    setEnabled: (isEnabled: boolean) => void;

    /**
     * Removes the plugin from the pipeline and runs its teardown logic.
     * @param isAsync - Whether teardown may complete asynchronously.
     * @param removeCb - Receives the removal result when processing finishes.
     */
    remove: (isAsync?: boolean, removeCb?: (removed?: boolean) => void) => void;
}

/** Core lifecycle, configuration and telemetry pipeline shared by SDK plugins and channels. */
export interface IAppInsightsCore<CfgType extends IConfiguration = IConfiguration> extends IPerfManagerProvider, ITraceHost<CfgType> {

    /**
     * The current logger instance for this instance.
     */
    readonly logger: IDiagnosticLogger;

    /**
     * An array of the installed plugins that provide a version
     */
    readonly pluginVersionStringArr: string[];
    
    /**
     * The formatted string of the installed plugins that contain a version number
     */
    readonly pluginVersionString: string;
 
    /**
     * Returns a value that indicates whether the instance has already been previously initialized.
     */
    isInitialized?: () => boolean;

    /**
     * Configures the core and initializes its ordered plugin and channel chains. Do not call again while initialized or unloading.
     * @param config - SDK settings, including the destination and any configured channels.
     * @param extensions - Plugins to register in addition to those supplied in the configuration.
     * @param logger - Optional replacement for the default diagnostic logger.
     * @param notificationManager - Optional manager for delivery, discard and performance notifications.
     * @throws If the instance is already initialized, is unloading or cannot initialize the configured pipeline.
     */
    initialize(config: CfgType, extensions: IPlugin[], logger?: IDiagnosticLogger, notificationManager?: INotificationManager): void;

    /** Returns a frozen snapshot of the primary channel list. The channel instances themselves remain live. */
    getChannels(): IChannelControls[];

    /**
     * Passes a named telemetry item through the plugin pipeline, or queues it while initialization is pending.
     * @param telemetryItem - Item to process. The SDK may populate missing context and destination fields in place.
     * @throws If the item is null or its name is missing.
     */
    track(telemetryItem: ITelemetryItem): void;

    /**
     * Get the current notification manager
     */
    getNotifyMgr(): INotificationManager;

    /**
     * Get the current cookie manager for this instance
     */
    getCookieMgr(): ICookieMgr;

    /**
     * Set the current cookie manager for this instance
     * @param cookieMgr - The manager, if set to null/undefined will cause the default to be created
     */
    setCookieMgr(cookieMgr: ICookieMgr): void;

    /**
     * Adds a notification listener. The SDK calls methods on the listener when an appropriate notification is raised.
     * The added plugins must raise notifications. If the plugins do not implement the notifications, then no methods will be
     * called.
     * @param listener - An INotificationListener object.
     */
    addNotificationListener?(listener: INotificationListener): void;

    /**
     * Removes all instances of the listener.
     * @param listener - INotificationListener to remove.
     */
    removeNotificationListener?(listener: INotificationListener): void;

    /**
     * Add a telemetry processor to decorate or drop telemetry events.
     * @param telemetryInitializer - The Telemetry Initializer function
     * @returns - A ITelemetryInitializerHandler to enable the initializer to be removed
     */
    addTelemetryInitializer(telemetryInitializer: TelemetryInitializerFunction): ITelemetryInitializerHandler;

    /**
     * Starts or restarts the timer that converts queued SDK diagnostics to telemetry.
     * @param eventName - Optional name to use instead of the default diagnostic event name.
     * @returns The timer handle for the polling operation.
     */
    pollInternalLogs?(eventName?: string): ITimerHandler;

    /**
     * Get the current stats beat instance for the provided configuration, if enabled.
     * @param internalSdkStatsConfig - The configuration to use to create the stats beat instance.
     * @returns The stats beat instance or null if not available
     */
    getSdkStats?(internalSdkStatsConfig: IInternalSdkStatsState): IInternalSdkStats;

    /**
     * Replaces the manager that creates and controls SDK statistics instances.
     * @param statsMgrCfg - New manager, or `undefined` to remove the current manager.
     */
    setStatsMgr?(statsMgrCfg?: IStatsMgr): void;

    /** Stops the diagnostic polling timer and processes any remaining log messages. */
    stopPollingInternalLogs?(): void;

    /**
     * Return a new instance of the IProcessTelemetryContext for processing events
     */
    getProcessTelContext() : IProcessTelemetryContext;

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
     * Finds the first loaded plugin with the requested identifier.
     * @param pluginIdentifier - Plugin `identifier` to match.
     * @returns The plugin and its management handle, or `null` if no matching plugin is registered.
     */
    getPlugin<T extends IPlugin = IPlugin>(pluginIdentifier: string): ILoadedPlugin<T>;
  
    /**
     * Add a new plugin to the installation
     * @param plugin - The new plugin to add
     * @param replaceExisting - should any existing plugin be replaced, default is false
     * @param doAsync - Should the add be performed asynchronously
     * @param addCb - [Optional] callback to call after the plugin has been added
     */
    addPlugin<T extends IPlugin = ITelemetryPlugin>(plugin: T, replaceExisting?: boolean, doAsync?: boolean, addCb?: (added?: boolean) => void): void;
  
    /**
     * Update the configuration used and broadcast the changes to all loaded plugins, this does NOT support updating, adding or removing
     * any the plugins (extensions or channels). It will notify each plugin (if supported) that the configuration has changed but it will
     * not remove or add any new plugins, you need to call addPlugin or getPlugin(identifier).remove();
     * @param newConfig - Settings to apply to this instance.
     * @param mergeExisting - Should the new configuration merge with the existing or just replace it. Default is to merge.
     * @since 3.0.0
     */
    updateCfg(newConfig: CfgType, mergeExisting?: boolean): void;

    /**
     * Returns the unique event namespace that should be used when registering events
     */
    evtNamespace(): string;
  
    /**
     * Add a handler that will be called when the SDK is being unloaded
     * @param handler - the handler
     */
    addUnloadCb(handler: UnloadHandler): void;

    /**
     * Add this hook so that it is automatically removed during unloading
     * @param hooks - The single hook or an array of IInstrumentHook objects
     */
    addUnloadHook(hooks: IUnloadHook | IUnloadHook[] | Iterator<IUnloadHook> | ILegacyUnloadHook | ILegacyUnloadHook[] | Iterator<ILegacyUnloadHook>): void;

    /**
     * Requests a flush from each channel. Completion does not guarantee that ingestion accepted the data.
     * @param isAsync - Whether channels may send asynchronously.
     * @param callBack - Called when the core finishes waiting for channel callbacks.
     * @param sendReason - Reason to report to the channels, such as a manual flush.
     * @param cbTimeout - Fallback wait in milliseconds for an asynchronous channel that does not promise a callback. Defaults to 5,000.
     * @returns `true` if the implementation accepts responsibility for invoking the callback, otherwise no guarantee.
     */
    flush(isAsync?: boolean, callBack?: (flushComplete?: boolean) => void, sendReason?: SendRequestReason, cbTimeout?: number): boolean | void;

    /**
     * Set the trace provider for creating spans.
     * This allows different SKUs to provide their own span implementations.
     *
     * @param provider - The trace provider to use for span creation
     * @since 3.4.0
     */
    setTraceProvider(provider: ICachedValue<ITraceProvider>): void;

    /**
     * Runs the handler once initialized and again when a configuration property read by the handler changes.
     * @param handler - Callback that reads the dynamic settings to observe.
     * @returns A hook whose `rm()` method stops future notifications.
     * @since 3.0.0
     */
    onCfgChange(handler: WatcherFunction<CfgType>): IUnloadHook;

    /**
     * Function used to identify the get w parameter used to identify status bit to some channels
     */
    getWParam: () => number;

    /**
     * Watches and tracks status of initialization process
     * @returns ActiveStatus
     * @since 3.3.0
     * If returned status is active, it means initialization process is completed.
     * If returned status is pending, it means the initialization process is waiting for promieses to be resolved.
     * If returned status is inactive, it means ikey is invalid or can 't get ikey or enpoint url from promsises.
     */
    activeStatus?: () => eActiveStatus | number;

     /**
     * Set Active Status to pending, which will block the incoming changes until internal promises are resolved
     * @internal Internal use
     * @since 3.3.0
     */
    _setPendingStatus?: () => void;

}
