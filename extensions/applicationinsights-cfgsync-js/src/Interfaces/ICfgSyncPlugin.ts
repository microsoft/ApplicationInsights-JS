import { IConfig, IConfiguration } from "@microsoft/applicationinsights-core-js";

/** Controls how an SDK instance shares or receives configuration at runtime. */
export declare interface ICfgSyncPlugin {
    /**
     * Returns the current configuration held by this synchronization plugin.
     */
    getCfg(): IConfiguration & IConfig;
    /**
     * Manually set configs of current instance.
     * @param config - new configs
     */
    setCfg(config?:IConfiguration & IConfig): boolean;
    /**
     * Manually broadcast configs of current instance to all other instances.
     * @param customDetails - additional details should also be sent out to other instances
     */
    sync(customDetails?: any): boolean;
    /**
     * Manually update event name.
     * If current instance is the main instance, then following config changes will be sent out under this new event name.
     * If current instance is listener instances, it will listen to event details under this new name.
     * @param eventName - new event name
     */
    updateEventListenerName(eventName?: string): boolean;
    /**
     * Pause the sending/receiving of events
     */
    pause(): void;
     /**
     * Resume the sending/receiving of events
     */
    resume(): void;
}
