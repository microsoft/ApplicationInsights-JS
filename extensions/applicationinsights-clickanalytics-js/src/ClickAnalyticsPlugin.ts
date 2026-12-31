/**
* @copyright Microsoft 2020
*/

import dynamicProto from "@microsoft/dynamicproto-js";
import {
    BaseTelemetryPlugin, IAppInsightsCore, IConfig, IConfigDefaults, IConfiguration, ICustomProperties, IPlugin, IProcessTelemetryContext,
    IProcessTelemetryUnloadContext, IPropertiesPlugin, ITelemetryItem, ITelemetryPluginChain, ITelemetryUnloadState,
    PropertiesPluginIdentifier, _eInternalMessageId, _throwInternal, arrForEach, cfgDfFunc, cfgDfMerge, cfgDfString, cfgDfValidate,
    createProcessTelemetryContext, dumpObj, eLoggingSeverity, getExceptionName, isNullOrUndefined, onConfigChange, throwError,
    unloadComponents
} from "@microsoft/applicationinsights-core-js";
import { PropertiesPlugin } from "@microsoft/applicationinsights-properties-js";
import { getDocument, hasDocument, objDeepFreeze, strSubstring, strTrim } from "@nevware21/ts-utils";
import {
    IAutoCaptureHandler, IClickAnalyticsConfiguration, IContentHandler, ICoreData, ICustomDataTags, IPageActionTelemetry, IValueCallback
} from "./Interfaces/Datamodel";
import {
    BehaviorEnumValidator, BehaviorMapValidator, BehaviorValueValidator, DEFAULT_AI_BLOB_ATTRIBUTE_TAG, DEFAULT_DATA_PREFIX,
    DEFAULT_DONOT_TRACK_TAG
} from "./common/Utils";
import { PageAction } from "./events/PageAction";
import { AutoCaptureHandler } from "./handlers/AutoCaptureHandler";
import { DomContentHandler } from "./handlers/DomContentHandler";

export { BehaviorMapValidator, BehaviorValueValidator, BehaviorEnumValidator }

function _dataPrefixChk(val: any) {
    return val && val.indexOf(DEFAULT_DATA_PREFIX) === 0;
}

const defaultValues: IConfigDefaults<IClickAnalyticsConfiguration> = objDeepFreeze({
    autoCapture: true,
    callback: cfgDfMerge<IValueCallback, IClickAnalyticsConfiguration>({
        pageActionPageTags: cfgDfFunc(),
        pageName: cfgDfFunc(),
        contentName: cfgDfFunc()
    }),
    pageTags: {},
    coreData: cfgDfMerge<ICoreData, IClickAnalyticsConfiguration>({
        referrerUri: hasDocument() ? getDocument().referrer : "",
        requestUri: cfgDfString(),
        pageName: cfgDfString(),
        pageType: cfgDfString()
    }),
    dataTags: cfgDfMerge<ICustomDataTags, IClickAnalyticsConfiguration>({
        useDefaultContentNameOrId: false,
        aiBlobAttributeTag: DEFAULT_AI_BLOB_ATTRIBUTE_TAG,
        customDataPrefix: cfgDfValidate(_dataPrefixChk, DEFAULT_DATA_PREFIX),
        captureAllMetaDataContent: false,
        dntDataTag: DEFAULT_DONOT_TRACK_TAG,
        metaDataPrefix: cfgDfString(),
        parentDataTag: cfgDfString()
    }),
    behaviorValidator: cfgDfFunc((key:string) => key || ""),
    defaultRightClickBhvr: cfgDfString(),
    dropInvalidEvents : false,
    urlCollectHash: false,
    urlCollectQuery: false,
    trackElementTypes: cfgDfString("A,BUTTON,AREA,INPUT"),
    trackInputTypes: cfgDfString("BUTTON,CHECKBOX,RADIO,RESET,SUBMIT")
});

/** Captures page actions from browser interactions and from calls to `trackPageAction`. */
export class ClickAnalyticsPlugin extends BaseTelemetryPlugin {
    /** Key used to look up the click analytics plugin and its `extensionConfig` settings. */
    public identifier: string = "ClickAnalyticsPlugin";
    /** Runs after the analytics plugin so page actions can use the initialized tracking APIs. */
    public priority: number = 181;
    /** SDK build version reported by this plugin. */
    public static Version = "#version#";

    /** Creates a click analytics plugin. Register it with the SDK to enable configured automatic capture. */
    constructor() {
        super();

        let _config: IClickAnalyticsConfiguration;
        let _pageAction: PageAction;
        let _autoCaptureHandler: IAutoCaptureHandler;
        let _contentHandler: IContentHandler;

        dynamicProto(ClickAnalyticsPlugin, this, (_self, _base) => {
            let _identifier = _self.identifier;
            _initDefaults();

            _self.initialize = (config: IConfiguration & IConfig, core: IAppInsightsCore, extensions: IPlugin[], pluginChain?: ITelemetryPluginChain) => {

                if (isNullOrUndefined(core)) {
                    throwError("Error initializing");
                }

                super.initialize(config, core, extensions, pluginChain);
                _populateDefaults(config);

                // Find the properties plugin.
                let _propertiesExtension:IPropertiesPlugin;
                arrForEach(extensions, extension => {
                    if (extension.identifier === PropertiesPluginIdentifier) {
                        _propertiesExtension = extension as PropertiesPlugin;
                    }
                });
                // Append Click Analytics Plugin Version to SDK version.
                if (_propertiesExtension && _propertiesExtension.context && _propertiesExtension.context.internal) {
                    let theVersion = _propertiesExtension.context.internal.sdkVersion;
                    if (theVersion) {
                        theVersion += "_ClickPlugin"+ ClickAnalyticsPlugin.Version;
                        if (theVersion.length > 64) {
                            theVersion = strTrim(strSubstring(theVersion, 0, 64));
                        }

                        _propertiesExtension.context.internal.sdkVersion = theVersion
                    }
                }
            }
        
            _self.processTelemetry = (env: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void => {
                _self.processNext(env, itemCtx);
            };
        
            _self.trackPageAction = (pageAction?: IPageActionTelemetry, customProperties?: ICustomProperties) => {
                try {
                    _pageAction.trackPageAction(pageAction, customProperties);
                } catch (e) {
                    _throwInternal(
                        _self.diagLog(),
                        eLoggingSeverity.CRITICAL,
                        _eInternalMessageId.TrackPageActionEventFailed,
                        "trackPageAction failed, page action event will not be collected: " + getExceptionName(e),
                        { exception: dumpObj(e) });
                }
            };

            _self._doTeardown = (unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState, asyncCallback?: () => void): void | boolean => {
                return unloadComponents([
                    _autoCaptureHandler,
                    _contentHandler,
                    _pageAction
                ], unloadCtx, unloadState, () => {
                    _initDefaults();
                    asyncCallback && asyncCallback();
                })
            };

            function _populateDefaults(config: IConfiguration) {
                let core = _self.core;

                _self._addHook(onConfigChange(config, (details) => {
                    let config = details.cfg;
                    let ctx = createProcessTelemetryContext(null, config, core);
                    let _config = ctx.getExtCfg(_identifier, defaultValues);

                    let logger = _self.diagLog();
                    _contentHandler = new DomContentHandler(_config, logger);
                    let metaTags = _contentHandler.getMetadata();
                    _pageAction = new PageAction(_self, _config, _contentHandler, _config.callback.pageActionPageTags, metaTags, logger);

                    // Default to DOM autoCapture handler
                    if (_autoCaptureHandler) {
                        _autoCaptureHandler._doUnload();
                    }
                    _autoCaptureHandler = new AutoCaptureHandler(_self, _config, _pageAction, logger);
                    // The previous handler (and its listeners) was unloaded above, so always re-attach when enabled
                    if (_config.autoCapture) {
                        _autoCaptureHandler.click();
                    }
                }));
            }

            function _initDefaults() {
                _config = null;
                _pageAction = null;
                _autoCaptureHandler = null;
                _contentHandler = null;
            }
        });
    }

    /**
     * Sets up page action collection and attaches click handlers when automatic capture is enabled.
     * @param config - SDK settings, including overrides for the click analytics plugin.
     * @param core - Core that owns the telemetry pipeline.
     * @param extensions - Plugins registered with the core.
     * @param pluginChain - Chain used to find the next plugin during processing.
     */
    public initialize(config: IConfiguration & IConfig, core: IAppInsightsCore, extensions: IPlugin[], pluginChain?: ITelemetryPluginChain) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Forwards the item to the next plugin in the telemetry pipeline.
     * @param env - Item received by the click analytics plugin.
     * @param itemCtx - Processing context used to continue the current chain.
     */
    public processTelemetry(env: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     * Logs a page action event.
     * @param customProperties - Additional data used to filter events and metrics. Defaults to empty.
     * @param pageAction - Action name, target and interaction details to report.
     */
    public trackPageAction(pageAction?: IPageActionTelemetry, customProperties?: ICustomProperties) {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
}
