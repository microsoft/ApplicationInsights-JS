// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import dynamicProto from "@microsoft/dynamicproto-js";
import {
    BaseTelemetryPlugin, IAppInsightsCore, IChannelControls, IChannelControlsHost, IConfig, IConfigDefaults, IConfiguration, IPlugin,
    IProcessTelemetryContext, IProcessTelemetryUnloadContext, IProcessTelemetryUpdateContext, ITelemetryItem, ITelemetryPluginChain,
    ITelemetryUnloadState, ITelemetryUpdateState, SendRequestReason, cfgDfBoolean, createProcessTelemetryContext, initializePlugins,
    onConfigChange, proxyFunctions
} from "@microsoft/applicationinsights-core-js";
import { IPromise } from "@nevware21/ts-async";
import { arrForEach, isArray, objDeepFreeze, objFreeze, throwError } from "@nevware21/ts-utils";
import { ChannelControllerPriority, IChannelController, _IInternalChannels, createChannelControllerPlugin } from "./ChannelController";
import { ITeeChannelConfig } from "./Interfaces/ITeeChannelConfig";

const ChannelValidationMessage = "Channel has invalid priority - ";

const defaultTeeChannelConfig: IConfigDefaults<ITeeChannelConfig> = objDeepFreeze({
    teeChannels: null,
    ignoreCoreChannels: cfgDfBoolean()
});

function _addChannelQueue(channelQueue: _IInternalChannels[], queue: IChannelControls[], core: IAppInsightsCore, teeChannel?: IChannelControls) {
    if (queue && isArray(queue) && queue.length > 0) {
        queue = queue.sort((a, b) => { // sort based on priority within each queue
            return a.priority - b.priority;
        });

        let _queue: IChannelControls[] = [];
        arrForEach(queue, queueItem => {
            if (queueItem.priority < ChannelControllerPriority) {
                throwError(ChannelValidationMessage + queueItem.identifier);
            }
            if (queueItem !== teeChannel) {
                _queue.push(queueItem);
            }
        });

        channelQueue.push({
            queue: objFreeze(_queue)
        });
        
    }
}

function _createChannelQueues(config: ITeeChannelConfig, core: IAppInsightsCore, teeChannel?: TeeChannel) {
    let channelQueue: _IInternalChannels[] = [];

    if (config) {
        if (!config.ignoreCoreChannels && core.config.channels) {
            // Add and sort the configuration channel queues
            arrForEach(core.config.channels, (queue, idx) => {
                if (idx > 0) {
                    _addChannelQueue(channelQueue, queue, core, teeChannel);
                }
            });
        }

        if (config.teeChannels) {
            // Add and sort the configuration channel queues
            arrForEach(config.teeChannels, queue => _addChannelQueue(channelQueue, queue, core, teeChannel));
        }
    }

    return channelQueue;
}

/** Routes the same telemetry item through additional channel queues alongside the core's primary queue. */
export class TeeChannel extends BaseTelemetryPlugin implements IChannelControlsHost {
    /** Key used to look up the tee channel and its `extensionConfig` settings. */
    public readonly identifier: string = "TeeChannelController";
    /** Runs before the other transmission channels to dispatch items to the secondary queues. */
    public readonly priority: number = 999;

    /**
     * Returns whether the plugin has been initialized
     */
    public isInitialized: () => boolean;

    /** Creates a tee channel to register with the core before the primary sender. */
    constructor() {
        super();

        let _channelController: IChannelController;
        let _isInitialized: boolean;

        dynamicProto(TeeChannel, this, (_self, base) => {

            _initDefaults();

            _self.initialize = (config: IConfiguration, core: IAppInsightsCore, extensions: IPlugin[], pluginChain?: ITelemetryPluginChain) => {
                if (!_isInitialized) {
                    _isInitialized = true;
    
                    _initChannels(_self, core);
                }
            };

            _self.getTeeChannels = (): IChannelControls[][] => {
                let controls: IChannelControls[][] = [];
                let channelQueues = _channelController.getQueues()
                if (channelQueues) {
                    arrForEach(channelQueues, (channels) => {
                        controls.push(channels.queue);
                    });
                }

                return objFreeze(controls);
            };

            _self.isInitialized = () => {
                return _isInitialized
            };

            _self.teardown = (unloadCtx: IProcessTelemetryUnloadContext, unloadState: ITelemetryUnloadState) => {
                return _channelController.teardown(unloadCtx, unloadState, () => {
                    _isInitialized = false;
                });
            };

            proxyFunctions(_self, _channelController, [
                "processTelemetry",
                "update",
                "pause",
                "resume",
                "getChannel",
                "flush"
            ]);
        });

        function _initDefaults() {
            _channelController = createChannelControllerPlugin();
            _isInitialized = false;
        }

        function _initChannels(self: TeeChannel, core: IAppInsightsCore) {
            // This function will be re-called whenever any referenced configuration is changed
            self._addHook(onConfigChange(core.config, (details) => {
                let ctx = createProcessTelemetryContext(null, details.cfg, core);
                let theConfig = ctx.getExtCfg(self.identifier, defaultTeeChannelConfig);

                let channelQueue = _createChannelQueues(theConfig, core, self);

                arrForEach(channelQueue, (channels) => {
                    if (channels && channels.queue.length > 0) {
                        initializePlugins(ctx.createNew(channels.queue), details.cfg.extensions);
                    }
                });

                _channelController.init(channelQueue, core);
            }));
        }
    }

    /**
     * Builds the additional channel queues from the SDK and tee channel settings.
     * @param config - SDK settings, including overrides for the tee channel.
     * @param core - Core that owns the telemetry pipeline.
     * @param extensions - Plugins registered with the core.
     * @param pluginChain - Chain used to find the next plugin during processing.
     */
    public initialize(config: IConfiguration & IConfig, core: IAppInsightsCore, extensions: IPlugin[], pluginChain?:ITelemetryPluginChain): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /** Returns the configured secondary channel queues, grouped in processing order. */
    public getTeeChannels(): IChannelControls[][] {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Routes the item through the tee queues and continues the primary pipeline.
     * @param telemetryItem - Item shared with the configured queues.
     * @param itemCtx - Context used to continue processing.
     */
    public processTelemetry(telemetryItem: ITelemetryItem, itemCtx?: IProcessTelemetryContext) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Tear down the plugin and remove any hooked value, the plugin should be removed so that it is no longer initialized and
     * therefore could be re-initialized after being torn down. The plugin should ensure that once this has been called any further
     * processTelemetry calls are ignored and it just calls the processNext() with the provided context.
     * @param unloadCtx - This is the context that should be used during unloading.
     * @param unloadState - The details / state of the unload process, it holds details like whether it should be unloaded synchronously or asynchronously and the reason for the unload.
     * @returns boolean - true if the plugin has or will call processNext(), this for backward compatibility as previously teardown was synchronous and returned nothing.
     */
    public teardown(unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState): void | boolean {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * The the plugin should re-evaluate configuration and update any cached configuration settings.
     * @param updateCtx - This is the context that should be used during updating.
     * @param updateState - The details / state of the update process, it holds details like the current and previous configuration.
     * @returns boolean - true if the plugin has or will call updateCtx.processNext(), this allows the plugin to perform any asynchronous operations.
     */
    public update(updateCtx: IProcessTelemetryUpdateContext, updateState: ITelemetryUpdateState): void | boolean {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
 
    /**
     * Pause the sending (transmission) of events, this will cause all events to be batched only until the maximum limits are
     * hit at which point new events are dropped. Will also cause events to NOT be sent during page unload, so if Session storage
     * is disabled events will be lost.
     * SessionStorage Limit is 2000 events, In-Memory (Array) Storage is 10,000 events (can be configured via the eventsLimitInMem).
     */
    public pause(): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Resume the sending (transmission) of events, this will restart the timer and any batched events will be sent using the normal
     * send interval.
     */
    public resume(): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Requests a flush from the channels in each secondary queue.
     * @param isAsync - Whether the queues may flush asynchronously.
     * @param callBack - Called when flushing finishes.
     * @param sendReason - Reason to include in channel send notifications.
     * @param cbTimeout - Fallback timeout in milliseconds for an asynchronous flush when a channel returns
     * a falsy value without calling back. Channels that return `true` can keep the flush pending beyond this timeout.
     * @returns A promise when flushing asynchronously without a callback, otherwise no promise.
     */
    public flush(isAsync: boolean, callBack: (flushComplete?: boolean) => void, sendReason: SendRequestReason, cbTimeout?: number): void | IPromise<boolean> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Flush the batched events synchronously (if possible -- based on configuration).
     * Will not flush if the Send has been paused.
     */
    public onunloadFlush() {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Get and return the named channel instance (if present) from the queues
     * @param pluginIdentifier - The identifier name of the plugin
     */
    public getChannel<T extends IPlugin = IPlugin>(pluginIdentifier: string): T {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

}
