// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.
"use strict";

import dynamicProto from "@microsoft/dynamicproto-js";
import { AnalyticsPlugin, ApplicationInsights } from "@microsoft/applicationinsights-analytics-js";
import { CfgSyncPlugin, ICfgSyncConfig, ICfgSyncMode, NonOverrideCfg } from "@microsoft/applicationinsights-cfgsync-js";
import { STR_ZIP_PAYLOAD, STR_ZIP_PAYLOAD_V2, Sender } from "@microsoft/applicationinsights-channel-js";
import {
    AnalyticsPluginIdentifier, AppInsightsCore, ConnectionString, DEFAULT_BREEZE_PATH, FeatureOptInMode, IAppInsightsCore,
    IAutoExceptionTelemetry, IChannelControls, IConfig, IConfigDefaults, IConfiguration, ICookieMgr, ICustomProperties, IDependencyTelemetry,
    IDiagnosticLogger, IDistributedTraceContext, IDynamicConfigHandler, IEventTelemetry, IExceptionTelemetry, ILoadedPlugin,
    IMetricTelemetry, INotificationManager, IOTelApi, IOTelSpanOptions, IPageViewPerformanceTelemetry, IPageViewTelemetry, IPlugin,
    IReadableSpan, IRequestHeaders, ISdkStatsNotifCbk, ISpanScope, ITelemetryContext as Common_ITelemetryContext,
    ITelemetryInitializerHandler, ITelemetryItem, ITelemetryPlugin, ITelemetryUnloadState, IThrottleInterval, IThrottleLimit,
    IThrottleMgrConfig, ITraceApi, ITraceProvider, ITraceTelemetry, IUnloadHook, OTelTimeInput, PropertiesPluginIdentifier,
    STATS_SDK_FEATURE, ThrottleMgr, UnloadHandler, WatcherFunction, _eInternalMessageId, _isInternalSdkStatsMetric, _throwInternal,
    addPageHideEventListener, addPageUnloadEventListener, cfgDfMerge, cfgDfValidate, createDynamicConfig, createOTelApi, createProcessTelemetryContext,
    createSdkStatsNotifCbk, createStatsMgr, createTraceProvider, createUniqueNamespace, doPerf, eLoggingSeverity, hasDocument, hasWindow,
    isArray, isFeatureEnabled, isFunction, isNullOrUndefined, isReactNative, isString, mergeEvtNamespace, onConfigChange,
    parseConnectionString, proxyAssign, proxyFunctions, removePageHideEventListener, removePageUnloadEventListener, useSpan
} from "@microsoft/applicationinsights-core-js";
import {
    AjaxPlugin as DependenciesPlugin, DependencyInitializerFunction, DependencyListenerFunction, IDependencyInitializerHandler,
    IDependencyListenerHandler
} from "@microsoft/applicationinsights-dependencies-js";
import { OsPlugin } from "@microsoft/applicationinsights-osplugin-js";
import { PropertiesPlugin } from "@microsoft/applicationinsights-properties-js";
import { IPromise, createPromise, createSyncPromise, doAwaitResponse } from "@nevware21/ts-async";
import {
    ICachedValue, arrForEach, arrIndexOf, dumpObj, getDeferred, isPromiseLike, objDefine, objForEachKey, strIndexOf, throwUnsupported
} from "@nevware21/ts-utils";
import { IApplicationInsights } from "./IApplicationInsights";
import {
    CONFIG_ENDPOINT_URL, STR_ADD_TELEMETRY_INITIALIZER, STR_CLEAR_AUTHENTICATED_USER_CONTEXT, STR_EVT_NAMESPACE, STR_GET_COOKIE_MGR,
    STR_GET_PLUGIN, STR_POLL_INTERNAL_LOGS, STR_SET_AUTHENTICATED_USER_CONTEXT, STR_SNIPPET, STR_START_TRACK_EVENT, STR_START_TRACK_PAGE,
    STR_STOP_TRACK_EVENT, STR_STOP_TRACK_PAGE, STR_TRACK_DEPENDENCY_DATA, STR_TRACK_EVENT, STR_TRACK_EXCEPTION, STR_TRACK_METRIC,
    STR_TRACK_PAGE_VIEW, STR_TRACK_TRACE, UNDEFINED_VALUE
} from "./InternalConstants";
import { Snippet } from "./Snippet";
import { createTelemetryItemFromSpan } from "./internal/trace/spanUtils";

export { IRequestHeaders };

let _internalSdkSrc: string;

const STR_DEPENDENCIES = "dependencies";
const STR_PROPERTIES = "properties";
const STR_SNIPPET_VERSION = "_snippetVersion";
const STR_APP_INSIGHTS_NEW = "appInsightsNew";
const STR_GET_SKU_DEFAULTS = "getSKUDefaults";

// This is an exclude list of properties that should not be updated during initialization
// They include a combination of private and internal property names
const _ignoreUpdateSnippetProperties = [
    STR_SNIPPET, STR_DEPENDENCIES, STR_PROPERTIES, STR_SNIPPET_VERSION, STR_APP_INSIGHTS_NEW, STR_GET_SKU_DEFAULTS, "trace", "otelApi"
];

// This is an exclude list of properties that should not be proxied to the snippet
// They include a combination of private and internal property names
const _ignoreProxyAssignProperties = [
    STR_SNIPPET, STR_DEPENDENCIES, STR_PROPERTIES, STR_SNIPPET_VERSION, STR_APP_INSIGHTS_NEW, STR_GET_SKU_DEFAULTS
];

const IKEY_USAGE = "iKeyUsage";
const CDN_USAGE = "CdnUsage";
const SDK_LOADER_VER = "SdkLoaderVer";
const SDK_STATS = "SdkStats";
const OS_PLUGIN = "OsPlugin";
var _sdkVersion = "#version#";

const default_limit = {
    samplingRate: 100,
    maxSendNumber: 1
} as IThrottleLimit;

const default_interval = {
    monthInterval: 3,
    daysOfMonth: [28]
} as IThrottleInterval;

const default_throttle_config = {
    disabled: true,
    limit: cfgDfMerge<IThrottleLimit>(default_limit),
    interval: cfgDfMerge<IThrottleInterval>(default_interval)
} as IThrottleMgrConfig;

const sdk_stats_throttle_config = {
    disabled: false,
    limit: cfgDfMerge<IThrottleLimit>({
        samplingRate: 100,
        maxSendNumber: 96 // 24 hours * 4 reports per hour
    }),
    interval: {
        dayInterval: 1
    }
} as IThrottleMgrConfig;

// We need to include all properties that we only reference that we want to be dynamically updatable here
// So they are converted even when not specified in the passed configuration
const defaultConfigValues: IConfigDefaults<IConfiguration & IConfig> = {
    connectionString: UNDEFINED_VALUE,
    endpointUrl: UNDEFINED_VALUE,
    instrumentationKey: UNDEFINED_VALUE,
    userOverrideEndpointUrl: UNDEFINED_VALUE,
    diagnosticLogInterval: cfgDfValidate(_chkDiagLevel, 10000),
    featureOptIn:{
        [IKEY_USAGE]: {mode: FeatureOptInMode.enable}, //for versions after 3.1.2 (>= 3.2.0)
        [CDN_USAGE]: {mode: FeatureOptInMode.disable},
        [SDK_LOADER_VER]: {mode: FeatureOptInMode.disable},
        [STR_ZIP_PAYLOAD]: {mode: FeatureOptInMode.none},
        [STR_ZIP_PAYLOAD_V2]: {mode: FeatureOptInMode.none},
        [SDK_STATS]: {mode: FeatureOptInMode.enable}
    },
    sdkStats: cfgDfMerge({
        int: 900000
    }),
    throttleMgrCfg: cfgDfMerge<{[key: string]: IThrottleMgrConfig}>(
        {
            [_eInternalMessageId.DefaultThrottleMsgKey]:cfgDfMerge<IThrottleMgrConfig>(default_throttle_config),
            [_eInternalMessageId.InstrumentationKeyDeprecation]:cfgDfMerge<IThrottleMgrConfig>(default_throttle_config),
            [_eInternalMessageId.SdkLdrUpdate]:cfgDfMerge<IThrottleMgrConfig>(default_throttle_config),
            [_eInternalMessageId.CdnDeprecation]:cfgDfMerge<IThrottleMgrConfig>(default_throttle_config),
            [STATS_SDK_FEATURE]: cfgDfMerge<IThrottleMgrConfig>(sdk_stats_throttle_config)
        }
    ),
    extensionConfig: cfgDfMerge<{[key: string]: any}>({
        [OS_PLUGIN]: cfgDfMerge({ enabled: UNDEFINED_VALUE }),
        ["AppInsightsCfgSyncPlugin"]: cfgDfMerge<ICfgSyncConfig>({
            cfgUrl: CONFIG_ENDPOINT_URL,
            syncMode: ICfgSyncMode.Receive,
            nonOverrideConfigs: cfgDfMerge<NonOverrideCfg, ICfgSyncConfig>({
                instrumentationKey: true,
                connectionString: true,
                endpointUrl: true,
                extensionConfig: cfgDfMerge<{[key: string]: any}, NonOverrideCfg, ICfgSyncConfig>({
                    // OS collection consent is local to each instance, not a synchronized setting.
                    [OS_PLUGIN]: cfgDfMerge({ enabled: true })
                })
            })
        })
    })
};

function _chkDiagLevel(value: number) {
    // Make sure we have a value > 0
    return value && value > 0;
}

function _parseCs(config: IConfiguration & IConfig, configCs: string | IPromise<string>) {
    return createSyncPromise<ConnectionString>((resolve, reject) => {
        doAwaitResponse(configCs, (res) => {
            let curCs = res && res.value;
            let parsedCs = null;
            if (!res.rejected && curCs) {
                // replace cs with resolved values in case of circular promises
                config.connectionString = curCs;
                parsedCs = parseConnectionString(curCs);
            }
            
            // if can't resolve cs promise, null will be returned
            resolve(parsedCs);
        });
    });
}

function _initOTel(sku: AppInsightsSku, traceName: string, onEnd: (span: IReadableSpan) => void, onException?: (span: IReadableSpan, exception: any, time?: OTelTimeInput) => void): ICachedValue<IOTelApi> {
    let otelApi: ICachedValue<IOTelApi> = getDeferred(createOTelApi, [{
        host: sku
    }]);

    // Create the initial default traceProvider
    sku.core.setTraceProvider(getDeferred(() => {
        return createTraceProvider(sku, traceName, otelApi.v, onEnd, onException);
    }));

    return otelApi;
}

/**
 * Browser SDK for automatic dependency and exception tracking and manual analytics.
 * Call `loadAppInsights()` to initialize the configured plugins and sender before recording telemetry.
 * @group Entrypoint
 * @group Classes
 */
export class AppInsightsSku implements IApplicationInsights<IConfiguration & IConfig> {
    /** Loader state whose queued calls and proxy methods are connected to this SDK instance during initialization. */
    public snippet: Snippet;

    /**
     * Access to the Dynamic Configuration for the current instance
     */
    public readonly config: IConfiguration & IConfig;

    /** Analytics plugin that handles page views, events, metrics, traces and exceptions for this instance. */
    public readonly appInsights: ApplicationInsights;

    /** Core that owns this instance's configuration, plugin pipeline and transmission channels. */
    public readonly core: IAppInsightsCore<IConfiguration & IConfig>;

    /** Shared application, user, session and operation context applied to outgoing telemetry. */
    public readonly context: Common_ITelemetryContext;

    /**
     * An array of the installed plugins that provide a version
     */
    public readonly pluginVersionStringArr: string[];
    
    /**
     * The formatted string of the installed plugins that contain a version number
     */
    public readonly pluginVersionString: string;

    public readonly trace: ITraceApi;

    public readonly otelApi: IOTelApi;

    /**
     * Creates the browser SDK without starting automatic collection. Call {@link ApplicationInsights.loadAppInsights} to initialize it.
     * @param snippet - Configuration and any calls queued by the loader.
     * @example
     * ```ts
     * import { ApplicationInsights } from "@microsoft/applicationinsights-web";
     *
     * const sdk = new ApplicationInsights({ config: { connectionString: "YOUR_CONNECTION_STRING" } });
     * sdk.loadAppInsights();
     * sdk.trackPageView({ name: "Catalog" });
     * ```
     */
    constructor(snippet: Snippet) {
        // NOTE!: DON'T set default values here, instead set them in the _initDefaults() function as it is also called during teardown()
        let dependencies: DependenciesPlugin;
        let properties: PropertiesPlugin;
        let _sender: Sender;
        let _snippetVersion: string;
        let _evtNamespace: string;
        let _houseKeepingNamespace: string | string[];
        let _core: IAppInsightsCore<IConfiguration & IConfig>;
        let _config: IConfiguration & IConfig;
        let _analyticsPlugin: AnalyticsPlugin;
        let _cfgSyncPlugin: CfgSyncPlugin;
        let _throttleMgr: ThrottleMgr;
        let _iKeySentMessage: boolean;
        let _cdnSentMessage: boolean;
        let _sdkVerSentMessage: boolean;
        let _otelApi: ICachedValue<IOTelApi>;
        let _sdkStatsListener: ISdkStatsNotifCbk;

        dynamicProto(AppInsightsSku, this, (_self) => {
            _initDefaults();

            objDefine(_self, "config", {
                g: function() {
                    return _config;
                }
            });

            arrForEach(["pluginVersionStringArr", "pluginVersionString"], (key: keyof AppInsightsSku) => {
                objDefine(_self, key, {
                    g: () => {
                        if (_core) {
                            return (_core as any)[key];
                        }
                        
                        return null;
                    }
                });
            });
            
            // initialize the queue and config in case they are undefined
            _snippetVersion = "" + (snippet.sv || snippet.version || "");
            snippet.queue = snippet.queue || [];
            snippet.version = snippet.version || 2.0; // Default to new version
            let cfgHandler: IDynamicConfigHandler<IConfiguration & IConfig> = createDynamicConfig(snippet.config || ({} as any), defaultConfigValues);
            _config = cfgHandler.cfg;

            _analyticsPlugin = new AnalyticsPlugin();

            objDefine(_self, "appInsights", {
                g: () => {
                    return _analyticsPlugin;
                }
            });

            properties = new PropertiesPlugin();
            dependencies = new DependenciesPlugin();
            _sender = new Sender();
            _core = new AppInsightsCore();


            objDefine(_self, "core", {
                g: () => {
                    return _core;
                }
            });

            objDefine(_self, "otelApi", {
                g: function() {
                    return _otelApi ? _otelApi.v : null;
                }
            });

            objDefine(_self, "trace", {
                g: function() {
                    return _otelApi ? _otelApi.v.trace : null;
                }
            });
            
            // Will get recalled if any referenced values are changed
            _addUnloadHook(onConfigChange(cfgHandler, () => {
                let configCs = _config.connectionString;
                
                if (isPromiseLike(configCs)) {
                    let ikeyPromise = createSyncPromise<string>((resolve, reject) => {
                        doAwaitResponse(_parseCs(_config, configCs), (rsp) => {
                            if (!rsp.rejected) {
                                let ikey = _config.instrumentationKey;
                                let cs = rsp.value;
                                ikey = cs && cs.instrumentationkey || ikey;
                                resolve(ikey);
                            } else {
                                // parseCs will always resolve(unless timeout)
                                // return null in case any error happens
                                resolve(null);
                            }
                        });
                    });
                    
                    let url: IPromise<string> | string = _config.userOverrideEndpointUrl;
                    if (isNullOrUndefined(url)) {
                        url = createSyncPromise<string>((resolve, reject) => {
                            doAwaitResponse(_parseCs(_config, configCs), (rsp) => {
                                if (!rsp.rejected) {
                                    let url = _config.endpointUrl;
                                    let cs = rsp.value;
                                    let ingest = cs && cs.ingestionendpoint;
                                    url = ingest? ingest + DEFAULT_BREEZE_PATH : url;
                                    resolve(url);
                                } else {
                                    // parseCs will always resolve(unless timeout)
                                    // return null in case any error happens
                                    resolve(null);
                                }
                            });
                        });
                    }

                    _config.instrumentationKey = ikeyPromise;
                    _config.endpointUrl = url;
                }

                if (isString(configCs) && configCs) {
                    // confirm if promiselike function present
                    // handle cs promise here
                    // add cases to oneNote
                    const cs = parseConnectionString(configCs);
                    const ingest = cs.ingestionendpoint;
                    _config.endpointUrl =  _config.userOverrideEndpointUrl ? _config.userOverrideEndpointUrl : ingest + DEFAULT_BREEZE_PATH; // add /v2/track
                    _config.instrumentationKey = cs.instrumentationkey || _config.instrumentationKey;
                }
                // userOverrideEndpointUrl have the highest priority
                _config.endpointUrl = _config.userOverrideEndpointUrl ? _config.userOverrideEndpointUrl : _config.endpointUrl;
            }));

            _self.snippet = snippet;

            _self.flush = (isAsync: boolean = true, callBack?: () => void) => {
                let result: void | IPromise<void>;

                doPerf(_core, () => "AISKU.flush", () => {
                    if (isAsync && !callBack) {
                        result = createPromise((resolve) => {
                            callBack = resolve;
                        });
                    }

                    let waiting = 1;
                    const flushDone = () => {
                        waiting --;
                        if (waiting === 0) {
                            callBack();
                        }
                    };

                    arrForEach(_core.getChannels(), channel => {
                        if (channel) {
                            waiting++;
                            channel.flush(isAsync, flushDone);
                        }
                    });

                    // decrement the initial "waiting"
                    flushDone();
                }, null, isAsync);

                return result;
            };

            _self.onunloadFlush = (isAsync: boolean = true) => {
                let osPlugin = _core.getPlugin<OsPlugin>(OS_PLUGIN);
                if (osPlugin && isFunction(osPlugin.plugin.onunloadFlush)) {
                    // Drain queued telemetry before channels flush, regardless of page-exit listener order.
                    osPlugin.plugin.onunloadFlush();
                }
                arrForEach(_core.getChannels(), (channel: IChannelControls & Sender) => {
                    if (channel.onunloadFlush) {
                        channel.onunloadFlush();
                    } else {
                        channel.flush(isAsync);
                    }
                });
            };
        
            _self.loadAppInsights = (legacyMode: boolean = false, logger?: IDiagnosticLogger, notificationManager?: INotificationManager): IApplicationInsights => {
                if (legacyMode) {
                    throwUnsupported("Legacy Mode is no longer supported")
                }

                function _updateSnippetProperties(snippet: Snippet) {
                    if (snippet) {
                        let snippetVer = "";
                        if (!isNullOrUndefined(_snippetVersion)) {
                            snippetVer += _snippetVersion;
                        }
                        if (_self.context && _self.context.internal) {
                            _self.context.internal.snippetVer = snippetVer || "-";
                        }

                        // apply updated properties to the global instance (snippet)
                        objForEachKey(_self, (field, value) => {
                            if (isString(field) &&
                                    !isFunction(value) &&
                                    field && field[0] !== "_" &&                                // Don't copy "internal" values
                                    arrIndexOf(_ignoreUpdateSnippetProperties, field) === -1) {
                                if ((snippet as any)[field] !== value) {
                                    (snippet as any)[field as string] = value;
                                }
                            }
                        });
                    }
                }

                doPerf(_self.core, () => "AISKU.loadAppInsights", () => {
                    // initialize core
                    let plugins: IPlugin[] = [ _sender, properties, dependencies, _analyticsPlugin, _cfgSyncPlugin];
                    let osPlugin: OsPlugin;
                    let osConfig = (_config.extensionConfig || {})[OS_PLUGIN];
                    if (osConfig && osConfig.enabled === true) {
                        let suppliedOsPlugin = false;
                        arrForEach(_config.extensions, (plugin) => {
                            suppliedOsPlugin = suppliedOsPlugin || plugin.identifier === OS_PLUGIN;
                        });
                        if (!suppliedOsPlugin) {
                            osPlugin = new OsPlugin(false);
                            plugins.push(osPlugin);
                        }
                    }

                    // Watch before plugin initialization so revoking automatic opt-in cannot restart a lookup.
                    _addUnloadHook(onConfigChange(cfgHandler, () => {
                        let osConfig = (_config.extensionConfig || {})[OS_PLUGIN];
                        let enabled = osConfig && osConfig.enabled === true;
                        if (_core.isInitialized()) {
                            let loaded = _core.getPlugin(OS_PLUGIN);
                            if (enabled) {
                                if (!loaded) {
                                    osPlugin = new OsPlugin(false);
                                    _core.addPlugin(osPlugin, false, false);
                                }
                            } else if (loaded && loaded.plugin === osPlugin) {
                                osPlugin = null;
                                loaded.remove(false);
                            }
                        }
                    }));
                    _core.initialize(_config, plugins, logger, notificationManager);

                    if (!_throttleMgr){
                        _throttleMgr = new ThrottleMgr(_core);
                    }

                    // Enable SDK Stats collection. The manager reads its configuration directly from the
                    // single global config (config.stats) and gates itself behind the SDK Stats feature
                    // flag, routing the resulting events to the distro-owned SDK Stats ingestion endpoint.
                    // The config url and iKey are supplied by config.stats, until both are present no
                    // SDK Stats are sent. Opt-out via featureOptIn "sdkStats".
                    let statsMgr = createStatsMgr();
                    _core.setStatsMgr(statsMgr);
                    _core.addUnloadHook(statsMgr.init<IConfiguration & IConfig>(_core, (statsConfig: IConfiguration & IConfig) => {
                        try {
                            const statsCore = new AppInsightsCore();
                            statsCore.addTelemetryInitializer(_isInternalSdkStatsMetric);
                            // Restored envelopes bypass initializers, so never read the customer's session storage send buffer.
                            statsConfig.enableSessionStorageBuffer = false;
                            statsConfig.maxBatchInterval = 1;
                            statsCore.initialize(statsConfig, [new Sender()]);
                            return statsCore;
                        } catch (e) {
                            _throwInternal(_core.logger, eLoggingSeverity.WARNING,
                                _eInternalMessageId.InternalSdkStatsManagerException, "Failed to create SDK Stats core");
                            return null;
                        }
                    }, STATS_SDK_FEATURE, _throttleMgr.useFeature));

                    // Initialize the initial OTel API
                    _otelApi = _initOTel(_self, "aisku", _onEnd, _onException);
                    
                    objDefine(_self, "context", {
                        g: () => properties.context
                    });

                    let sdkSrc = _findSdkSourceFile();
                    if (sdkSrc && _self.context) {
                        _self.context.internal.sdkSrc = sdkSrc;
                    }
                    _updateSnippetProperties(_self.snippet);

                    if (_config.stats) {
                        _config.stats.snp = _snippetVersion;
                    }
        
                    // Empty queue of all api calls logged prior to sdk download
                    _self.emptyQueue();
                    _self.pollInternalLogs();
                    _self.addHousekeepingBeforeUnload(_self);

                    _addUnloadHook(onConfigChange(cfgHandler, () => {
                        var defaultEnable = false;
                        if (_config.throttleMgrCfg[_eInternalMessageId.DefaultThrottleMsgKey]){
                            defaultEnable = !_config.throttleMgrCfg[_eInternalMessageId.DefaultThrottleMsgKey].disabled;
                        }

                        if (!_throttleMgr.isReady() && _config.extensionConfig && _config.extensionConfig[_cfgSyncPlugin.identifier] && defaultEnable) {
                            // set ready state to true will automatically trigger flush()
                            _throttleMgr.onReadyState(true);
                        }

                        if (!_iKeySentMessage && !_config.connectionString && isFeatureEnabled(IKEY_USAGE, _config, true)) {
                            _throttleMgr.sendMessage( _eInternalMessageId.InstrumentationKeyDeprecation, "See Instrumentation key support at aka.ms/IkeyMigrate");
                            _iKeySentMessage = true;
                        }

                        if (!_cdnSentMessage && _self.context.internal.sdkSrc && _self.context.internal.sdkSrc.indexOf("az416426") != -1 && isFeatureEnabled(CDN_USAGE, _config, true)) {
                            _throttleMgr.sendMessage( _eInternalMessageId.CdnDeprecation, "See Cdn support notice at aka.ms/JsActiveCdn");
                            _cdnSentMessage = true;
                        }
                       
                        if (!_sdkVerSentMessage && parseInt(_snippetVersion) < 6 && isFeatureEnabled(SDK_LOADER_VER, _config, true)) {
                            _throttleMgr.sendMessage( _eInternalMessageId.SdkLdrUpdate, "An updated Sdk Loader is available, see aka.ms/SnippetVer");
                            _sdkVerSentMessage = true;
                        }

                        // Enable/disable SDK Stats listener dynamically based on config
                        if (isFeatureEnabled(SDK_STATS, _config, true)) {
                            if (!_sdkStatsListener) {
                                _sdkStatsListener = createSdkStatsNotifCbk(_core, _sdkVersion);
                                _core.addNotificationListener(_sdkStatsListener);
                            }
                        } else if (_sdkStatsListener) {
                            try {
                                _sdkStatsListener.unload();
                                _core.removeNotificationListener(_sdkStatsListener);
                            } catch (e) {
                                // Swallow any errors
                            }
                            _sdkStatsListener = null;
                        }
                        
                    }));
                });
                return _self;
            };

            _self.updateSnippetDefinitions = (snippet: Snippet) => {
                // apply full appInsights to the global instance
                // Note: This must be called before loadAppInsights is called
                proxyAssign(snippet, _self, (name: string) => {
                    // Not excluding names prefixed with "_" as we need to proxy some functions like _onError
                    return name && arrIndexOf(_ignoreProxyAssignProperties, name) === -1;
                });
            };
        
            _self.emptyQueue = () => {
                // call functions that were queued before the main script was loaded
                try {
                    if (isArray(_self.snippet.queue)) {
                        // note: do not check length in the for-loop conditional in case something goes wrong and the stub methods are not overridden.
                        const length = _self.snippet.queue.length;
                        for (let i = 0; i < length; i++) {
                            const call = _self.snippet.queue[i];
                            call();
                        }
        
                        _self.snippet.queue = undefined;
                        delete _self.snippet.queue;
                    }
                } catch (exception) {
                    const properties: any = {};
                    if (exception && isFunction(exception.toString)) {
                        properties.exception = exception.toString();
                    }
        
                    // need from core
                    // Microsoft.ApplicationInsights._InternalLogging.throwInternal(
                    //     eLoggingSeverity.WARNING,
                    //     _eInternalMessageId.FailedToSendQueuedTelemetry,
                    //     "Failed to send queued telemetry",
                    //     properties);
                }
            };

            _self.addHousekeepingBeforeUnload = (appInsightsInstance: IApplicationInsights): void => {
                // Add callback to push events when the user navigates away
        
                if (hasWindow() || hasDocument()) {
                    const performHousekeeping = () => {
                        // Adds the ability to flush all data before the page unloads.
                        // Note: This approach tries to push a sync request with all the pending events onbeforeunload.
                        // Firefox does not respect this.Other browsers DO push out the call with < 100% hit rate.
                        // Telemetry here will help us analyze how effective this approach is.
                        // Another approach would be to make this call sync with a acceptable timeout to reduce the
                        // impact on user experience.
        
                        // appInsightsInstance.context._sender.triggerSend();
                        appInsightsInstance.onunloadFlush(false);
        
                        // Back up the current session to local storage
                        // This lets us close expired sessions after the cookies themselves expire
                        if (isFunction(_self.core.getPlugin)) {
                            let loadedPlugin = this.core.getPlugin(PropertiesPluginIdentifier);
                            if (loadedPlugin) {
                                let propertiesPlugin: any = loadedPlugin.plugin;
                                if (propertiesPlugin && propertiesPlugin.context && propertiesPlugin.context._sessionManager) {
                                    propertiesPlugin.context._sessionManager.backup();
                                }
                            }
                        }
                    };
        
                    let added = false;

                    if (!_houseKeepingNamespace) {
                        _houseKeepingNamespace = mergeEvtNamespace(_evtNamespace, _core.evtNamespace && _core.evtNamespace());
                    }

                    // Will be recalled if any referenced config properties change
                    _addUnloadHook(onConfigChange(_config, (details) => {
                        let coreConfig = details.cfg;
                        let analyticsPlugin = appInsightsInstance.appInsights;
                        let ctx = createProcessTelemetryContext(null, coreConfig, analyticsPlugin.core);
                        let extConfig = ctx.getExtCfg<IConfig>(analyticsPlugin.identifier || AnalyticsPluginIdentifier);

                        // As we could get recalled, remove any previously registered event handlers first
                        _removePageEventHandlers();

                        let excludePageUnloadEvents = coreConfig.disablePageUnloadEvents;
                        if (!extConfig.disableFlushOnBeforeUnload) {
                            // Hook the unload event for the document, window and body to ensure that the client events are flushed to the server
                            // As just hooking the window does not always fire (on chrome) for page navigation's.
                            if (addPageUnloadEventListener(performHousekeeping, excludePageUnloadEvents, _houseKeepingNamespace)) {
                                added = true;
                            }
            
                            // We also need to hook the pagehide and visibilitychange events as not all versions of Safari support load/unload events.
                            if (addPageHideEventListener(performHousekeeping, excludePageUnloadEvents, _houseKeepingNamespace)) {
                                added = true;
                            }
            
                            // A reactNative app may not have a window and therefore the beforeunload/pagehide events -- so don't
                            // log the failure in this case
                            if (!added && !isReactNative()) {
                                _throwInternal(_core.logger,
                                    eLoggingSeverity.CRITICAL,
                                    _eInternalMessageId.FailedToAddHandlerForOnBeforeUnload,
                                    "Could not add handler for beforeunload and pagehide");
                            }
                        }

                        if (!added && !extConfig.disableFlushOnUnload) {
                            // If we didn't add the normal set then attempt to add the pagehide and visibilitychange only
                            addPageHideEventListener(performHousekeeping, excludePageUnloadEvents, _houseKeepingNamespace);
                        }
                    }));
                }
            };
        
            _self.getSender = (): Sender => {
                return _sender;
            };

            _self.unload = (isAsync?: boolean, unloadComplete?: (unloadState: ITelemetryUnloadState) => void, cbTimeout?: number): void | IPromise<ITelemetryUnloadState> => {
                let unloadDone = false;
                let result: IPromise<ITelemetryUnloadState>;
                if (isAsync !== false && !unloadComplete) {
                    result = createPromise<ITelemetryUnloadState>((resolve) => {
                        // Set the callback to the promise resolve callback
                        unloadComplete = resolve;
                    });
                }

                function _unloadCallback(unloadState: ITelemetryUnloadState) {
                    if (!unloadDone) {
                        unloadDone = true;

                        // Reset OTel API to clean up all trace state before unloading core
                        if (_core) {
                            // Clear the trace provider to stop any active spans
                            _core.setTraceProvider(null);

                            // Reset the OTel API instances - this will be recreated on next init
                            if (_otelApi) {
                                _otelApi.v.shutdown();
                            }

                            _otelApi = null;
                        }

                        _initDefaults();

                        unloadComplete && unloadComplete(unloadState);
                    }
                }

                _removePageEventHandlers();

                // Unload SDK Stats listener BEFORE flushing the channel.
                // unload() calls core.track() to enqueue the accumulated metrics,
                // then the single onunloadFlush below sends everything (regular telemetry + SDK stats).
                if (_sdkStatsListener && _core) {
                    try {
                        _sdkStatsListener.unload();
                        _core.removeNotificationListener(_sdkStatsListener);
                    } catch (e) {
                        // Swallow any errors to ensure core.unload() is still called
                    }
                    _sdkStatsListener = null;
                }

                // Single flush sends both regular telemetry AND SDK stats metrics
                _self.onunloadFlush(isAsync);

                _core.unload && _core.unload(isAsync, _unloadCallback, cbTimeout);

                return result;
            };
        
            proxyFunctions(_self, _analyticsPlugin, [
                STR_GET_COOKIE_MGR,
                STR_TRACK_EVENT,
                STR_TRACK_PAGE_VIEW,
                "trackPageViewPerformance",
                STR_TRACK_EXCEPTION,
                "_onerror",
                STR_TRACK_TRACE,
                STR_TRACK_METRIC,
                STR_START_TRACK_PAGE,
                STR_STOP_TRACK_PAGE,
                STR_START_TRACK_EVENT,
                STR_STOP_TRACK_EVENT
            ]);

            proxyFunctions(_self, _getCurrentDependencies, [
                STR_TRACK_DEPENDENCY_DATA,
                "addDependencyListener",
                "addDependencyInitializer"
            ]);

            proxyFunctions(_self, _core, [
                STR_ADD_TELEMETRY_INITIALIZER,
                STR_POLL_INTERNAL_LOGS,
                "stopPollingInternalLogs",
                STR_GET_PLUGIN,
                "addPlugin",
                STR_EVT_NAMESPACE,
                "addUnloadCb",
                "updateCfg",
                "onCfgChange",
                // ITraceHost Proxy
                "getTraceCtx",
                "setTraceCtx",
                "startSpan",
                "getActiveSpan",
                "setActiveSpan",
                "setTraceProvider",
                "getTraceProvider"
            ]);

            proxyFunctions(_self, () => {
                let context = properties.context;
                return context ? context.user : null;
            }, [
                STR_SET_AUTHENTICATED_USER_CONTEXT,
                STR_CLEAR_AUTHENTICATED_USER_CONTEXT
            ]);

            // Handle span end event - create telemetry from span data
            function _onEnd(span: IReadableSpan) {
                if (_otelApi && span && span.isRecording() && !_otelApi.v.cfg.traceCfg.suppressTracing) {

                    // Flip this span to be the "current" span during processing, so any telemetry created during the span processing
                    // is associated with this span
                    useSpan(_core, span, () => {
                        try {
                            // Create trace telemetry for the span
                            let telemetryItem: ITelemetryItem = createTelemetryItemFromSpan(_core, span);
                            if (telemetryItem) {
                                _self.core.track(telemetryItem);
                            }
                        } catch (error) {
                            // Log any errors during trace processing but don't let them break the span lifecycle
                            _throwInternal(_core.logger, eLoggingSeverity.WARNING,
                                _eInternalMessageId.TelemetryInitializerFailed,
                                "Error processing span - " + dumpObj(error));
                        }
                    });
                }
            }

            function _onException(span: IReadableSpan, exception: any, time?: OTelTimeInput) {
                if (_otelApi) {
                    // Flip this span to be the "current" span during processing, so any telemetry created during the span processing
                    useSpan(_core, span, () => {
                        try {
                            _self.trackException({
                                exception: exception,
                                properties: {
                                    time: time
                                }
                            });
                        } catch (error) {
                            // Log any errors during exception processing but don't let them break the span lifecycle
                            _throwInternal(_core.logger, eLoggingSeverity.WARNING,
                                _eInternalMessageId.TelemetryInitializerFailed,
                                "Error processing exception - " + dumpObj(error));
                        }
                    });
                }
            }

            // Using a function to support the dynamic adding / removal of plugins, so this will always return the current value
            function _getCurrentDependencies() {
                return dependencies;
            }

            function _initDefaults() {
                _evtNamespace = createUniqueNamespace("AISKU");
                _houseKeepingNamespace = null;
                dependencies = null;
                properties = null;
                _sender = null;
                _snippetVersion = null;
                _throttleMgr = null;
                _iKeySentMessage = false;
                _cdnSentMessage = false;
                _sdkVerSentMessage = false;
                _sdkStatsListener = null;
                _cfgSyncPlugin = new CfgSyncPlugin();
            }

            function _removePageEventHandlers() {
                // Remove any registered event handlers
                if (_houseKeepingNamespace) {
                    removePageUnloadEventListener(null, _houseKeepingNamespace);
                    removePageHideEventListener(null, _houseKeepingNamespace);
                }
            }

            function _addUnloadHook(hooks: IUnloadHook | IUnloadHook[] | Iterator<IUnloadHook>) {
                _core.addUnloadHook(hooks);
            }
        });
    }

    // Analytics Plugin

    /**
     * Get the current cookie manager for this instance
     */
    public getCookieMgr(): ICookieMgr {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Records a named action. Use a stable name and put per-occurrence details in properties or measurements.
     * @param event - Name, dimensions and numeric measurements for this occurrence.
     * @param customProperties - Additional dimensions to include with the event.
     * @example
     * ```ts
     * import type { ApplicationInsights } from "@microsoft/applicationinsights-web";
     *
     * function recordSearch(sdk: ApplicationInsights, count: number) {
     *     sdk.trackEvent({ name: "SearchCompleted", measurements: { resultCount: count } });
     * }
     * ```
     */
    public trackEvent(event: IEventTelemetry, customProperties?: ICustomProperties) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Logs that a page, or similar container was displayed to the user.
     * @param pageView - page view to be sent
     */
    public trackPageView(pageView?: IPageViewTelemetry) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Log a bag of performance information via the customProperties field.
     * @param pageViewPerformance - performance information to be sent
     */
    public trackPageViewPerformance(pageViewPerformance: IPageViewPerformanceTelemetry): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Log an exception that you have caught.
     * @param exception - exception to be sent
     * @param customProperties - Additional data used to filter pages and metrics in the portal. Defaults to empty.
     */
    public trackException(exception: IExceptionTelemetry, customProperties?: ICustomProperties): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Manually send uncaught exception telemetry. This method is automatically triggered
     * on a window.onerror event.
     * @param exception - The exception to be sent.
     */
    public _onerror(exception: IAutoExceptionTelemetry): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Log a diagnostic scenario such entering or leaving a function.
     * @param trace - trace to be sent
     * @param customProperties - Additional custom properties to include in the event.
     */
    public trackTrace(trace: ITraceTelemetry, customProperties?: ICustomProperties): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Log a numeric value that is not associated with a specific event. Typically used
     * to send regular reports of performance indicators.
     *
     * To send a single measurement, just use the `name` and `average` fields
     * of {@link IMetricTelemetry}.
     *
     * If you take measurements frequently, you can reduce the telemetry bandwidth by
     * aggregating multiple measurements and sending the resulting average and modifying
     * the `sampleCount` field of {@link IMetricTelemetry}.
     * @param metric - input object argument. Only `name` and `average` are mandatory.
     * @param customProperties - Additional custom properties to include in the event.
     */
    public trackMetric(metric: IMetricTelemetry, customProperties?: ICustomProperties): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /**
     * Starts the timer for tracking a page load time. Use this instead of `trackPageView` if you want to control when the page view timer starts and stops,
     * but don't want to calculate the duration yourself. This method doesn't send any telemetry. Call `stopTrackPage` to log the end of the page view
     * and send the event.
     * @param name - A string that idenfities this item, unique within this HTML document. Defaults to the document title.
     */
    public startTrackPage(name?: string): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Stops the timer that was started by calling `startTrackPage` and sends the pageview load time telemetry with the specified properties and measurements.
     * The duration of the page view will be the time between calling `startTrackPage` and `stopTrackPage`.
     * @param   name  - The string you used as the name in startTrackPage. Defaults to the document title.
     * @param   url   - a relative or absolute URL that identifies the page or other item. Defaults to the window location.
     * @param   properties - additional data used to filter pages and metrics in the portal. Defaults to empty.
     * @param   measurements - metrics associated with this page, displayed in Metrics Explorer on the portal. Defaults to empty.
     */
    public stopTrackPage(name?: string, url?: string, properties?: { [key: string]: string }, measurements?: { [key: string]: number }) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Starts timing a custom event. Call `stopTrackEvent` with the same name to record its duration.
     * @param name - Event name that identifies this timer. Use distinct names for overlapping timers.
     */
    public startTrackEvent(name?: string): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Log an extended event that you started timing with `startTrackEvent`.
     * @param   name  - The string you used to identify this event in `startTrackEvent`.
     * @param   properties - map[string, string] - additional data used to filter events and metrics in the portal. Defaults to empty.
     * @param   measurements -  map[string, number] - metrics associated with this event, displayed in Metrics Explorer on the portal. Defaults to empty.
     */
    public stopTrackEvent(name: string, properties?: { [key: string]: string }, measurements?: { [key: string]: number }) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Registers a callback that can enrich or filter each item before the SDK sends it to the channels.
     * @param telemetryInitializer - Modify the item in place or return `false` to discard it.
     * @returns A handle whose `remove()` method unregisters this callback.
     */
    public addTelemetryInitializer(telemetryInitializer: (item: ITelemetryItem) => boolean | void): ITelemetryInitializerHandler {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    // Properties Plugin

    /**
     * Set the authenticated user id and the account id. Used for identifying a specific signed-in user. Parameters must not contain whitespace or ,;=|
     *
     * The method will only set the `authenticatedUserId` and `accountId` in the current page view. To set them for the whole session, you should set `storeInCookie = true`
     * @param authenticatedUserId - The account ID to set
     * @param accountId - The account ID to set
     * @param storeInCookie - Whether the values should be set for the whole session
     */
    public setAuthenticatedUserContext(authenticatedUserId: string, accountId?: string, storeInCookie = false): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Clears the authenticated user id and account id. The associated cookie is cleared, if present.
     */
    public clearAuthenticatedUserContext(): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    // Dependencies Plugin

    /**
     * Log a dependency call (e.g. ajax)
     * @param dependency - Dependency identifiers, timing and outcome to report.
     */
    public trackDependencyData(dependency: IDependencyTelemetry): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    // Misc

    /**
     * Requests an immediate flush of buffered telemetry without unloading the SDK.
     * @param async - Allow asynchronous delivery. Defaults to `true`.
     * @param callBack - Called when all channels report completion. This is not a delivery receipt.
     * @returns A promise when flushing asynchronously without a callback, otherwise nothing.
     */
    public flush(async?: boolean, callBack?: () => void): void | IPromise<void> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Manually trigger an immediate send of all telemetry still in the buffer using beacon Sender.
     * Fall back to xhr sender if beacon is not supported.
     * @param async - send data asynchronously when true, default is true
     */
    public onunloadFlush(async: boolean = true) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Initialize this instance of ApplicationInsights
     * @param legacyMode - MUST always be false, it is no longer supported from v3.x onwards
     * @param logger - Optional diagnostic logger to use instead of the default.
     * @param notificationManager - Optional manager for delivery and performance notifications.
     * @returns The initialized {@link IApplicationInsights} instance
     */
    public loadAppInsights(legacyMode: boolean = false, logger?: IDiagnosticLogger, notificationManager?: INotificationManager): IApplicationInsights {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Overwrite the lazy loaded fields of global window snippet to contain the
     * actual initialized API methods
     * @param snippet - The global snippet
     */
    public updateSnippetDefinitions(snippet: Snippet) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Call any functions that were queued before the main script was loaded
     */
    public emptyQueue() {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /** Starts polling the diagnostic logger so queued SDK messages can be sent as telemetry. */
    public pollInternalLogs(): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /** Stops the diagnostic polling timer and processes any remaining log messages. */
    public stopPollingInternalLogs(): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Registers page lifecycle handlers to flush pending telemetry and back up session state before navigation.
     * @param appInsightsInstance - SDK instance whose channels and session should be saved.
     */
    public addHousekeepingBeforeUnload(appInsightsInstance: IApplicationInsights): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /** Returns the built-in sender used to buffer and transmit Application Insights telemetry. */
    public getSender(): Sender {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Unload and Tear down the SDK and any initialized plugins, after calling this the SDK will be considered
     * to be un-initialized and non-operational, re-initializing the SDK should only be attempted if the previous
     * unload call return `true` stating that all plugins reported that they also unloaded, the recommended
     * approach is to create a new instance and initialize that instance.
     * This is due to possible unexpected side effects caused by plugins not supporting unload / teardown, unable
     * to successfully remove any global references or they may just be completing the unload process asynchronously.
     * If you pass isAsync as true and do not provide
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
    public unload(isAsync?: boolean, unloadComplete?: (unloadState: ITelemetryUnloadState) => void, cbTimeout?: number): void | IPromise<ITelemetryUnloadState> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    public getPlugin<T extends IPlugin = IPlugin>(pluginIdentifier: string): ILoadedPlugin<T> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Add a new plugin to the installation
     * @param plugin - The new plugin to add
     * @param replaceExisting - should any existing plugin be replaced, default is false
     * @param doAsync - Should the add be performed asynchronously
     * @param addCb - [Optional] callback to call after the plugin has been added
     */
    public addPlugin<T extends IPlugin = ITelemetryPlugin>(plugin: T, replaceExisting?: boolean, doAsync?: boolean, addCb?: (added?: boolean) => void): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Update the configuration used and broadcast the changes to all loaded plugins
     * @param newConfig - Settings to apply to this instance.
     * @param mergeExisting - Should the new configuration merge with the existing or just replace it. Default is to merge.
     * @since 3.0.0
     */
    public updateCfg<T extends IConfiguration = IConfiguration>(newConfig: T, mergeExisting?: boolean): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Returns the unique event namespace that should be used
     */
    public evtNamespace(): string {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Add an unload handler that will be called when the SDK is being unloaded
     * @param handler - the handler
     */
    public addUnloadCb(handler: UnloadHandler): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Add an ajax listener which is called just prior to the request being sent and before the correlation headers are added, to allow you
     * to access the headers and modify the values used to generate the distributed tracing correlation headers. (added in v2.8.4)
     * @param dependencyListener - The Telemetry Initializer function
     * @returns - A IDependencyListenerHandler to enable the initializer to be removed
     */
    public addDependencyListener(dependencyListener: DependencyListenerFunction): IDependencyListenerHandler {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Add an dependency telemetry initializer callback function to allow populating additional properties or drop the request.
     * It is called after the dependency call has completed and any available performance details are available. A dependency
     * initializer is similar to the TelemetryInitializer function but it allows you to block the reporting of the dependency
     * request so that it doesn't count against the `maxAjaxCallsPerView`.
     * @param dependencyInitializer - The Dependency Telemetry Initializer function
     * @returns - A IDependencyInitializerHandler to enable the initializer to be removed
     */
    public addDependencyInitializer(dependencyInitializer: DependencyInitializerFunction): IDependencyInitializerHandler {
        return null;
    }

    /**
     * Gets the current distributed trace context for this instance if available
     */
    public getTraceCtx(): IDistributedTraceContext | null {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Sets the current distributed trace context for this instance if available
     * @param newTraceCtx - Replacement context, or `null` or `undefined` to clear the current context.
     */
    public setTraceCtx(newTraceCtx: IDistributedTraceContext | null | undefined): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Runs the handler once initialized and again when a configuration property read by the handler changes.
     * @param handler - Callback that reads the dynamic settings to observe.
     * @returns A hook whose `rm()` method stops future notifications.
     * @since 3.0.0
     */
    public onCfgChange(handler: WatcherFunction<IConfiguration>): IUnloadHook {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Start a new span with the given name and optional parent context.
     *
     * Note: This method only creates and returns the span. It does not automatically
     * set the span as the active trace context. Context management should be handled
     * separately using setTraceCtx() if needed.
     *
     * @param name - The name of the span
     * @param options - Options for creating the span (kind, attributes, startTime)
     * @param parent - Optional parent context. If not provided, uses the current active trace context
     * @returns A new span instance, or null if no trace provider is available
     * @since 3.4.0
     */
    public startSpan(name: string, options?: IOTelSpanOptions, parent?: IDistributedTraceContext): IReadableSpan | null {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Return the current active span, if no trace provider is available null will be returned
     * but when a trace provider is available a span instance will always be returned, even if
     * there is no active span (in which case a non-recording span will be returned).
     * @param createNew - Optional flag to create a non-recording span if no active span exists, defaults to true.
     * When false, returns the existing active span or null without creating a non-recording span.
     * @returns The current active span or null if no trace provider is available or if createNew is false and no active span exists
     * @since 3.4.0
     */
    public getActiveSpan(createNew?: boolean): IReadableSpan | null {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Set the current Active Span, if no trace provider is available the span will be not be set as the active span.
     * @param span - The span to set as the active span
     * @returns An ISpanScope instance that provides the current scope, the span will always be the span passed in
     * even when no trace provider is available
     * @since 3.4.0
     */
    public setActiveSpan(span: IReadableSpan): ISpanScope {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Set the trace provider for creating spans.
     * This allows different SKUs to provide their own span implementations.
     *
     * @param provider - The trace provider to use for span creation
     * @since 3.4.0
     */
    public setTraceProvider(provider: ICachedValue<ITraceProvider>): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Get the current trace provider.
     *
     * @returns The current trace provider, or null if none is set
     * @since 3.4.0
     */
    public getTraceProvider(): ITraceProvider | null {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }
}

// tslint:disable-next-line
export function _findSdkSourceFile() {
    if (_internalSdkSrc) {
        // Use the cached value
        return _internalSdkSrc;
    }

    let sdkSrc = null;
    let isModule = false;
    let cdns: string[] = [
        "://js.monitor.azure.com/",
        "://az416426.vo.msecnd.net/"
    ];

    try {
        // Try and determine whether the sdk is being loaded from the CDN
        // currentScript is only valid during initial processing
        let scrpt = (document || {} as any).currentScript;
        if (scrpt) {
            sdkSrc = scrpt.src;
        // } else {
        //     // We need to update to at least typescript 2.9 for this to work :-(
        //     // Leaving as a stub for now so after we upgrade this breadcrumb is available
        //     let meta = import.meta;
        //     sdkSrc = (meta || {}).url;
        //     isModule = true;
        }
    } catch (e) {
        // eslint-disable-next-line no-empty
    }

    if (sdkSrc) {
        try {
            let url = sdkSrc.toLowerCase();
            if (url) {
                let src = "";
                arrForEach(cdns, (value, idx) => {
                    if (strIndexOf(url, value) !== -1) {
                        src = "cdn" + (idx + 1);
                        if (strIndexOf(url, "/scripts/") === -1) {
                            if (strIndexOf(url, "/next/") !== -1) {
                                src += "-next";
                            } else if (strIndexOf(url, "/beta/") !== -1) {
                                src += "-beta";
                            }
                        }

                        _internalSdkSrc = src + (isModule ? ".mod" : "");
                        return -1;
                    }
                });
            }
        } catch (e) {
            // eslint-disable-next-line no-empty
        }

        // Cache the found value so we don't have to look it up again
        _internalSdkSrc = sdkSrc;
    }

    return _internalSdkSrc;
}
