import { AITestClass, PollingAssert } from "@microsoft/ai-test-framework";
import { Sender } from "../../../src/Sender";
import { ExceptionDataType, IOfflineListener, createOfflineListener, utlGetSessionStorageKeys, utlRemoveSessionStorage } from "@microsoft/applicationinsights-core-js";
import { EnvelopeCreator } from '../../../src/EnvelopeCreator';
import {
    Exception, CtxTagKeys, DEFAULT_BREEZE_ENDPOINT, DEFAULT_BREEZE_PATH, utlCanUseSessionStorage, utlGetSessionStorage, utlSetSessionStorage,
    ITelemetryItem, AppInsightsCore, ITelemetryPlugin, DiagnosticLogger, NotificationManager, SendRequestReason, _eInternalMessageId, safeGetLogger,
    isString, isArray, arrForEach, isBeaconsSupported, isFeatureEnabled, IXHROverride, IPayloadData,TransportType, getWindow, ActiveStatus,
    FeatureOptInMode, INotificationListener, UrlRedactionOptions, createSdkStatsNotifCbk
} from "@microsoft/applicationinsights-core-js";
import { ArraySendBuffer, SessionStorageSendBuffer } from "../../../src/SendBuffer";
import { STR_ZIP_PAYLOAD, STR_ZIP_PAYLOAD_V2 } from "../../../src/Constants";
import { isCompressionEndpoint } from "../../../src/EndpointUtils";
import { IInternalStorageItem, ISenderConfig } from "../../../src/Interfaces";
import { createAsyncResolvedPromise, createPromise } from "@nevware21/ts-async";
import { isPromiseLike, isUndefined, objDefine } from "@nevware21/ts-utils";
import { SinonSpy } from 'sinon';


const BUFFER_KEY = "AI_buffer_1";
const SENT_BUFFER_KEY = "AI_sentBuffer_1";
export class SenderTests extends AITestClass {
    private _sender: Sender;
    private _instrumentationKey = 'iKey';
    private _offline: IOfflineListener;
    private genericSpy: SinonSpy;
    private xhrOverride: IXHROverride;

    protected _getBuffer(key: string, logger: DiagnosticLogger, namePrefix?: string): IInternalStorageItem[] {
        let prefixedKey = key;
        try {
            prefixedKey = namePrefix ? namePrefix + "_" + prefixedKey : prefixedKey;
            const bufferJson = utlGetSessionStorage(logger, prefixedKey);
            if (bufferJson) {
                let buffer: IInternalStorageItem[] = JSON.parse(bufferJson);
                if (isString(buffer)) {
                    buffer = JSON.parse(buffer as any);
                }

                if (buffer && isArray(buffer)) {
                    return buffer;
                }
            }
        } catch (e) {
            QUnit.assert.ok(false, "Exception - " + e);
        }
        return [];
    }

    public testInitialize() {
        this._sender = new Sender();
        this._offline = createOfflineListener("SenderTests");
        this.xhrOverride = new AutoCompleteXhrOverride();

        // Reset the cached isBeacons supported
        isBeaconsSupported(false);
    }

    public testFinishedCleanup() {
        if (this._offline) {
            this._offline.unload();
        }

        if (this._sender && this._sender.isInitialized()) {
            this._sender.pause();
            this._sender._buffer.clear();
            this._sender.teardown();
        }
        this._sender = null;
    }

    public registerTests() {

        this.testCase({
            name: "Compression endpoint classification recognizes only supported ingestion hosts",
            test: () => {
                const firstPartyEndpoints = [
                    "https://dc.services.visualstudio.com/v2/track",
                    "HTTPS://DC.SERVICES.VISUALSTUDIO.COM:443/v2/track",
                    "https://eastus-8.in.applicationinsights.azure.com/v2/track",
                    "https://westus2.dc.applicationinsights.azure.com/v2/track",
                    "https://dc.applicationinsights.azure.cn/v2/track",
                    "https://chinaeast2.dc.applicationinsights.azure.cn:443/v2/track",
                    "https://dc.applicationinsights.us/v2/track",
                    "https://usgovvirginia.dc.applicationinsights.us/v2/track",
                    "https://dc.services.visualstudio.com/v2/track?upstream=proxy.contoso.test",
                    "https://dc.services.visualstudio.com/v2/track#proxy.contoso.test"
                ];
                const customEndpoints = [
                    "https://proxy.contoso.com/v2/track",
                    "https://eastus-8.in.applicationinsights.azure.com.evil.example/v2/track",
                    "https://applicationinsights.azure.com.evil.example/v2/track",
                    "https://dc.services.visualstudio.com:443@proxy.contoso.com/v2/track",
                    "https://eastus-8.in.applicationinsights.azure.com:443@proxy.contoso.com/v2/track",
                    "http://dc.services.visualstudio.com/v2/track",
                    "https://dc.services.visualstudio.com/not-track",
                    // Ingestion hosts that only appear after the real authority (query, fragment or backslash) must not match
                    "https://proxy.contoso.test?upstream=eastus-8.in.applicationinsights.azure.com/v2/track",
                    "https://proxy.contoso.test#eastus-8.in.applicationinsights.azure.com/v2/track",
                    "https://proxy.contoso.test\\eastus-8.in.applicationinsights.azure.com/v2/track",
                    "https://proxy.contoso.test\\.in.applicationinsights.azure.com/v2/track",
                    "https://proxy.contoso.test?x=1&h=dc.services.visualstudio.com/v2/track",
                    "https://proxy.contoso.test#dc.services.visualstudio.com/v2/track",
                    "https://dc.services.visualstudio.com\\v2\\track",
                    "https://dc.services.visualstudio.com?/v2/track",
                    "https://dc.services.visualstudio.com#/v2/track",
                    "https://dc.services.visualstudio.com"
                ];

                firstPartyEndpoints.forEach((endpoint) => {
                    QUnit.assert.equal(true, isCompressionEndpoint(endpoint), endpoint);
                });
                customEndpoints.forEach((endpoint) => {
                    QUnit.assert.equal(false, isCompressionEndpoint(endpoint), endpoint);
                });
            }
        });

        this.testCase({
            name: "Channel Config: Channel can properly take args from root config",
            test: () => {
                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, new AppInsightsCore(), []
                );

                let extConfig = this._sender._senderConfig;
                QUnit.assert.equal(123, extConfig.maxBatchInterval, 'Channel config can be set from root config (maxBatchInterval)');
                QUnit.assert.equal('https://example.com', extConfig.endpointUrl, 'Channel config can be set from root config (endpointUrl)');
                QUnit.assert.notEqual(654, extConfig.maxBatchSizeInBytes, 'Channel config does not equal root config option if extensionConfig field is also set');
                QUnit.assert.equal(456, extConfig.maxBatchSizeInBytes, 'Channel config prioritizes extensionConfig over root config');

                let offlinelistener = this._sender.getOfflineListener();
                QUnit.assert.ok(offlinelistener, "offline listener exists")
            }
        });

        this.testCase({
            name: "Channel Config: Config can be set from root dynamically",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let id = this._sender.identifier;
                let coreConfig = {
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [id]: {
                        
                        }
                    }
                }
                core.initialize(coreConfig, [this._sender]);

                // check defaults
                let defaultSenderConfig = this._sender._senderConfig;
                QUnit.assert.equal(15000, defaultSenderConfig.maxBatchInterval, "Channel default maxBatchInterval config is set");
                QUnit.assert.equal("https://dc.services.visualstudio.com/v2/track", defaultSenderConfig.endpointUrl, "Channel default endpointUrl config is set");
                QUnit.assert.equal(102400, defaultSenderConfig.maxBatchSizeInBytes, "Channel default maxBatchSizeInBytes config is set");
                QUnit.assert.equal(false, defaultSenderConfig.emitLineDelimitedJson, "Channel default emitLineDelimitedJson config is set");
                QUnit.assert.equal(false, defaultSenderConfig.disableTelemetry, "Channel default disableTelemetry config is set");
                QUnit.assert.equal(true, defaultSenderConfig.enableSessionStorageBuffer, "Channel default enableSessionStorageBuffer config is set");
                QUnit.assert.equal(false, defaultSenderConfig.isRetryDisabled, "Channel default isRetryDisabled config is set");
                QUnit.assert.equal(true, defaultSenderConfig.isBeaconApiDisabled, "Channel default isBeaconApiDisabled config is set");
                QUnit.assert.equal(false, defaultSenderConfig.disableXhr, "Channel default disableXhr config is set");
                QUnit.assert.equal(false, defaultSenderConfig.onunloadDisableFetch, "Channel default onunloadDisableFetch config is set");
                QUnit.assert.equal(false, defaultSenderConfig.onunloadDisableBeacon, "Channel default onunloadDisableBeacon config is set");
                QUnit.assert.equal(undefined, defaultSenderConfig.namePrefix, "Channel default namePrefix config is set");
                QUnit.assert.equal(100, defaultSenderConfig.samplingPercentage, "Channel default samplingPercentage config is set");
                QUnit.assert.equal(undefined, defaultSenderConfig.customHeaders, "Channel default customHeaders config is set");
                QUnit.assert.equal(undefined, defaultSenderConfig.convertUndefined, "Channel default convertUndefined config is set");
                QUnit.assert.equal(10000, defaultSenderConfig.eventsLimitInMem, "Channel default eventsLimitInMem config is set");
                QUnit.assert.equal(undefined, defaultSenderConfig.httpXHROverride, "Channel default httpXHROverride config is set");
                QUnit.assert.equal(false, defaultSenderConfig.alwaysUseXhrOverride, "Channel default alwaysUseXhrOverride config is set");
                QUnit.assert.equal(true, defaultSenderConfig.disableSendBeaconSplit, "Channel default disableSendBeaconSplit config is set");
                QUnit.assert.equal(10, defaultSenderConfig.maxRetryCnt, "Channel default maxRetryCnt config is set");
                QUnit.assert.equal(false, defaultSenderConfig.enableCompressionForCustomEndpoint,
                    "Channel default enableCompressionForCustomEndpoint config is set");

                //check dynamic config
                core.config.extensionConfig =  core.config.extensionConfig? core.config.extensionConfig : {};
                let config = {
                    maxBatchInterval: 10000,
                    maxBatchSizeInBytes: 100000,
                    endpointUrl: "https://test",
                    emitLineDelimitedJson: true,
                    disableTelemetry: true,
                    enableSessionStorageBuffer: false,
                    isRetryDisabled: true,
                    disableXhr: true,
                    samplingPercentage: 90,
                    customHeaders: [{header: "header1",value:"value1"}],
                    alwaysUseXhrOverride: true,
                    disableSendBeaconSplit: false,
                    enableCompressionForCustomEndpoint: true
                }
                core.config.extensionConfig[id] = config;
                this.clock.tick(1);
                let curSenderConfig = this._sender._senderConfig;
                QUnit.assert.equal(10000, curSenderConfig.maxBatchInterval, "Channel maxBatchInterval config is dynamically set");
                QUnit.assert.equal(100000, curSenderConfig.maxBatchSizeInBytes, "Channel maxBatchSizeInBytes config is dynamically set");
                QUnit.assert.equal("https://test", curSenderConfig.endpointUrl, "Channel endpointUrl config is dynamically set");
                QUnit.assert.equal(true, curSenderConfig.emitLineDelimitedJson, "Channel emitLineDelimitedJson config is dynamically set");
                QUnit.assert.equal(true, curSenderConfig.disableTelemetry, "Channel disableTelemetry config is dynamically set");
                QUnit.assert.equal(false, curSenderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is dynamically set");
                QUnit.assert.equal(true, curSenderConfig.isRetryDisabled, "Channel isRetryDisabled config is dynamically set");
                QUnit.assert.equal(90, curSenderConfig.samplingPercentage, "Channel samplingPercentage config is dynamically set");
                QUnit.assert.deepEqual([{header: "header1",value:"value1"}], curSenderConfig.customHeaders, "Channel customHeaders config is dynamically set");
                QUnit.assert.deepEqual(true, curSenderConfig.alwaysUseXhrOverride, "Channel alwaysUseXhrOverride config is dynamically set");
                QUnit.assert.equal(false, curSenderConfig.disableSendBeaconSplit, "Channel disableSendBeaconSplit config is dynamically set");
                QUnit.assert.equal(true, curSenderConfig.enableCompressionForCustomEndpoint,
                    "Channel enableCompressionForCustomEndpoint config is dynamically set");
                core.config.extensionConfig[this._sender.identifier].emitLineDelimitedJson = undefined;
                core.config.extensionConfig[this._sender.identifier].endpointUrl = undefined;
                this.clock.tick(1);
                QUnit.assert.equal("https://dc.services.visualstudio.com/v2/track", this._sender._senderConfig.endpointUrl, "Channel default endpointUrl config is set");
                QUnit.assert.equal(false,  this._sender._senderConfig.emitLineDelimitedJson, "Channel default emitLineDelimitedJson config is set");
            }
        });

        this.testCaseAsync({
            name: "zip test: gzip encode is working and content-encode header is set (feature opt-in)",
            stepDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            steps: [
                () => {
                    this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                    let core = new AppInsightsCore();
                   
                    let coreConfig = {
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        featureOptIn : {["zipPayload"]: {mode: 3}},
                        extensionConfig: {
                            [this._sender.identifier]: {
                                httpXHROverride: this.xhrOverride,
                                alwaysUseXhrOverride: true,
                            }
                        }
                    }
            
                    core.initialize(coreConfig, [this._sender]);
        
                    const telemetryItem: ITelemetryItem = {
                        name: 'fake item with some really long name to take up space quickly',
                        iKey: 'iKey',
                        baseType: 'some type',
                        baseData: {}
                    };
                    this._sender.processTelemetry(telemetryItem);
                    this._sender.flush();
                    this.clock.tick(10);
                }].concat(PollingAssert.createPollingAssert(() => {
                    if (this.genericSpy.called){
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(true, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should be gzip encoded");
                        QUnit.assert.equal(request.headers["Content-Encoding"], "gzip", "telemetry should be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000) as any)
            });

            this.testCaseAsync({
                name: "zip test: gzip encode is disabled (feature opt-in not set)",
                stepDelay: 10,
                useFakeTimers: true,
                useFakeServer: true,
                steps: [
                    () => {
                        this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                        let core = new AppInsightsCore();
                       
                        let coreConfig = {
                            instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                            extensionConfig: {
                                [this._sender.identifier]: {
                                    httpXHROverride: this.xhrOverride,
                                    alwaysUseXhrOverride: true,
                                }
                            }
                        }
                
                        core.initialize(coreConfig, [this._sender]);
            
                        const telemetryItem: ITelemetryItem = {
                            name: 'fake item with some really long name to take up space quickly',
                            iKey: 'iKey',
                            baseType: 'some type',
                            baseData: {}
                        };
                        this._sender.processTelemetry(telemetryItem);
                        this._sender.flush();
                        this.clock.tick(10);
                    }].concat(PollingAssert.createPollingAssert(() => {
                        if (this.genericSpy.called){
                            let request = this.genericSpy.getCall(0).args[0];
                            let gzipData = request.data;
                            QUnit.assert.ok(gzipData, "data should be set");
                            QUnit.assert.equal(false, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should not be gzip encoded");
                            QUnit.assert.ok(!("Content-Encoding" in request.headers), "telemetry should not be gzip encoded");                            return true;
                        }
                        return false;
                    }, "Wait for promise response" + new Date().toISOString(), 60, 1000) as any)
                });

        this.testCase({
            name: "zip test: gzip encode is working and content-encode header is set (feature opt-in)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();

                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    featureOptIn : {["zipPayload"]: {mode: 3}},
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called) {
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(true, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should be gzip encoded");
                        QUnit.assert.equal(request.headers["Content-Encoding"], "gzip", "telemetry should be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: gzip encode is disabled (feature opt-in not set)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();
                
                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called){
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(false, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should not be gzip encoded");
                        QUnit.assert.ok(!("Content-Encoding" in request.headers), "telemetry should not be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: gzip encode is working and content-encode header is set (feature opt-in)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();

                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    featureOptIn : {["zipPayload"]: {mode: 3}},
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called) {
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(true, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should be gzip encoded");
                        QUnit.assert.equal(request.headers["Content-Encoding"], "gzip", "telemetry should be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: gzip encode is disabled (feature opt-in not set)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();
                
                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called){
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(false, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should not be gzip encoded");
                        QUnit.assert.ok(!("Content-Encoding" in request.headers), "telemetry should not be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: gzip encode is working and content-encode header is set (feature opt-in)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();

                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    featureOptIn : {["zipPayload"]: {mode: 3}},
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called) {
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(true, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should be gzip encoded");
                        QUnit.assert.equal(request.headers["Content-Encoding"], "gzip", "telemetry should be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: gzip encode is disabled (feature opt-in not set)",
            pollDelay: 10,
            useFakeTimers: true,
            useFakeServer: true,
            test: () => {
                this.genericSpy = this.sandbox.spy(this.xhrOverride, 'sendPOST');
                let core = new AppInsightsCore();
                
                let coreConfig = {
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: this.xhrOverride,
                            alwaysUseXhrOverride: true,
                        }
                    }
                }
        
                core.initialize(coreConfig, [this._sender]);
    
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem);
                this._sender.flush();
                this.clock.tick(10);

                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    if (this.genericSpy.called){
                        let request = this.genericSpy.getCall(0).args[0];
                        let gzipData = request.data;
                        QUnit.assert.ok(gzipData, "data should be set");
                        QUnit.assert.equal(false, gzipData[0] === 0x1F && gzipData[1] === 0x8B, "telemetry should not be gzip encoded");
                        QUnit.assert.ok(!("Content-Encoding" in request.headers), "telemetry should not be gzip encoded");
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "zip test: regional and sovereign first-party endpoints are compressed",
            timeout: 10000,
            test: () => {
                const endpoints = [
                    "https://eastus-8.in.applicationinsights.azure.com/v2/track",
                    "https://dc.applicationinsights.azure.cn/v2/track",
                    "https://dc.applicationinsights.us/v2/track"
                ];
                let current = 0;
                let v2OnlyConfig = {
                    featureOptIn: {
                        [STR_ZIP_PAYLOAD_V2]: { mode: FeatureOptInMode.enable }
                    }
                };
                QUnit.assert.equal(false, isFeatureEnabled(STR_ZIP_PAYLOAD, v2OnlyConfig, false),
                    "A legacy zipPayload consumer ignores zipPayloadV2");

                return createPromise<void>((resolve, reject) => {
                    let sender = new Sender();
                    let core = new AppInsightsCore();
                    this.onDone(() => {
                        core.unload(false);
                    });
                    let override: IXHROverride = {
                        sendPOST: (payload, oncomplete) => {
                            try {
                                QUnit.assert.equal(payload.urlString, endpoints[current], "Expected endpoint is used");
                                QUnit.assert.equal(payload.headers["Content-Encoding"], "gzip", "First-party payload is gzip encoded");
                                QUnit.assert.equal((payload.data as Uint8Array)[0], 0x1F, "Payload has gzip magic byte 1");
                                QUnit.assert.equal((payload.data as Uint8Array)[1], 0x8B, "Payload has gzip magic byte 2");
                                oncomplete(200, {});
                                current++;
                                if (current === endpoints.length) {
                                    resolve();
                                } else {
                                    core.config.endpointUrl = endpoints[current];
                                    setTimeout(() => {
                                        sender.processTelemetry(this._createCompressionTelemetryItem());
                                        sender.flush();
                                    }, 10);
                                }
                            } catch (e) {
                                reject(e);
                            }
                        }
                    };

                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        endpointUrl: endpoints[current],
                        featureOptIn: { [STR_ZIP_PAYLOAD_V2]: { mode: FeatureOptInMode.enable } },
                        extensionConfig: {
                            [sender.identifier]: {
                                httpXHROverride: override,
                                alwaysUseXhrOverride: true
                            }
                        }
                    }, [sender]);
                    sender.processTelemetry(this._createCompressionTelemetryItem());
                    sender.flush();
                });
            }
        });

        this.testCase({
            name: "zip test: custom endpoints require explicit compression capability and update dynamically",
            timeout: 10000,
            test: () => {
                return createPromise<void>((resolve, reject) => {
                    let sender = new Sender();
                    let core = new AppInsightsCore();
                    this.onDone(() => {
                        core.unload(false);
                    });
                    let call = 0;
                    let override: IXHROverride = {
                        sendPOST: (payload, oncomplete) => {
                            try {
                                if (call === 0) {
                                    QUnit.assert.equal(payload.headers["Content-Encoding"], "gzip",
                                        "Default first-party endpoint is compressed");
                                } else if (call === 1) {
                                    QUnit.assert.ok(!payload.headers["Content-Encoding"],
                                        "Custom endpoint is not compressed by CDN feature mode");
                                    QUnit.assert.equal(typeof payload.data, "string", "Custom endpoint receives JSON");
                                } else if (call === 2) {
                                    QUnit.assert.equal(payload.headers["Content-Encoding"], "gzip",
                                        "Explicitly gzip-capable custom endpoint is compressed");
                                    QUnit.assert.equal((payload.data as Uint8Array)[0], 0x1F, "Payload has gzip magic byte 1");
                                    QUnit.assert.equal((payload.data as Uint8Array)[1], 0x8B, "Payload has gzip magic byte 2");
                                } else {
                                    QUnit.assert.ok(!payload.headers["Content-Encoding"],
                                        "Legacy zipPayload also respects custom endpoint gating");
                                    QUnit.assert.equal(typeof payload.data, "string", "Legacy-gated custom endpoint receives JSON");
                                }
                                oncomplete(200, {});
                                call++;
                                if (call === 4) {
                                    resolve();
                                } else {
                                    if (call === 1) {
                                        core.config.endpointUrl = "https://proxy.contoso.test/v2/track";
                                    } else if (call === 2) {
                                        core.config.extensionConfig[sender.identifier].enableCompressionForCustomEndpoint = true;
                                    } else {
                                        core.config.extensionConfig[sender.identifier].enableCompressionForCustomEndpoint = false;
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD_V2].mode = FeatureOptInMode.disable;
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD] = { mode: FeatureOptInMode.enable };
                                    }
                                    setTimeout(() => {
                                        sender.processTelemetry(this._createCompressionTelemetryItem());
                                        sender.flush();
                                    }, 10);
                                }
                            } catch (e) {
                                reject(e);
                            }
                        }
                    };

                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        endpointUrl: "https://dc.services.visualstudio.com/v2/track",
                        featureOptIn: { [STR_ZIP_PAYLOAD_V2]: { mode: FeatureOptInMode.enable } },
                        extensionConfig: {
                            [sender.identifier]: {
                                httpXHROverride: override,
                                alwaysUseXhrOverride: true
                            }
                        }
                    }, [sender]);
                    sender.processTelemetry(this._createCompressionTelemetryItem());
                    sender.flush();
                });
            }
        });

        this.testCase({
            name: "zip test: legacy feature mode dynamically controls V2 precedence",
            timeout: 10000,
            test: () => {
                const expectedCompression = [true, false, true, false, true, false];
                const expectedStates = [
                    "legacy none delegates to enabled V2",
                    "legacy disable overrides enabled V2",
                    "legacy none delegates to enabled V2 again",
                    "legacy none delegates to disabled V2",
                    "legacy enable overrides disabled V2",
                    "legacy none delegates to disabled V2 again"
                ];

                return createPromise<void>((resolve, reject) => {
                    let sender = new Sender();
                    let core = new AppInsightsCore();
                    this.onDone(() => {
                        core.unload(false);
                    });
                    let call = 0;
                    let override: IXHROverride = {
                        sendPOST: (payload, oncomplete) => {
                            try {
                                let shouldCompress = expectedCompression[call];
                                QUnit.assert.equal(payload.headers["Content-Encoding"] === "gzip", shouldCompress, expectedStates[call]);
                                if (shouldCompress) {
                                    QUnit.assert.equal((payload.data as Uint8Array)[0], 0x1F, "Payload has gzip magic byte 1");
                                    QUnit.assert.equal((payload.data as Uint8Array)[1], 0x8B, "Payload has gzip magic byte 2");
                                } else {
                                    QUnit.assert.equal(typeof payload.data, "string", "Uncompressed payload remains JSON");
                                }

                                oncomplete(200, {});
                                call++;
                                if (call === expectedCompression.length) {
                                    resolve();
                                } else {
                                    if (call === 1) {
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD].mode = FeatureOptInMode.disable;
                                    } else if (call === 2 || call === 5) {
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD].mode = FeatureOptInMode.none;
                                    } else if (call === 3) {
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD_V2].mode = FeatureOptInMode.disable;
                                    } else if (call === 4) {
                                        core.config.featureOptIn[STR_ZIP_PAYLOAD].mode = FeatureOptInMode.enable;
                                    }

                                    setTimeout(() => {
                                        sender.processTelemetry(this._createCompressionTelemetryItem());
                                        sender.flush();
                                    }, 10);
                                }
                            } catch (e) {
                                reject(e);
                            }
                        }
                    };

                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        featureOptIn: {
                            [STR_ZIP_PAYLOAD]: { mode: FeatureOptInMode.none },
                            [STR_ZIP_PAYLOAD_V2]: { mode: FeatureOptInMode.enable }
                        },
                        extensionConfig: {
                            [sender.identifier]: {
                                httpXHROverride: override,
                                alwaysUseXhrOverride: true
                            }
                        }
                    }, [sender]);
                    sender.processTelemetry(this._createCompressionTelemetryItem());
                    sender.flush();
                });
            }
        });

        this.testCase({
            name: "zip test: compressed async headers do not leak into an unload send",
            timeout: 10000,
            test: () => {
                return createPromise<void>((resolve, reject) => {
                    let sender = new Sender();
                    let core = new AppInsightsCore();
                    this.onDone(() => {
                        core.unload(false);
                    });
                    let call = 0;
                    let override: IXHROverride = {
                        sendPOST: (payload, oncomplete, sync) => {
                            try {
                                if (call === 0) {
                                    QUnit.assert.equal(payload.headers["Content-Encoding"], "gzip", "Async payload is gzip encoded");
                                    QUnit.assert.equal(false, sync, "First send is asynchronous");
                                } else {
                                    QUnit.assert.ok(!payload.headers["Content-Encoding"], "Unload payload has no gzip header");
                                    QUnit.assert.equal(typeof payload.data, "string", "Unload payload remains JSON");
                                    QUnit.assert.equal(true, sync, "Second send uses the synchronous unload transport");
                                }
                                oncomplete(200, {});
                                call++;
                                if (call === 2) {
                                    resolve();
                                } else {
                                    setTimeout(() => {
                                        sender.processTelemetry(this._createCompressionTelemetryItem());
                                        sender.onunloadFlush();
                                    }, 0);
                                }
                            } catch (e) {
                                reject(e);
                            }
                        }
                    };

                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        featureOptIn: { [STR_ZIP_PAYLOAD_V2]: { mode: FeatureOptInMode.enable } },
                        extensionConfig: {
                            [sender.identifier]: {
                                httpXHROverride: override,
                                alwaysUseXhrOverride: true
                            }
                        }
                    }, [sender]);
                    sender.processTelemetry(this._createCompressionTelemetryItem());
                    sender.flush();
                });
            }
        });

        this.testCase({
            name: "Channel Config: Endpoint Url can be set from root dynamically",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let id = this._sender.identifier;
                let coreConfig = {
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [id]: {
                        
                        }
                    },
                    endpointUrl: "test"
                }
                core.initialize(coreConfig, [this._sender]);

                let senderConfig = this._sender._senderConfig;
                QUnit.assert.equal(senderConfig.endpointUrl, "test", "Channel default endpoint url config is set from root");
              
                //check dynamic config
                core.config.endpointUrl = "test1";
                this.clock.tick(1);
                let curSenderConfig = this._sender._senderConfig;
                QUnit.assert.equal(curSenderConfig.endpointUrl,"test1", "Channel endpoint config is dynamically changed");
            }
        });

        this.testCase({
            name: "Channel Init: init with promise",
            useFakeTimers: true,
            test: () => {

                let core = new AppInsightsCore();
                let ikeyPromise = createAsyncResolvedPromise("testIkey");
                let urlPromise = createAsyncResolvedPromise("testUrl");
                let coreConfig = {
                    instrumentationKey: ikeyPromise,
                    endpointUrl: urlPromise,
                    initTimeOut: 80000,
                    extensionConfig: {}
                }
                core.initialize(coreConfig, [this._sender]);
        
                let status = core.activeStatus && core.activeStatus();
                QUnit.assert.equal(status, ActiveStatus.PENDING, "status should be set to pending");
                
                return this._asyncQueue().concat(PollingAssert.asyncTaskPollingAssert(() => {
                    let core = this._sender.core;
                    let activeStatus = core.activeStatus && core.activeStatus();
                
                    if (activeStatus === ActiveStatus.ACTIVE) {
                        QUnit.assert.equal("testIkey", core.config.instrumentationKey, "ikey should be set");
                        QUnit.assert.equal("testUrl", core.config.endpointUrl ,"endpoint shoule be set");
                        // getExtCfg only finds undefined values from core
                        let senderConfig = this._sender._senderConfig;
                        QUnit.assert.equal("testIkey", senderConfig.instrumentationKey, "sender ikey should be set");
                        QUnit.assert.equal("testUrl", senderConfig.endpointUrl ,"sender endpoint shoule be set");
                        
                        return true;
                    }
                    return false;
                }, "Wait for promise response" + new Date().toISOString(), 60, 1000));
            }
        });

        this.testCase({
            name: "Channel Config: Sender override can be handled correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let sentPayloadData: any[] = [];
                var xhrOverride: IXHROverride = {
                    sendPOST: (payload: IPayloadData, oncomplete: (status: number, headers: {[headerName: string]: string;}, response?: string) => void, sync?: boolean) => {
                        sentPayloadData.push({payload: payload, sync: sync});
                    }
                };

                let coreConfig = {
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: xhrOverride
                        }
                    }
                }
                let testBatch: IInternalStorageItem[] = [{item: "test", cnt: 0}, {item: "test1", cnt: 0}];
                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "test",
                    baseType: "some type",
                    baseData: {}
                };
                core.initialize(coreConfig, [this._sender]);

                // with always override to false
                QUnit.assert.deepEqual(xhrOverride, this._sender._senderConfig.httpXHROverride, "Channel httpXHROverride config is set");
                QUnit.assert.deepEqual(false, this._sender._senderConfig.alwaysUseXhrOverride, "Channel alwaysUseXhrOverride config is set");
                this._sender._sender(testBatch, true);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called once with always override to false");
                this._sender._sender(testBatch, false);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called once  with always override to false test1");

                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }
                this._sender.onunloadFlush();
                QUnit.assert.deepEqual(0, sentPayloadData.length, "httpXHROverride should not be called again test2");


                // with always override to true
                core.config.extensionConfig = core.config.extensionConfig || {};
                core.config.extensionConfig[this._sender.identifier].alwaysUseXhrOverride = true;
                this.clock.tick(1);
                QUnit.assert.deepEqual(true, this._sender._senderConfig.alwaysUseXhrOverride, "Channel alwaysUseXhrOverride config is set to true dynamically");
                this._sender._sender(testBatch, true);
                QUnit.assert.deepEqual(1, sentPayloadData.length, "httpXHROverride should be called with always override to true");
                let payload = sentPayloadData[0].payload;
                let sync = sentPayloadData[0].sync;
                QUnit.assert.equal(false, sync, "Channel httpXHROverride sync is called with false during send test1 (sender interface should be opposite with the sender)");
                QUnit.assert.deepEqual(testBatch, payload.oriPayload, "Channel httpXHROverride sync is called with expected original payload");
                QUnit.assert.deepEqual(this._sender._buffer.batchPayloads(testBatch),payload.data, "Channel httpXHROverride sync is called with expected batch payload");

                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }
                this._sender.onunloadFlush();
                QUnit.assert.deepEqual(2, sentPayloadData.length, "httpXHROverride should be called");
                let data = sentPayloadData[1].payload.oriPayload;
                payload = JSON.parse(data[0].item);
                QUnit.assert.deepEqual("test", payload.iKey, "httpXHROverride should send expected payload test1");
                sync = sentPayloadData[1].sync;
                QUnit.assert.equal(true, sync, "Channel httpXHROverride sync is called with true during send test2 (sender interface should be opposite with the sender)");
            }
        });

        this.testCase({
            name: "Channel Config MaxRetry Count: payload exceeds max retry count should not be sent again",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();

                let coreConfig = {
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            //httpXHROverride: xhrOverride,
                            //alwaysUseXhrOverride: true,
                            maxRetryCnt: 1
                        }
                    }
                }
                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "test",
                    baseType: "some type",
                    baseData: {}
                };
                core.initialize(coreConfig, [this._sender]);
              
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                try {
                    this._sender.processTelemetry(telemetryItem);
                    QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger).length, 1, "session storage buffer should have 1 item");
                    QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty test1");
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }
                
                // inital send, cnt = 0
                this._sender.flush(false);
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger).length, 1, "session storage sent buffer should have one event");

                let requests = this._getXhrRequests();
                QUnit.assert.deepEqual(requests.length, 1, "should have only 1 requests");
                let request = requests[0];
                this.sendJsonResponse(request, {}, 500);
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger).length, 1, "session storage buffer should have one item test2");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer should not have one event test2");
                
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger)[0].cnt, 1, "session storage buffer should have item with retry cnt 1");
                
                // retry 1, cnt = 1
                this._sender.flush(false);
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty test4");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger).length, 1, "session storage sent buffer should have one event test4");
                
                requests = this._getXhrRequests();
                QUnit.assert.deepEqual(requests.length, 2, "should have only 1 requests");
                request = requests[1];
                this.sendJsonResponse(request, {}, 500);
                // items should not be added back
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer should not have one item test5");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer should not have one event test5");
                
            }
        });

        this.testCase({
            name: "Channel Config: Invalid paylod Sender should not be sent",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let sentPayloadData: any[] = [];
                var xhrOverride: IXHROverride = {
                    sendPOST: (payload: IPayloadData, oncomplete: (status: number, headers: {[headerName: string]: string;}, response?: string) => void, sync?: boolean) => {
                        sentPayloadData.push({payload: payload, sync: sync});
                    }
                };

                let coreConfig = {
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            httpXHROverride: xhrOverride,
                            alwaysUseXhrOverride: true
                        }
                    }
                }
                let testBatch: string[] = ["test", "test1"];
           
                core.initialize(coreConfig, [this._sender]);

                QUnit.assert.deepEqual(xhrOverride, this._sender._senderConfig.httpXHROverride, "Channel httpXHROverride config is set");
                QUnit.assert.deepEqual(true, this._sender._senderConfig.alwaysUseXhrOverride, "Channel alwaysUseXhrOverride config is set");
                // case 1: payload is null
                this._sender._sender(null as any, true);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called test1");
                this._sender._sender(null as any, false);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called once sync test1");

                // case 2: payload is none array
                this._sender._sender({} as any, true);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called test2");
                this._sender._sender({} as any, false);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called once sync test2");

                // case 3: payload is an empty array
                this._sender._sender([] as any, true);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called test3");
                this._sender._sender([] as any, false);
                QUnit.assert.equal(0, sentPayloadData.length, "httpXHROverride is not called once sync test3");

                
                this._sender._sender(testBatch, true);
                QUnit.assert.equal(1, sentPayloadData.length, "httpXHROverride is called test4");
                this._sender._sender(testBatch, false);
                QUnit.assert.equal(2, sentPayloadData.length, "httpXHROverride is called once sync test4");
                
                
            }
        });

        this.testCase({
            name: "Channel Config: sessionStorage can get items from previous buffers",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13",
                    extensionConfig: {
                        [this._sender.identifier]: {
                            namePrefix: "test"
                        }
                    }
                }

                let item1: ITelemetryItem = {
                    name: "fake item1",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                let item2: ITelemetryItem = {
                    name: "fake item2",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                let item3: ITelemetryItem = {
                    name: "fake item3",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                let item4: ITelemetryItem = {
                    name: "fake item4",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                let item5: ITelemetryItem = {
                    name: "fake item5",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                let items = [item1, item2];
                let sentItems = [item3];
                let prefixItems = [item4, item5];
                //mock previous items stored in previous buffer key
                sessionStorage.setItem("AI_buffer",JSON.stringify(items));
                sessionStorage.setItem("AI_sentBuffer",JSON.stringify(sentItems));
                sessionStorage.setItem("test_AI_buffer",JSON.stringify(prefixItems));

                let keys = utlGetSessionStorageKeys();
                QUnit.assert.deepEqual(keys.length, 3, "session buffer should contain only three keys");

                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;

                core.initialize(coreConfig, [this._sender]);
                QUnit.assert.equal(true, this._sender._senderConfig.enableSessionStorageBuffer, "Channel default enableSessionStorageBuffer config is set");
                QUnit.assert.equal(true, utlCanUseSessionStorage(), "SessionStorage should be able to use");
                QUnit.assert.deepEqual(this._getBuffer("test_" + BUFFER_KEY, logger).length, 5, "session storage buffer should contain all previous events");
                QUnit.assert.deepEqual(this._getBuffer("test_" + SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                
                let previousItems = this._sender._buffer.getItems();
                
                QUnit.assert.deepEqual(previousItems.length, 5, "buffer should contain 5 previous items");
                
                keys = utlGetSessionStorageKeys();
                QUnit.assert.deepEqual(keys.length, 2, "session buffer should contain only two keys");
                QUnit.assert.ok(keys.indexOf("test_" + BUFFER_KEY) > -1, "session buffer key contain buffer key");
                QUnit.assert.ok(keys.indexOf("test_" +  SENT_BUFFER_KEY) > -1, "session buffer key contain sent buffer key");

                utlRemoveSessionStorage(logger, "test_" + BUFFER_KEY);
                utlRemoveSessionStorage(logger, "test_" + SENT_BUFFER_KEY);
                

            }
        });


        this.testCase({
            name: "Channel Config: sessionStorage change from true to false can be handled correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13",
                    extensionConfig: {
                        [this._sender.identifier]: {
                        
                        }
                    }
                }

                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");

                core.initialize(coreConfig, [this._sender]);
                QUnit.assert.equal(true, this._sender._senderConfig.enableSessionStorageBuffer, "Channel default enableSessionStorageBuffer config is set");
                QUnit.assert.equal(true, utlCanUseSessionStorage(), "SessionStorage should be able to use");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                QUnit.assert.deepEqual(this._sender._buffer.getItems(), [], "buffer is empty");
                

                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                let payload  = this._getBuffer(BUFFER_KEY, logger);
                QUnit.assert.equal(payload.length, 1, "payload length is equal to one");
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is saved to session storage");
                let sentPayload  = this._getBuffer(SENT_BUFFER_KEY, logger);
                QUnit.assert.deepEqual([], sentPayload, "sent payload is empty");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "buffer length shoule be one");

                // change enableSessionStorageBuffer
                core.config.extensionConfig =  core.config.extensionConfig? core.config.extensionConfig : {};
                core.config.extensionConfig[this._sender.identifier].enableSessionStorageBuffer = false;

                this.clock.tick(1);
                QUnit.assert.equal(false, this._sender._senderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is disabled");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "session storage buffer is transferred");
                QUnit.assert.ok(this._sender._buffer.getItems()[0].item.indexOf("some type") > 1, "in memory storage buffer is set");
                
                this.clock.tick(15000);
                QUnit.assert.equal(true, loggerSpy.calledOnce, "The send has been triggered");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "Storage Prefix Test: prefix should be added after init",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let setItemSpy = this.sandbox.spy(window.sessionStorage, "setItem");
                let storagePrefix = "storageTestPrefix"
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13ttt",
                    storagePrefix: storagePrefix,
                    extensionConfig: {
                        [this._sender.identifier]: {
                        
                        }
                    }
                }
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                core.initialize(coreConfig, [this._sender]);
                let firstCallArgs = setItemSpy.args[0]; // Arguments of the first call
                QUnit.assert.true(JSON.stringify(firstCallArgs).includes(storagePrefix));
                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "Channel Config: sessionStorage change from false to true can be handled correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13",
                    enableSessionStorageBuffer: false,
                    extensionConfig: {
                        [this._sender.identifier]: {
                        
                        }
                    }
                }

                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");
                core.initialize(coreConfig, [this._sender]);
                QUnit.assert.equal(false, this._sender._senderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is set to false");
                QUnit.assert.equal(true, utlCanUseSessionStorage(), "utlCanUseSessionStorage should return true");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                QUnit.assert.deepEqual(this._sender._buffer.getItems(), [], "buffer is empty");
      
                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }
                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "session storage in memory buffer is set");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");

                // change enableSessionStorageBuffer
                core.config.extensionConfig =  core.config.extensionConfig? core.config.extensionConfig : {};
                core.config.extensionConfig[this._sender.identifier].enableSessionStorageBuffer = true;
                this.clock.tick(1);
                QUnit.assert.equal(true, this._sender._senderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is set to true");

                let payload  = this._getBuffer(BUFFER_KEY, logger);
                QUnit.assert.equal(payload.length, 1, "payload length is equal to one");
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is saved to session storage");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "buffer length shoule be one");
                let sentPayload  = this._getBuffer(SENT_BUFFER_KEY, logger);
                QUnit.assert.deepEqual([], sentPayload, "sent payload is empty");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "Channel Config: sessionStorage prefixName change can be handled correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13",
                    extensionConfig: {
                        [this._sender.identifier]: {
                        
                        }
                    }
                }
                let prefixName = "test";
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");
                core.initialize(coreConfig, [this._sender]);
                QUnit.assert.equal(true, this._sender._senderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is set to true");
                QUnit.assert.equal(undefined, this._sender._senderConfig.namePrefix, "Channel namePrefix config is set to default");
                QUnit.assert.equal(true, utlCanUseSessionStorage(), "utlCanUseSessionStorage should return true");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger, prefixName), [], "session storage buffer with prefix is empty");
      
                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "abc",
                    baseType: "some type",
                    baseData: {}
                };

                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }
                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "session storage buffer is set");
                let payload  = this._getBuffer(BUFFER_KEY, logger);
                QUnit.assert.equal(payload.length, 1, "payload length is equal to one");
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is saved to session storage");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger, prefixName), [], "session storage buffer with prefix is empty");


                // change prefix
                core.config.extensionConfig = core.config.extensionConfig? core.config.extensionConfig : {};
                core.config.extensionConfig[this._sender.identifier].namePrefix = prefixName;
                this.clock.tick(1);
                QUnit.assert.equal(prefixName, this._sender._senderConfig.namePrefix, "Channel namePrefix config is set");

                QUnit.assert.deepEqual([], this._getBuffer(BUFFER_KEY, logger), "default buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                payload  = this._getBuffer(BUFFER_KEY, logger, prefixName);
                QUnit.assert.equal(payload.length, 1, "payload length is equal to one");
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is saved to session storage with prefix");
                QUnit.assert.equal(this._sender._buffer.getItems().length, 1, "new session storage buffer is set");
               
                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
                utlSetSessionStorage(logger, `${prefixName}_${BUFFER_KEY}`,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "Channel Config: endpoint change can be handled correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "b7170927-2d1c-44f1-acec-59f4e1751c13",
                    extensionConfig: {
                        [this._sender.identifier]: {
                        
                        }
                    }
                }

                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                core.logger = logger;
                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");

                core.initialize(coreConfig, [this._sender]);
                QUnit.assert.equal("https://dc.services.visualstudio.com/v2/track", this._sender._senderConfig.endpointUrl, "Channel default endpointUrl config is set");
                QUnit.assert.equal(true, this._sender._senderConfig.enableSessionStorageBuffer, "Channel enableSessionStorageBuffer config is set to false");
                QUnit.assert.equal(true, utlCanUseSessionStorage(), "utlCanUseSessionStorage should return true");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer is empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer is empty");
                

                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "test",
                    baseType: "some type",
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                let payload  = this._getBuffer(BUFFER_KEY, logger);
                QUnit.assert.equal(payload.length, 1, "payload length is equal to one");
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is saved to session storage");

                // change endpointUrl
                core.config.extensionConfig =  core.config.extensionConfig? core.config.extensionConfig : {};
                core.config.extensionConfig[this._sender.identifier].endpointUrl = "https://example.com";

                this.clock.tick(1);
                QUnit.assert.equal("https://example.com", this._sender._senderConfig.endpointUrl, "Channel endpointUrl config is changed");
                payload  = this._sender._buffer.getItems();
                QUnit.assert.deepEqual(payload.length, 1, "buffer is not changed");
                payload  = this._getBuffer(BUFFER_KEY, logger);
                QUnit.assert.ok(payload[0].item.indexOf("some type") > 0, "payload is not changed");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "ArraySendBuffer createNew: function createNew() can return expected array buffer",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});

                let arrBuffer = new ArraySendBuffer(logger, config);
                let arrBufferCopy= arrBuffer.createNew(logger, config, false); // set to false to make sure it is array buffer
                QUnit.assert.deepEqual(arrBufferCopy.getItems(), [], "payload should be empty");

                //let payload = [{"payload1"}, "payload2", "payload3", "payload4", "payload5", "payload6"];
                let payload = [{item: "payload1", cnt: 0}, {item: "payload2", cnt: 0}, {item: "payload3", cnt: 0}, {item: "payload4", cnt: 0}, {item: "payload5", cnt: 0}, {item: "payload6", cnt: 0} ];
                arrForEach(payload, (val) =>{
                    arrBuffer.enqueue(val);
                });
                arrBufferCopy = arrBuffer.createNew(logger, config, false);
                QUnit.assert.deepEqual(payload, arrBufferCopy.getItems(), "payload should be same");
                arrBuffer.enqueue({item:"payload", cnt: 0});
                QUnit.assert.deepEqual(arrBuffer.getItems().length, 7, "arrBuffer length");
                QUnit.assert.deepEqual(arrBufferCopy.getItems().length, 6, "copy is deep copy");
            }
        });

        this.testCase({
            name: "ArraySendBuffer Max Count: item exceeds max cnt should not be added again",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    maxRetryCnt: 1
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});

                let arrBuffer = new ArraySendBuffer(logger, config);
                QUnit.assert.deepEqual(arrBuffer.getItems(), [], "payload should be empty");
                let payload1 = {item: "payload1", cnt: 1};
                arrBuffer.enqueue(payload1);
                QUnit.assert.deepEqual(arrBuffer.getItems().length, 1, "buffer should have one item");

                let payload2 = {item: "payload2", cnt: 2};
                arrBuffer.enqueue(payload2);
                QUnit.assert.deepEqual(arrBuffer.getItems().length, 1, "payload exceeds max cnt should not be added again");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]))
            }
        });


        this.testCase({
            name: "ArraySendBuffer createNew: function createNew() can return expected sessionStorage buffer",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});

                let arrBuffer = new ArraySendBuffer(logger, config);
                let sessionBuffer =  arrBuffer.createNew(logger, config, true); // set to false to make sure it is session storage buffer
                QUnit.assert.deepEqual(sessionBuffer.getItems(), [], "payload should be empty");

                //let payload = ["payload1", "payload2", "payload3", "payload4", "payload5", "payload6"];
                let payload = [{item: "payload1", cnt: 0}, {item: "payload2", cnt: 0}, {item: "payload3", cnt: 0}, {item: "payload4", cnt: 0}, {item: "payload5", cnt: 0}, {item: "payload6", cnt: 0} ];
                arrForEach(payload, (val) =>{
                    arrBuffer.enqueue(val);
                });
                sessionBuffer = arrBuffer.createNew(logger, config, true);
                QUnit.assert.deepEqual(sessionBuffer.getItems(), payload, "payload should be same");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), payload, "session storage buffer is set");
                arrBuffer.enqueue({item: "payload", cnt: 0});
                QUnit.assert.deepEqual(arrBuffer.getItems().length, 7, "arrBuffer length");
                QUnit.assert.deepEqual(sessionBuffer.getItems().length, 6, "copy is deep copy");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "SessionStorageSendBuffer createNew: function createNew() can return expected array buffer",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                
                let sessionBuffer = new SessionStorageSendBuffer(logger, config);
                let arrBuffer = sessionBuffer.createNew(logger, config, false);
                QUnit.assert.deepEqual(arrBuffer.getItems(), [], "payload should be empty");

                //let payload = ["payload1", "payload2", "payload3", "payload4", "payload5", "payload6"];
                let payload = [{item: "payload1", cnt: 0}, {item: "payload2", cnt: 0}, {item: "payload3", cnt: 0}, {item: "payload4", cnt: 0}, {item: "payload5", cnt: 0}, {item: "payload6", cnt: 0} ];
                arrForEach(payload, (val) =>{
                    sessionBuffer.enqueue(val);
                });
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), payload, "session storage buffer is set");
                arrBuffer = sessionBuffer.createNew(logger, config, false);
                QUnit.assert.deepEqual(arrBuffer.getItems(), payload, "payload should be same");
                sessionBuffer.enqueue({item: "payload", cnt: 0});
                QUnit.assert.deepEqual(sessionBuffer.getItems().length, 1, "sessionBuffer length");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [{item: "payload", cnt: 0}], "session storage buffer is set");
                QUnit.assert.deepEqual(arrBuffer.getItems().length, 6, "copy is deep copy");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "SessionStorageSendBuffer Max Count: payload exceeds max retry cnt should not be added again",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    maxRetryCnt: 1
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                
                let sessionBuffer = new SessionStorageSendBuffer(logger, config);
                QUnit.assert.deepEqual(sessionBuffer.getItems(), [], "payload should be empty");
                let payload1 = {item: "payload1", cnt: 1};
                sessionBuffer.enqueue(payload1);
                QUnit.assert.deepEqual(sessionBuffer.getItems().length, 1, "should have only one payload");

                let payload2 = {item: "payload2", cnt: 2};
                sessionBuffer.enqueue(payload2);
                QUnit.assert.deepEqual(sessionBuffer.getItems().length, 1, "should have only one payload");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "SessionStorageSendBuffer createNew: function createNew() can return expected sessionStorage buffer with same prefix name",
            test: () => {
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000
                } as ISenderConfig;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                
                let sessionBuffer = new SessionStorageSendBuffer(logger, config);
                let sessionBufferCopy = sessionBuffer.createNew(logger, config, true);
                QUnit.assert.deepEqual(sessionBufferCopy.getItems(), [], "payload should be empty");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer should be empty");

                //let payload = ["payload1", "payload2", "payload3", "payload4", "payload5", "payload6"];
                let payload = [{item: "payload1", cnt: 0}, {item: "payload2", cnt: 0}, {item: "payload3", cnt: 0}, {item: "payload4", cnt: 0}, {item: "payload5", cnt: 0}, {item: "payload6", cnt: 0} ];
                let sentPayload = [{item: "sent1", cnt: 0}, {item: "sent2", cnt: 0}, {item: "sent3", cnt: 0}, {item: "sent4", cnt: 0} ];
                //let sentPayload = ["sent1", "sent2","sent3","sent4"];
                arrForEach(payload, (val) =>{
                    sessionBuffer.enqueue(val);
                });
                sessionBuffer.markAsSent(sentPayload);
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), payload, "session storage buffer is set");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), sentPayload, "session storage sent buffer is set");

                QUnit.assert.deepEqual(sessionBuffer.getItems(), payload, "getItems() should only return unsent items");
                sessionBufferCopy = sessionBuffer.createNew(logger, config, true);
                QUnit.assert.deepEqual(sessionBufferCopy.getItems(), payload, "payload should be same");
                QUnit.assert.deepEqual(sessionBuffer.getItems(), [], "original session storage buffer should be clear");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), payload, "session storage should not be changed");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), sentPayload, "session storage sent buffer should not be changed");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
                utlSetSessionStorage(logger, SENT_BUFFER_KEY,JSON.stringify([]));
            }
        });

        this.testCase({
            name: "SessionStorageSendBuffer createNew: function createNew() can return expected sessionStorage buffer with different prefix name",
            test: () => {
                let prefix = "prefix"
                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000
                } as ISenderConfig;
                let newConfig = {...config};
                newConfig.namePrefix = prefix;
                let logger = new DiagnosticLogger({instrumentationKey: "abc"});
                
                let sessionBuffer = new SessionStorageSendBuffer(logger, config);
                let sessionBufferCopy = sessionBuffer.createNew(logger, newConfig, true);
                QUnit.assert.deepEqual(sessionBufferCopy.getItems(), [], "payload should be empty");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "session storage buffer should be empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "session storage sent buffer should be empty");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger, prefix), [], "session storage sent buffer with prefix should be empty");

                // let payload = ["payload1", "payload2", "payload3", "payload4", "payload5", "payload6"];
                // let sentPayload = ["sent1", "sent2","sent3","sent4"];
                let payload = [{item: "payload1", cnt: 0}, {item: "payload2", cnt: 0}, {item: "payload3", cnt: 0}, {item: "payload4", cnt: 0}, {item: "payload5", cnt: 0}, {item: "payload6", cnt: 0} ];
                let sentPayload = [{item: "sent1", cnt: 0}, {item: "sent2", cnt: 0}, {item: "sent3", cnt: 0}, {item: "sent4", cnt: 0} ];
                arrForEach(payload, (val) =>{
                    sessionBuffer.enqueue(val);
                });
                sessionBuffer.markAsSent(sentPayload);
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), payload, "session storage buffer is set");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), sentPayload, "session storage sent buffer is set");

                QUnit.assert.deepEqual(sessionBuffer.getItems(), payload, "getItems() should only return unsent items");
                sessionBufferCopy =  sessionBuffer.createNew(logger, newConfig, true);
                QUnit.assert.deepEqual(sessionBufferCopy.getItems(), payload, "payload should be same");
                QUnit.assert.deepEqual(sessionBuffer.getItems(), [], "original session storage buffer should be clear");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger, prefix), payload, "new session storage buffer should be set");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger, prefix), sentPayload, "session storage sent buffer with prefix should be set");
                QUnit.assert.deepEqual(this._getBuffer(BUFFER_KEY, logger), [], "previous session storage should be clear");
                QUnit.assert.deepEqual(this._getBuffer(SENT_BUFFER_KEY, logger), [], "previous session storage sent buffer should be clear");

                utlSetSessionStorage(logger, BUFFER_KEY,JSON.stringify([]));
                utlSetSessionStorage(logger, SENT_BUFFER_KEY,JSON.stringify([]));
                utlSetSessionStorage(logger, `${prefix}_${BUFFER_KEY}`,JSON.stringify([]));
                utlSetSessionStorage(logger, `${prefix}_${SENT_BUFFER_KEY}`,JSON.stringify([]));
            }
        });

        
        this.testCase({
            name: "Channel Config: Offline Support",
            test: () => {
                this._sender.initialize(
                    {
                        instrumentationKey: "abc",
                        maxBatchInterval: 123,
                        endpointUrl: DEFAULT_BREEZE_ENDPOINT + DEFAULT_BREEZE_PATH,
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, new AppInsightsCore(), []
                );

                let event: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                let offlineSupport = this._sender.getOfflineSupport() as any;
                QUnit.assert.ok(offlineSupport.serialize, "serialize exist");
                let eventStr = offlineSupport.serialize(event);
                let expectedStr = `"iKey":"iKey","name":"Microsoft.ApplicationInsights.iKey.Event","tags":{"ai.internal.sdkVersion":"javascript:${EnvelopeCreator.Version}"},"data":{"baseType":"EventData","baseData":{"ver":2,"name":"not_specified","properties":{"baseTypeSource":"some type"},"measurements":{}}}`;
                QUnit.assert.ok(eventStr.indexOf(expectedStr) > -1, "get expected string");
                
                let testStr = `{"name":"testEvent","iKey":"o:testIkey","data":{"baseData":{}}}`;
                QUnit.assert.ok(offlineSupport.batch, "batch should exit");
                let batch = offlineSupport.batch([testStr, testStr]);
                QUnit.assert.equal(batch, `[{"name":"testEvent","iKey":"o:testIkey","data":{"baseData":{}}},{"name":"testEvent","iKey":"o:testIkey","data":{"baseData":{}}}]`, "get expected batch");

                QUnit.assert.ok(offlineSupport.shouldProcess, "should process should exit");
                QUnit.assert.equal(offlineSupport.shouldProcess(event), true, "should process");

                QUnit.assert.ok(offlineSupport.createPayload, "getOffline createPayload should exit");
                let details = offlineSupport.createPayload("test");
                QUnit.assert.equal(details.urlString, "https://dc.services.visualstudio.com/v2/track", "get expected Url");
                QUnit.assert.ok(details.headers, "should have headers");
                QUnit.assert.equal(details.headers["Sdk-Context"], "appId", "get expected headers");
                QUnit.assert.equal(details.data, "test", "should use headers");
            }
        });


        this.testCase({
            name: "Channel Config: Validate empty endpointURL falls back to the default",
            test: () => {
                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: '',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, new AppInsightsCore(), []
                );

                QUnit.assert.equal(123, this._sender._senderConfig.maxBatchInterval, 'Channel config can be set from root config (maxBatchInterval)');
                QUnit.assert.equal(DEFAULT_BREEZE_ENDPOINT + DEFAULT_BREEZE_PATH, this._sender._senderConfig.endpointUrl, 'Channel config can be set from root config (endpointUrl)');
                QUnit.assert.notEqual(654, this._sender._senderConfig.maxBatchSizeInBytes, 'Channel config does not equal root config option if extensionConfig field is also set');
                QUnit.assert.equal(456, this._sender._senderConfig.maxBatchSizeInBytes, 'Channel config prioritizes extensionConfig over root config');
            }
        });

        this.testCase({
            name: "Channel Config: Session storage can be enabled",
            test: () => {
                let setItemSpy = this.sandbox.spy(window.sessionStorage, "setItem");
                let getItemSpy = this.sandbox.spy(window.sessionStorage, "getItem");

                this._sender.initialize(
                    {
                        enableSessionStorageBuffer: true
                    }, new AppInsightsCore(), []
                );

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem, null);

                QUnit.assert.true(this._sender._buffer instanceof SessionStorageSendBuffer, 'Channel config can be set from root config (enableSessionStorageBuffer)');
                QUnit.assert.equal(false, setItemSpy.calledOnce, "The setItem has not yet been triggered");
                QUnit.assert.equal(false, getItemSpy.calledOnce, "The getItemSpy has not yet been triggered");
            }
        });

        this.testCase({
            name: "Channel Config: Session storage with buffer override is used",
            test: () => {
                let setItemSpy = this.sandbox.stub();
                let getItemSpy = this.sandbox.stub();

                this._sender.initialize(
                    {
                        enableSessionStorageBuffer: true,
                        bufferOverride: {
                            getItem: getItemSpy,
                            setItem: setItemSpy
                        }
                    }, new AppInsightsCore(), []
                );

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                this._sender.processTelemetry(telemetryItem, null);

                QUnit.assert.true(this._sender._buffer instanceof SessionStorageSendBuffer, 'Channel config can be set from root config (enableSessionStorageBuffer)');
                QUnit.assert.equal(false, setItemSpy.calledOnce, "The setItem has not yet been triggered");
                QUnit.assert.equal(false, getItemSpy.calledOnce, "The getItemSpy has not yet been triggered");
            }
        });

        this.testCase({
            name: "Channel Config: Session storage can be disabled",
            test: () => {
                this._sender.initialize(
                    {
                        enableSessionStorageBuffer: false
                    }, new AppInsightsCore(), []
                );

                QUnit.assert.true(this._sender._buffer instanceof ArraySendBuffer, 'Channel config can be set from root config (enableSessionStorageBuffer)');
            }
        });

        this.testCase({
            name: "Channel Config: Session storage ignores buffer override when disabled",
            test: () => {
                this._sender.initialize(
                    {
                        enableSessionStorageBuffer: false,
                        bufferOverride: {
                            getItem: this.sandbox.stub(),
                            setItem: this.sandbox.stub()
                        }
                    }, new AppInsightsCore(), []
                );

                QUnit.assert.true(this._sender._buffer instanceof ArraySendBuffer, 'Channel config can be set from root config (enableSessionStorageBuffer)');
            }
        });

        this.testCase({
            name: "processTelemetry can be called with optional fields undefined",
            useFakeTimers: true,
            test: () => {
                this._sender.initialize({
                    instrumentationKey: 'abc'
                }, new AppInsightsCore(), []);

                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                this.clock.tick(15000);
                QUnit.assert.equal(true, loggerSpy.calledOnce, "The send has been triggered");
            }
        })

        this.testCase({
            name: "processTelemetry process ItelemetryItem with iKey",
            useFakeTimers: true,
            test: () => {
                this._sender.initialize({
                    instrumentationKey: 'abc'
                }, new AppInsightsCore(), []);

                const loggerSpy = this.sandbox.stub(this._sender, "triggerSend");
                const expectedIkey = 'testIkey';
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: expectedIkey,
                    baseType: 'some type',
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                    let buffer = this._sender._buffer.getItems();
                    let payload = JSON.parse(buffer[buffer.length-1].item);
                    var actualIkey = payload.iKey;
                } catch(e) {
                    QUnit.assert.ok(false, "Exception - " + e);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce, "The send has not yet been triggered");
                QUnit.assert.equal(expectedIkey, actualIkey, "processTelemetry replaced ItelemetryItem Ikey");
                this.clock.tick(15000);
                QUnit.assert.equal(true, loggerSpy.calledOnce, "The send has been triggered");
            }
        })

        this.testCase({
            name: "telemetry is not send when legacy telemetry initializer returns false",
            test: () => {
                const cr = new AppInsightsCore();
                cr.logger = new DiagnosticLogger({instrumentationKey: "ikey"});
                this._sender.initialize({
                    instrumentationKey: 'abc'
                }, cr, []);

                const nextPlugin = <ITelemetryPlugin> {
                    identifier: "foo",
                    processTelemetry: (it) => {},
                    priority: 200,
                    setNextPlugin: (it) => {}
                };
                this._sender.setNextPlugin(nextPlugin);

                const processTelemetrySpy = this.sandbox.stub(nextPlugin, "processTelemetry");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {},
                    tags: [
                    ]
                };

                telemetryItem.tags["ProcessLegacy"] = [e => true, e => false, f=> true];
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.ok(!processTelemetrySpy.calledOnce);
            }
        });

        this.testCase({
            name: 'BeaconAPI is not used when isBeaconApiDisabled flag is true',
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is disabled, Beacon API is not called");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called when Beacon API is disabled");
            }
        });

        this.testCase({
            name: 'beaconSender is called when isBeaconApiDisabled flag is false',
            useFakeTimers: true,
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const cr = new AppInsightsCore();
                const sender = new Sender();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: false
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                this.clock.tick(15000);

                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called when Beacon API is enabled");
                QUnit.assert.equal(true, sendBeaconCalled, "Beacon API is enabled, Beacon API is called");
            }
        });

        
        this.testCase({
            name: 'Unload Transport Type: User provide fetch in unloadtransports, but it is disabled, so we should use beacon',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled: false,
                    disableXhr: false,
                    onunloadDisableFetch: true,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    unloadTransports: [TransportType.Fetch]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(true, sendBeaconCalled, "Beacon API should be called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(!fetchstub.called, "fetch sender is blocked");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: 'Unload Transport Type: User provide fetch in unloadtransports, we should use fetch',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled: false,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    unloadTransports: [TransportType.Fetch]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API should not be called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(fetchstub.called, "fetch sender is called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

       
        this.testCase({
            name: 'Unload Transport Type: User provide beacon in unloadtransports, we should use beacon',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled: false,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    unloadTransports: [TransportType.Beacon]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(true, sendBeaconCalled, "Beacon API should be called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(!fetchstub.called, "fetch sender is not called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: 'Transport Type: isBeaconApiDisabled is true and User provide beacon in transports, we should still block beacon',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled: true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    transports: [TransportType.Beacon]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is blocked, Beacon API should not be called");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                QUnit.assert.ok(!fetchstub.called, "fetch sender is not called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });
        this.testCase({
            name: 'Transport Type: isBeaconApiDisabled is false and User provide beacon in transports, we should pick beacon',
            useFakeTimers: true,
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });
          let config = {
                    isBeaconApiDisabled: false,
                    disableXhr: false,
                    transports: [TransportType.Beacon]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                this.clock.tick(15000);

                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called when Beacon API is enabled");
                QUnit.assert.equal(true, sendBeaconCalled, "Beacon API is enabled, Beacon API is called");
            }
        });

 

        this.testCase({
            name: 'Transport Type: disableXhr is false, and user provide xhr in transports',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    transports: [TransportType.Xhr]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is disabled, Beacon API is not called");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                QUnit.assert.ok(!fetchstub.called, "fetch sender is not called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: 'Transport Type: disableXhr is false, but user provide fetch in transports',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                let config = {
                    endpointUrl: "https//: test",
                    emitLineDelimitedJson: false,
                    maxBatchInterval: 15000,
                    maxBatchSizeInBytes: 102400,
                    disableTelemetry: false,
                    enableSessionStorageBuffer: true,
                    isRetryDisabled: false,
                    isBeaconApiDisabled:true,
                    disableXhr: false,
                    onunloadDisableFetch: false,
                    onunloadDisableBeacon: false,
                    instrumentationKey:"key",
                    namePrefix: "",
                    samplingPercentage: 100,
                    customHeaders: [{header:"header",value:"val" }],
                    convertUndefined: "",
                    eventsLimitInMem: 10000,
                    transports: [TransportType.Fetch]
                } as ISenderConfig;

                const sender = new Sender();
                const cr = new AppInsightsCore();
                var coreConfig = {
                    instrumentationKey: "",
                    extensionConfig: {[sender.identifier]: config}
                };

                cr.initialize(coreConfig, [sender]);

                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is disabled, Beacon API is not called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(fetchstub.called, "fetch sender is called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: "disableBeaconSplit is set to true,  xhr should be used to send data diretly instead of splitting payloads.",
            useFakeTimers: true,
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            disableSendBeaconSplit: true,
                            onunloadDisableFetch: true,
                            disableXhr: true
                            // to make sure beacon is used
                        }
                    }
                    
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "fake item",
                    iKey: "iKey",
                    baseType: "some type",
                    baseData: {
                        largePayload: new Array(64 + 1).join("test")
                    }
                };

                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    QUnit.assert.equal(1, buffer.getItems().length, "sender buffer should have one payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 1, "sender buffer should have one payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                this.clock.tick(5);

                QUnit.assert.equal(true, sendBeaconCalled, "Beacon API should be called");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender should be called");
                let xhrRequest =  this._getXhrRequests()[0];
                QUnit.assert.equal(false, fetchstub.called, "fetch sender is not called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(1, sentItems.length, "sent buffer should have only one payload");

                this.sendJsonResponse(xhrRequest, {}, 200);
                bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should have no payload");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();
                
            }
        });

        this.testCase({
            name: "disableBeaconSplit is set to false, xhr should not be called to send small payload.",
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            onunloadDisableFetch: true,
                            disableXhr: true,
                            disableSendBeaconSplit: false
                            // to make sure beacon is used
                        }
                    }
                    
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {}
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    QUnit.assert.equal(1, buffer.getItems().length, "sender buffer should have one payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 1, "sender buffer should have one payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(1, sendBeaconCalled, "Beacon API should be called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender should be called");
                QUnit.assert.equal(false, fetchstub.called, "fetch sender is not called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should not have one payload");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();
                
            }
        });

        this.testCase({
            name: "disableBeaconSplit is set to false, xhr should be called to send large payload.",
            useFakeTimers: true,
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    if (sendBeaconCalled == 2) {
                        return true;
                    }
                    return false;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            onunloadDisableFetch: true,
                            disableXhr: true,
                            disableSendBeaconSplit: false
                            
                            // to make sure beacon is used
                        }
                    }
                    
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {}
                };

                const telemetryItem1: ITelemetryItem = {
                    name: "item",
                    iKey: "iKey1",
                    baseType: "type",
                    baseData: {}
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.processTelemetry(telemetryItem1, null);
                    QUnit.assert.equal(2, buffer.getItems().length, "sender buffer should have one payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 2, "sender buffer should have one payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                this.clock.tick(5);

                QUnit.assert.equal(3, sendBeaconCalled, "Beacon API should be called 3 times");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender should be called");
                let xhrRequest = this._getXhrRequests()[0];
                QUnit.assert.equal(false, fetchstub.called, "fetch sender is not called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(1, sentItems.length, "sent buffer should have one payload");
                QUnit.assert.ok(sentItems[0].item.indexOf("iKey1") >= 0, "sent buffer should have ikey1 payload");

                this.sendJsonResponse(xhrRequest, {}, 200);
                bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should have no payload test1");
                sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload test1");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();
                
            }
        });

        this.testCase({
            name: "fetchKeepAliveSender should not send duplicacted events during unload.",
            useFakeTimers: true,
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                let sessionSpy = this.sandbox.spy(sessionStorage,"setItem");
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    return true;
                });
                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            disableXhr: true,
                            disableSendBeaconSplit: false
                        }
                    }
                    
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {}
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");
                QUnit.assert.equal(false, fetchstub.called, "fetch sender is not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    QUnit.assert.equal(1, buffer.getItems().length, "sender buffer should have one payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 1, "sender buffer should have one payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                this.clock.tick(5);

                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API should be not called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender should not be called");
                QUnit.assert.equal(true, fetchstub.calledOnce, "fetch sender is called once");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should have one payload test1");

                let setItemCalled = 0;
                let args = sessionSpy.args;
                let itemCount = 0;
                args.forEach((arg) => {
                    if (arg && arg[0] === SENT_BUFFER_KEY) {
                        let data = JSON.parse(arg[1]);
                        let cnt = data.length;
                        if(data && cnt) {
                            setItemCalled ++;
                            itemCount += cnt;
                        }
                    }
                });
                QUnit.assert.equal(1, setItemCalled, "sent buffer session should have be called once");
                QUnit.assert.equal(1, itemCount, "sent buffer session should have be called once with one item");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();
                
            }
        });

        this.testCase({
            name: "fetchKeepAliveSender should only trigger fetch once during unload.",
            useFakeTimers: true,
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    return true;
                });
                let fetchCalls = this.hookFetch((resolve) => {
                    setTimeout(function() {
                        resolve();
                    }, 0);
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            disableXhr: true,
                            disableSendBeaconSplit: false
                        }
                    }
                    
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {}
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");
                QUnit.assert.equal(0, fetchCalls.length, "fetch calls should not be called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    QUnit.assert.equal(1, buffer.getItems().length, "sender buffer should have one payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 1, "sender buffer should have one payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                this.clock.tick(5);

                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API should be not called");
                QUnit.assert.equal(1, fetchCalls.length, "fetch calls should be called only once");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender should not be called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should not have one payload");


                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();
                
            }
        });

        this.testCase({
            name: "Onunloadflush: send payloads with fetch.",
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                let sessionSpy = this.sandbox.spy(sessionStorage,"setItem");
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            onunloadDisableFetch: false,
                            disableXhr: true,
                            disableSendBeaconSplit: false
                            // to make sure beacon is used
                        }
                    }

                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "large item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {
                        name: "large item"

                    }
                };

                const telemetryItem1: ITelemetryItem = {
                    name: "smell item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {
                        name: "small item"

                    }
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.processTelemetry(telemetryItem1, null);
                    QUnit.assert.equal(2, buffer.getItems().length, "sender buffer should have two payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 2, "sender buffer should have two payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API should not be called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender should not be called");
                QUnit.assert.equal(true, fetchstub.called, "fetch sender is called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(0, sentItems.length, "sent buffer should have no payload left");

                let setItemCalled = 0;
                let itemCount = 0;
                let args = sessionSpy.args;
                args.forEach((arg) => {
                    if (arg && arg[0] === SENT_BUFFER_KEY) {
                        let data = JSON.parse(arg[1]);
                        let cnt = data.length;
                        if(data && cnt) {
                            setItemCalled ++;
                            itemCount += cnt;
                        }
                    }
                });
                QUnit.assert.equal(1, setItemCalled, "sent buffer session should have be called once");
                QUnit.assert.equal(2, itemCount, "sent buffer session should have be called once with two item");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();

            }
        });

        this.testCase({
            name: "Onunloadflush: send payloads with beacon.",
            test: () => {
                let window = getWindow();
                let fetchstub = this.sandbox.stub((window as any), "fetch");
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let sessionStorage = window.sessionStorage;
                QUnit.assert.ok(sessionStorage, "sessionStorage API is supported");
                sessionStorage.clear();

                let sendBeaconCalled = 0;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled += 1;
                    return false;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: "abc",
                    extensionConfig: {
                        [sender.identifier]: {
                            onunloadDisableFetch: true,
                            disableXhr: true,
                            disableSendBeaconSplit: false
                            // to make sure beacon is used
                        }
                    }

                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: "small item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {
                        name: "small item"
                    }
                };

                const telemetryItem1: ITelemetryItem = {
                    name: "large item",
                    iKey: "iKey",
                    baseType: "type",
                    baseData: {
                        name: "large item"
                    }
                };


                let buffer = sender._buffer;

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(0, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should be clear");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.processTelemetry(telemetryItem1, null);
                    QUnit.assert.equal(2, buffer.getItems().length, "sender buffer should have two payload");
                    let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                    QUnit.assert.equal(bufferItems.length, 2, "sender buffer should have two payload");
                    let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                    QUnit.assert.equal(0, sentItems.length, "sent buffer should have zero payload");
                    sender.onunloadFlush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(3, sendBeaconCalled, "Beacon API should be called");
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender should not be called");
                QUnit.assert.equal(false, fetchstub.called, "fetch sender is called");
                QUnit.assert.equal(0, buffer.getItems().length, "sender buffer should not have one payload");
                QUnit.assert.equal(0, buffer.count(), "sender buffer should not have any payload");
                let bufferItems = JSON.parse(sessionStorage.getItem(BUFFER_KEY) as any);
                QUnit.assert.equal(bufferItems.length, 0, "sender buffer should be clear payload");
                let sentItems = JSON.parse(sessionStorage.getItem(SENT_BUFFER_KEY) as any);
                QUnit.assert.equal(2, sentItems.length, "sent buffer should not have two payload");

                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
                sessionStorage.clear();

            }
        });


        this.testCase({
            name: 'FetchAPI is used when isBeaconApiDisabled flag is true and disableXhr flag is true , use fetch sender.',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true,
                    disableXhr: true
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is disabled, Beacon API is not called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(fetchstub.called, "fetch sender is called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: 'FetchAPI is used when isBeaconApiDisabled flag is true and XMLHttpRequest is not supported, use fetch sender.',
            test: () => {
                let window = getWindow();
                let fakeXMLHttpRequest = (window as any).XMLHttpRequest;
                (window as any).XMLHttpRequest = undefined;
                let fetchstub = this.sandbox.stub((window as any), "fetch");

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return false;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                QUnit.assert.ok(isBeaconsSupported(), "Beacon API is supported");
                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API was not called before");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender was not called before");

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, sendBeaconCalled, "Beacon API is disabled, Beacon API is not called");
                QUnit.assert.equal(0, this._getXhrRequests().length, "xhr sender is not called");
                QUnit.assert.ok(fetchstub.called, "fetch sender is called");
                // store it back
                (window as any).XMLHttpRequest = fakeXMLHttpRequest;
            }
        });

        this.testCase({
            name: 'Users are not allowed to add customHeaders when endpointUrl is Breeze.',
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true,
                    customHeaders: [
                        {
                            header: 'testHeader',
                            value: 'testValue'
                        }
                    ]
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                QUnit.assert.notOk(this._getXhrRequests()[0].requestHeaders.hasOwnProperty('testHeader'));
            }
        });

        this.testCase({
            name: 'Users could set the cross-origin header via request',
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                let id = this._sender.identifier;
                let coreConfig = {
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true,
                    extensionConfig: {
                        [this._sender.identifier]: {
                            corsPolicy: "cross-origin",
                        }
                    }
                }
                core.initialize(coreConfig, [this._sender]);

                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                try {
                    this._sender.processTelemetry(telemetryItem);
                    this.clock.tick(30000);
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                const CrossOriginResourcePolicyHeader: string = "X-Set-Cross-Origin-Resource-Policy";
                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                let headers = this._getXhrRequests()[0].requestHeaders;
                QUnit.assert.ok(headers.hasOwnProperty(CrossOriginResourcePolicyHeader));  
                QUnit.assert.equal(headers[CrossOriginResourcePolicyHeader], 'cross-origin');
                QUnit.assert.notOk(this._getXhrRequests()[0].requestHeaders.hasOwnProperty('testHeader'));

                // dynamic change
                core.config.extensionConfig[this._sender.identifier].corsPolicy = "same-origin";
                this.clock.tick(1);
                try {
                    this._sender.processTelemetry(telemetryItem);
                    this.clock.tick(30000);
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                headers = this._getXhrRequests()[1].requestHeaders;                
                QUnit.assert.ok(headers.hasOwnProperty(CrossOriginResourcePolicyHeader));  
                QUnit.assert.equal(headers[CrossOriginResourcePolicyHeader], 'same-origin');
                QUnit.assert.notOk(this._getXhrRequests()[1].requestHeaders.hasOwnProperty('testHeader'));

                // dynamic change to null
                core.config.extensionConfig[this._sender.identifier].corsPolicy = null;
                this.clock.tick(1);
                try {
                    this._sender.processTelemetry(telemetryItem);
                    this.clock.tick(30000);
                } catch(e) {
                    QUnit.assert.ok(false);
                }
                headers = this._getXhrRequests()[2].requestHeaders;                
                QUnit.assert.notOk(this._getXhrRequests()[2].requestHeaders.hasOwnProperty(CrossOriginResourcePolicyHeader));
            }
        });

        this.testCase({
            name: 'Users are allowed to add customHeaders when endpointUrl is not Breeze.',
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true,
                    endpointUrl: 'https://example.com',
                    customHeaders: [
                        {
                            header: 'testHeader',
                            value: 'testValue'
                        }
                    ]
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                QUnit.assert.ok(this._getXhrRequests()[0].requestHeaders.hasOwnProperty('testHeader'));
                QUnit.assert.equal(this._getXhrRequests()[0].requestHeaders.testHeader, 'testValue');
            }
        });

        this.testCase({
            name: 'Users are allowed to add customHeaders via addHeader method.',
            test: () => {
                let sendBeaconCalled = false;
                this.hookSendBeacon((url: string) => {
                    sendBeaconCalled = true;
                    return true;
                });

                const sender = new Sender();
                const cr = new AppInsightsCore();

                sender.addHeader('testHeader', 'testValue');

                sender.initialize({
                    instrumentationKey: 'abc',
                    isBeaconApiDisabled: true
                }, cr, []);
                this.onDone(() => {
                    sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                try {
                    sender.processTelemetry(telemetryItem, null);
                    sender.flush();
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(1, this._getXhrRequests().length, "xhr sender is called");
                QUnit.assert.ok(this._getXhrRequests()[0].requestHeaders.hasOwnProperty('testHeader'));
                QUnit.assert.equal(this._getXhrRequests()[0].requestHeaders.testHeader, 'testValue');
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope created for Custom Event",
            test: () => {
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        app: {
                            sesId: "d041d2e5fa834b4f9eee41ac163bf402"
                        },
                        device: {
                            deviceClass: "Browser",
                            localId: "browser"
                        },
                        os: {
                            osVer: "Windows11"
                        }
                    },
                    tags: [{"ai.internal.sdkVersion": "javascript:2.5.1"}],
                    data: {
                        "property1": "val1",
                        "measurement1": 50.0,
                        "measurement2": 1.3,
                        "property2": "val2"
                    },
                    baseData: {
                        "name": "Event Name"
                    }
                };
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, safeGetLogger(null));

                const baseData = appInsightsEnvelope.data.baseData;

                // Assert measurements
                const resultMeasurements = baseData.measurements;
                QUnit.assert.ok(resultMeasurements);
                QUnit.assert.ok(resultMeasurements["measurement1"]);
                QUnit.assert.equal(50.0, resultMeasurements["measurement1"]);
                QUnit.assert.ok(resultMeasurements["measurement2"]);
                QUnit.assert.equal(1.3, resultMeasurements["measurement2"]);

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("val1", baseData.properties["property1"]);
                QUnit.assert.equal("val2", baseData.properties["property2"]);

                // Assert Event name
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("Event Name", baseData.name);

                // Assert ver
                QUnit.assert.ok(baseData.ver);
                QUnit.assert.equal(2, baseData.ver);

                // Assert baseType added by default
                QUnit.assert.ok(appInsightsEnvelope.data.baseType);
                QUnit.assert.equal("EventData", appInsightsEnvelope.data.baseType);

                // Assert tags
                QUnit.assert.ok(appInsightsEnvelope.tags);
                QUnit.assert.equal("d041d2e5fa834b4f9eee41ac163bf402", appInsightsEnvelope.tags["ai.session.id"]);
                QUnit.assert.equal("browser", appInsightsEnvelope.tags["ai.device.id"]);
                QUnit.assert.equal("browser", appInsightsEnvelope.tags["ai.device.id"]);
                QUnit.assert.equal("Windows11", appInsightsEnvelope.tags["ai.device.osVersion"]);

                QUnit.assert.equal("Browser", appInsightsEnvelope.tags["ai.device.type"]);
                QUnit.assert.equal("javascript:2.5.1", appInsightsEnvelope.tags["ai.internal.sdkVersion"]);

                // Assert name
                QUnit.assert.ok(appInsightsEnvelope.name);
                QUnit.assert.equal("Microsoft.ApplicationInsights.iKey.Event", appInsightsEnvelope.name);

                // Assert iKey
                QUnit.assert.ok(appInsightsEnvelope.iKey);
                QUnit.assert.equal("iKey", appInsightsEnvelope.iKey);

                // Assert timestamp
                QUnit.assert.ok(appInsightsEnvelope.time);
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope use default config iKey when iKey of ItelemetryItem is empty",
            test: () => {
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    iKey: "",
                    ext: {},
                    data: { "property1": "val1"},
                    baseData: {
                        "name": "Event Name"
                    }
                };
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);

                const baseData = appInsightsEnvelope.data.baseData;

                // Assert Event name
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("Event Name", baseData.name);

                // Assert name
                QUnit.assert.ok(appInsightsEnvelope.name);
                QUnit.assert.equal("Microsoft.ApplicationInsights.iKey.Event", appInsightsEnvelope.name);

                // Assert iKey
                QUnit.assert.ok(appInsightsEnvelope.iKey);
                QUnit.assert.equal( this._instrumentationKey, appInsightsEnvelope.iKey, "default config iKey is not set");
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope  unknown type returns custom Event data type",
            test: () => {
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        "ai.session.id": "d041d2e5fa834b4f9eee41ac163bf402",
                        "ai.device.id": "browser",
                        "ai.device.type": "Browser",
                    },
                    tags: [{}],
                    data: {
                        "property1": "val1",
                        "measurement1": 50.0,
                        "measurement2": 1.3,
                        "property2": "val2"
                    },
                    baseType: "PageUnloadData",
                    baseData: {
                        id: "EADE2F09-DEBA-4B60-A222-E1D80BB8AA7F",
                        vpHeight: 1002,
                        vScrollOffset: 292
                    }
                };
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData;

                // Assert measurements
                const resultMeasurements = baseData.measurements;
                QUnit.assert.ok(resultMeasurements);
                QUnit.assert.ok(resultMeasurements["measurement1"]);
                QUnit.assert.equal(50.0, resultMeasurements["measurement1"]);
                QUnit.assert.ok(resultMeasurements["measurement2"]);
                QUnit.assert.equal(1.3, resultMeasurements["measurement2"]);
                QUnit.assert.ok(resultMeasurements["vpHeight"]);
                QUnit.assert.equal(1002, resultMeasurements["vpHeight"]);
                QUnit.assert.ok(resultMeasurements["vScrollOffset"]);
                QUnit.assert.equal(292, resultMeasurements["vScrollOffset"]);

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("val1", baseData.properties["property1"]);
                QUnit.assert.equal("val2", baseData.properties["property2"]);
                QUnit.assert.equal("EADE2F09-DEBA-4B60-A222-E1D80BB8AA7F", baseData.properties["id"]);

                // Assert Event name
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("PageUnloadData", baseData.properties['baseTypeSource']);

                // Assert ver
                QUnit.assert.ok(baseData.ver);
                QUnit.assert.equal(2, baseData.ver);

                QUnit.assert.equal(`javascript:${EnvelopeCreator.Version}`, appInsightsEnvelope.tags["ai.internal.sdkVersion"]);
            }
        })

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope create for Dependency Data",
            test: () => {
                // setup
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        "user" : {
                            "localId": "TestId",
                            "authId": "AuthenticatedId",
                            "id": "TestId"
                        }
                    },
                    tags: [{"ai.user.accountId": "TestAccountId"},
                           {"ai.location.ip": "10.22.8.2"}],
                    baseType: "RemoteDependencyData",
                    baseData: {
                        id: 'some id',
                        name: "Some name given",
                        success: true,
                        responseCode: 200,
                        duration: 123,
                        type: 'Fetch',
                        data: 'some data',
                        target: 'https://example.com/test/name?q=bar',
                        correlationContext: "cid-v1:foo"
                    },
                    data: {
                        property1: "val1",
                        property2: "val2",
                        measurement1: 50.0,
                        measurement2: 1.3
                    }

                }

                // act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const { baseData } = appInsightsEnvelope.data;

                // assert
                const resultDuration = baseData.duration;
                QUnit.assert.equal("00:00:00.123", resultDuration);

                // Assert measurements
                const resultMeasurements = baseData.measurements;
                QUnit.assert.ok(resultMeasurements);
                QUnit.assert.ok(resultMeasurements["measurement1"]);
                QUnit.assert.equal(50.0, resultMeasurements["measurement1"]);
                QUnit.assert.ok(resultMeasurements["measurement2"]);
                QUnit.assert.equal(1.3, resultMeasurements["measurement2"]);
                QUnit.assert.ok(!resultMeasurements.duration, "duration is not supposed to be treated as measurement");

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("val1", baseData.properties["property1"]);
                QUnit.assert.equal("val2", baseData.properties["property2"]);

                // Assert baseData
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("Some name given", baseData.data);
                QUnit.assert.equal("some id", baseData.id);
                QUnit.assert.equal(true, baseData.success);
                QUnit.assert.equal(200, baseData.resultCode);
                QUnit.assert.equal("Some name given", baseData.name);
                QUnit.assert.equal("example.com | cid-v1:foo", baseData.target);

                // Assert ver
                QUnit.assert.ok(baseData.ver);
                QUnit.assert.equal(2, baseData.ver);

                // Assert baseType
                QUnit.assert.ok(appInsightsEnvelope.data.baseType);
                QUnit.assert.equal("RemoteDependencyData", appInsightsEnvelope.data.baseType);

                // Assert tags
                QUnit.assert.ok(appInsightsEnvelope.tags);
                QUnit.assert.equal("TestAccountId", appInsightsEnvelope.tags["ai.user.accountId"]);
                QUnit.assert.equal("10.22.8.2", appInsightsEnvelope.tags["ai.location.ip"]);

                QUnit.assert.equal("AuthenticatedId", appInsightsEnvelope.tags["ai.user.authUserId"]);
                QUnit.assert.equal("TestId", appInsightsEnvelope.tags["ai.user.id"]);

                // Assert name
                QUnit.assert.ok(appInsightsEnvelope.name);
                QUnit.assert.equal("Microsoft.ApplicationInsights.iKey.RemoteDependency", appInsightsEnvelope.name);

                // Assert iKey
                QUnit.assert.ok(appInsightsEnvelope.iKey);
                QUnit.assert.equal("iKey", appInsightsEnvelope.iKey);

                // Assert timestamp
                QUnit.assert.ok(appInsightsEnvelope.time);
            }
        });

        this.testCase({
            name: "AppInsightsTests: Dependency envelopes honor runtime URL redaction configuration",
            useFakeTimers: true,
            test: () => {
                const core = new AppInsightsCore();
                core.initialize({
                    instrumentationKey: "00000000-0000-0000-0000-000000000001",
                    extensionConfig: {
                        [this._sender.identifier]: { enableSessionStorageBuffer: false }
                    },
                    redactUrls: false,
                    redactQueryParams: ["token"]
                }, [this._sender]);
                this.onDone(() => core.unload(false));
                const credentials = "u".repeat(300) + ":" + "p".repeat(300);
                const name = "GET https://" + credentials + "@example.com/api?sig=secret stuff&token=custom value&q=two  words";
                const modes = [false, UrlRedactionOptions.false, UrlRedactionOptions.replaceDefault,
                    UrlRedactionOptions.appendToDefault, UrlRedactionOptions.usernamePasswordOnly, UrlRedactionOptions.queryParamsOnly];
                const queries = ["sig=secret stuff&token=custom value", "sig=secret stuff&token=custom value",
                    "sig=secret stuff&token=REDACTED", "sig=REDACTED&token=REDACTED",
                    "sig=secret stuff&token=custom value", "sig=REDACTED&token=custom value"];
                for (let i = 0; i < modes.length; i++) {
                    core.config.redactUrls = modes[i];
                    core.track({
                        name: "dependency",
                        baseType: "RemoteDependencyData",
                        baseData: {
                            id: "dependency-id",
                            name,
                            target: "https://example.com/api",
                            duration: 1,
                            success: true,
                            responseCode: 200,
                            type: "Fetch"
                        }
                    });
                    const items = this._sender._buffer.getItems();
                    QUnit.assert.equal(i + 1, items.length, "Each runtime mode buffers one envelope");
                    const data = JSON.parse(items[i].item).data.baseData;
                    const userInfo = i < 2 || modes[i] === UrlRedactionOptions.queryParamsOnly ? credentials : "REDACTED:REDACTED";
                    const expected = "GET https://" + userInfo + "@example.com/api?" + queries[i] + "&q=two  words";
                    QUnit.assert.equal(expected, data.data,
                        "Serialized dependency data honors redaction mode " + modes[i]);
                    QUnit.assert.equal(expected, data.name, "Serialized dependency name honors redaction mode " + modes[i]);
                }

                core.config.redactUrls = true;
                const names = [
                    ["GET https://user:password@example.com/api?sig=secret",
                        "GET https://REDACTED:REDACTED@example.com/api?sig=REDACTED"],
                    ["GET //user:password@example.com/api?sig=secret",
                        "GET //REDACTED:REDACTED@example.com/api?sig=REDACTED"],
                    ["//alice@example.com/api?sig=secret", "//alice@example.com/api?sig=REDACTED"],
                    ["GET https://alice@example.com/api?sig=secret", "GET https://alice@example.com/api?sig=REDACTED"]
                ];
                for (let i = 0; i < names.length; i++) {
                    core.track({ name: "dependency", baseType: "RemoteDependencyData", baseData: {
                        id: "dependency-id", name: names[i][0], target: "https://example.com/api",
                        duration: 1, success: true, responseCode: 200, type: "Fetch"
                    } });
                    const items = this._sender._buffer.getItems();
                    QUnit.assert.equal(modes.length + i + 1, items.length, "Each manual dependency produces one envelope");
                    const data = JSON.parse(items[items.length - 1].item).data.baseData;
                    QUnit.assert.equal(names[i][1], data.name, "Manual dependency name is redacted before serialization");
                    QUnit.assert.equal(names[i][1], data.data, "Manual dependency data reuses the redacted command");
                    QUnit.assert.equal("example.com", data.target, "The dependency target remains the host");
                    QUnit.assert.equal(-1, JSON.stringify(data).indexOf("password"), "No password reaches the serialized dependency");
                    QUnit.assert.equal(-1, JSON.stringify(data).indexOf("secret"), "No signature reaches the serialized dependency");
                }
            }
        });

        this.testCase({
            name: "AppInsightsTests: Dependency envelopes redact fallback names without DOM URL parsing",
            test: () => {
                const url = "https://example.com/api?sig=SECRET_QUERY&token=SECRET_CUSTOM";
                const config: { redactUrls: UrlRedactionOptions; redactQueryParams: string[] } = {
                    redactUrls: true, redactQueryParams: ["token"]
                };
                const modes = [true, false, UrlRedactionOptions.replaceDefault, UrlRedactionOptions.appendToDefault];
                const queries = ["sig=REDACTED&token=SECRET_CUSTOM", "sig=SECRET_QUERY&token=SECRET_CUSTOM",
                    "sig=SECRET_QUERY&token=REDACTED", "sig=REDACTED&token=REDACTED"];
                const results: { name: string; target: string; expected: string; mode: UrlRedactionOptions }[] = [];
                const createElement = this.sandbox.stub(document, "createElement").value(undefined);
                try {
                    arrForEach(modes, (mode, i) => {
                        config.redactUrls = mode;
                        arrForEach(["", "   "], (commandName) => {
                            const inputEnvelope: ITelemetryItem = {
                                name: "dependency",
                                baseType: "RemoteDependencyData",
                                baseData: {
                                    id: "dependency-id", name: commandName, target: url,
                                    duration: 1, success: true, responseCode: 200, type: "Fetch"
                                }
                            };
                            const envelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null, undefined, config);
                            const data = envelope.data.baseData;
                            results.push({ name: data.name, target: data.target, expected: "https://example.com/api?" + queries[i], mode });
                        });
                    });
                } finally {
                    createElement.restore();
                }
                arrForEach(results, (result) => {
                    QUnit.assert.equal(result.expected, result.name,
                        "Fallback name honors redaction mode " + result.mode + " for an empty or whitespace-only command");
                    QUnit.assert.equal("example.com", result.target, "Fallback parsing still extracts the host");
                });
            }
        });

        this.testCase({
            name: "URL redaction: page-view envelopes honor runtime settings without a default second pass",
            useFakeTimers: true,
            test: () => {
                const core = new AppInsightsCore();
                core.initialize({
                    instrumentationKey: "00000000-0000-0000-0000-000000000001",
                    extensionConfig: { [this._sender.identifier]: { enableSessionStorageBuffer: false } },
                    redactUrls: false,
                    redactQueryParams: ["token"]
                }, [this._sender]);
                this.onDone(() => core.unload(false));
                this._sender.pause();
                const input = "http://alice@127.0.0.1:59368/page?sig=SECRET_SIG&token=SECRET_CUSTOM&q=two%20words";
                const modes = [false, UrlRedactionOptions.false, UrlRedactionOptions.replaceDefault,
                    UrlRedactionOptions.appendToDefault, UrlRedactionOptions.usernamePasswordOnly,
                    UrlRedactionOptions.queryParamsOnly, true];
                const expected = [input, input, input.replace("SECRET_CUSTOM", "REDACTED"),
                    input.replace(/SECRET_[A-Z_]+/g, "REDACTED"), input,
                    input.replace("SECRET_SIG", "REDACTED"), input.replace("SECRET_SIG", "REDACTED")];
                let count = 0;
                arrForEach(modes, (mode, i) => {
                    core.config.redactUrls = mode;
                    arrForEach([input, input.replace("alice@", "alice:SECRET_PASSWORD@")], (url, credentialIndex) => {
                        const redactCredentials = mode !== false && mode !== UrlRedactionOptions.false &&
                            mode !== UrlRedactionOptions.queryParamsOnly;
                        const expectedUrl = credentialIndex === 0 ? expected[i] : expected[i].replace("alice@",
                            redactCredentials ? "REDACTED:REDACTED@" : "alice:SECRET_PASSWORD@");
                        arrForEach(["PageviewData", "PageviewPerformanceData"], (baseType) => {
                            core.track({ name: "redaction", baseType, baseData: { name: "page", uri: url } });
                            const items = this._sender._buffer.getItems();
                            QUnit.assert.equal(++count, items.length, "Each page view produces one envelope");
                            const data = JSON.parse(items[items.length - 1].item).data.baseData;
                            QUnit.assert.equal(expectedUrl, data.url, baseType + " preserves the active redaction mode " + mode);
                        });
                    });
                });
            }
        });

        this.testCase({
            name: "URL redaction: request envelopes honor runtime settings without a default second pass",
            useFakeTimers: true,
            test: () => {
                const core = new AppInsightsCore();
                core.initialize({
                    instrumentationKey: "00000000-0000-0000-0000-000000000001",
                    extensionConfig: { [this._sender.identifier]: { enableSessionStorageBuffer: false } },
                    redactUrls: false,
                    redactQueryParams: ["token"]
                }, [this._sender]);
                this.onDone(() => core.unload(false));
                this._sender.pause();
                const url = "https://alice:SECRET_PASSWORD@example.com/api?sig=SECRET_SIG&token=SECRET_CUSTOM&q=two%20words";
                const redactedUser = url.replace("alice:SECRET_PASSWORD@", "REDACTED:REDACTED@");
                const modes = [false, UrlRedactionOptions.false, UrlRedactionOptions.replaceDefault,
                    UrlRedactionOptions.appendToDefault, UrlRedactionOptions.usernamePasswordOnly,
                    UrlRedactionOptions.queryParamsOnly, true];
                const expected = [url, url, redactedUser.replace("SECRET_CUSTOM", "REDACTED"),
                    redactedUser.replace(/SECRET_[A-Z_]+/g, "REDACTED"), redactedUser,
                    url.replace("SECRET_SIG", "REDACTED"), redactedUser.replace("SECRET_SIG", "REDACTED")];
                arrForEach(modes, (mode, i) => {
                    core.config.redactUrls = mode;
                    core.track({
                        name: "redaction",
                        baseType: "RequestData",
                        baseData: { id: "some id", name: "GET /api", url, success: true, responseCode: 200, duration: 123 }
                    });
                    const items = this._sender._buffer.getItems();
                    QUnit.assert.equal(i + 1, items.length, "Each request produces one envelope");
                    const data = JSON.parse(items[items.length - 1].item).data.baseData;
                    QUnit.assert.equal(expected[i], data.url, "Serialized request url honors redaction mode " + mode);
                });
            }
        });

        this.testCase({
            name: "AppInsightsTests: When name is not provided, it is obtained from hostname",
            test: () => {
                // setup
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        "user" : {
                            "localId": "TestId",
                            "authId": "AuthenticatedId",
                            "id": "TestId"
                        }
                    },
                    tags: [{"ai.user.accountId": "TestAccountId"},
                           {"ai.location.ip": "10.22.8.2"}, {"ai.internal.sdkVersion": "1234"}],
                    baseType: "RemoteDependencyData",
                    baseData: {
                        id: 'some id',
                        success: true,
                        responseCode: 200,
                        duration: 123,
                        type: 'Fetch',
                        data: 'some data',
                        target: 'https://example.com/test/name'
                    },
                    data: {
                        property1: "val1",
                        property2: "val2",
                        measurement1: 50.0,
                        measurement2: 1.3
                    }

                }

                // act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const { baseData } = appInsightsEnvelope.data;

                // Assert baseData
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("GET /test/name", baseData.name); // retrieved from target
                QUnit.assert.equal("/test/name", baseData.data);

                // Assert sdkVersion
                QUnit.assert.equal("1234", appInsightsEnvelope.tags["ai.internal.sdkVersion"])
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope created for Page View",
            test: () => {
                // setup
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        "user": {
                            "localId": "TestId",
                            "authId": "AuthenticatedId",
                            "id": "TestId"
                        },
                        "trace": {
                            "traceID": "1528B5FF-6455-4657-BE77-E6664CAC72DC",
                            "parentID": "1528B5FF-6455-4657-BE77-E6664CACEEEE"
                        }
                    },
                    tags: [{"ai.user.accountId": "TestAccountId"}],
                    baseType: "PageviewData",
                    baseData: {
                        "name": "Page View Name",
                        "uri": "https://fakeUri.com",
                        properties: {
                            "property1": "val1",
                            "property2": "val2",
                            "duration": 300000
                        },
                        measurements: {
                            "measurement1": 50.0,
                            "measurement2": 1.3,
                        }
                    },
                    data: {
                        "property3": "val3",
                        "measurement3": 1000
                    }
                };

                // Act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData;

                // Assert duration
                const resultDuration = baseData.duration;
                QUnit.assert.equal("00:05:00.000", resultDuration);

                // Assert measurements
                const resultMeasurements = baseData.measurements;
                const  props = baseData.properties;
                QUnit.assert.ok(resultMeasurements);
                QUnit.assert.ok(resultMeasurements["measurement1"]);
                QUnit.assert.equal(50.0, resultMeasurements["measurement1"]);
                QUnit.assert.ok(resultMeasurements["measurement2"]);
                QUnit.assert.equal(1.3, resultMeasurements["measurement2"]);
                QUnit.assert.ok(!resultMeasurements.duration, "duration is not supposed to be treated as property in envelope");

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("val1", baseData.properties["property1"]);
                QUnit.assert.equal("val2", baseData.properties["property2"]);

                // Assert deprecated data custom properties/measurements
                QUnit.assert.equal("val3", baseData.properties["property3"])
                QUnit.assert.equal(1000, baseData.measurements["measurement3"]);

                // Assert Page View name
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("Page View Name", baseData.name);


                // Assert ver
                QUnit.assert.ok(baseData.ver);
                QUnit.assert.equal(2, baseData.ver);

                // Assert baseType
                QUnit.assert.ok(appInsightsEnvelope.data.baseType);
                QUnit.assert.equal("PageviewData", appInsightsEnvelope.data.baseType);

                // Assert tags
                QUnit.assert.ok(appInsightsEnvelope.tags);
                QUnit.assert.equal("TestAccountId", appInsightsEnvelope.tags["ai.user.accountId"]);
                QUnit.assert.equal("AuthenticatedId", appInsightsEnvelope.tags["ai.user.authUserId"]);
                QUnit.assert.equal("TestId", appInsightsEnvelope.tags["ai.user.id"]);

                // Assert sdkVersion
                QUnit.assert.ok(EnvelopeCreator.Version)
                QUnit.assert.ok(EnvelopeCreator.Version.length > 0)
                QUnit.assert.equal(`javascript:${EnvelopeCreator.Version}`, appInsightsEnvelope.tags["ai.internal.sdkVersion"])

                // QUnit.assert.equal("d041d2e5fa834b4f9eee41ac163bf402", appInsightsEnvelope.tags["ai.session.id"]);
                // QUnit.assert.equal("browser", appInsightsEnvelope.tags["ai.device.id"]);
                // QUnit.assert.equal("Browser", appInsightsEnvelope.tags["ai.device.type"]);
                // QUnit.assert.equal("javascript:1.0.18", appInsightsEnvelope.tags["ai.internal.sdkVersion"]);

                // Assert name
                QUnit.assert.ok(appInsightsEnvelope.name);
                QUnit.assert.equal("Microsoft.ApplicationInsights.iKey.Pageview", appInsightsEnvelope.name);

                // Assert iKey
                QUnit.assert.ok(appInsightsEnvelope.iKey);
                QUnit.assert.equal("iKey", appInsightsEnvelope.iKey);

                // Assert timestamp
                QUnit.assert.ok(appInsightsEnvelope.time);


                QUnit.assert.equal("1528B5FF-6455-4657-BE77-E6664CAC72DC", appInsightsEnvelope.tags["ai.operation.id"]);
                QUnit.assert.equal("1528B5FF-6455-4657-BE77-E6664CACEEEE", appInsightsEnvelope.tags["ai.operation.parentId"])
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope created for Page View with duration in customProperties Part C",
            test: () => {
                // setup
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    ext: {
                        "user": {
                            "localId": "TestId",
                            "authId": "AuthenticatedId",
                            "id": "TestId"
                        },
                        "trace": {
                            "traceID": "1528B5FF-6455-4657-BE77-E6664CAC72DC",
                            "parentID": "1528B5FF-6455-4657-BE77-E6664CACEEEE"
                        }
                    },
                    tags: [{"ai.user.accountId": "TestAccountId"}],
                    baseType: "PageviewData",
                    baseData: {
                        "name": "Page View Name",
                        "uri": "https://fakeUri.com",
                        properties: {
                            "property1": "val1",
                            "property2": "val2",
                        },
                        measurements: {
                            "measurement1": 50.0,
                            "measurement2": 1.3,
                        }
                    },
                    data: {
                        "duration": 300000
                    }
                };

                // Act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData;

                // Assert duration
                const resultDuration = baseData.duration;
                QUnit.assert.equal("00:05:00.000", resultDuration);
            }
        });

        this.testCase({
            name: 'Envelope: custom properties are put into envelope for Exception data type',
            test: () => {
                const bd = new Exception(
                    null,
                    new Error(),
                    {"property1": "val1", "property2": "val2" },
                    {"measurement1": 50.0, "measurement2": 1.3 }
                );
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    baseType: ExceptionDataType,
                    baseData: bd,
                    data: {
                        "property3": "val3",
                        "measurement3": 3.0
                    },
                    ext: {
                        "user": {
                            "localId": "TestId",
                            "authId": "AuthenticatedId",
                            "id": "TestId"
                        }
                    },
                    tags: [{"user.accountId": "TestAccountId"}],
                };

                // Act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData; 

                QUnit.assert.equal("val3", baseData.properties["property3"], "ExceptionData: customProperties (item.data) are added to the properties of the envelope and not included in the item.data")
                QUnit.assert.equal("val1", baseData.properties["property1"], "ExceptionData: properties (item.baseData.properties) are added to telemetry envelope");
                QUnit.assert.equal(50.0, baseData.measurements["measurement1"], "ExceptionData: measurements (item.baseData.measurements) are added to telemetry envelope");

            }
        });

        this.testCase({
            name: 'Offline watcher is listening to events',
            test: () => {
                QUnit.assert.ok(this._offline.isListening(), 'Offline is listening');
                QUnit.assert.equal(true, this._offline.isOnline(), 'Offline reports online status');
            }
        });

        this.testCase({
            name: 'Offline watcher responds to offline events (window.addEventListener)',
            useFakeTimers: true,
            test: () => {
                // Setup
                const offlineEvent = new Event('offline');
                const onlineEvent = new Event('online');

                // Verify precondition
                QUnit.assert.ok(this._offline.isListening());
                QUnit.assert.ok(this._offline.isOnline());

                // Act - Go offline
                window.dispatchEvent(offlineEvent);
                this.clock.tick(1);

                // Verify offline
                QUnit.assert.ok(!this._offline.isOnline());

                // Act - Go online
                window.dispatchEvent(onlineEvent);
                this.clock.tick(1);

                // Verify online
                QUnit.assert.ok(this._offline.isOnline());
            }
        });

        this.testCase({
            name: "AppInsightsTests: AppInsights Envelope created for Page View with new web extension",
            test: () => {
                // setup
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    iKey: "iKey",
                    ext: {
                        "web": {
                            "domain": "www.bing.com",
                            "userConsent": true,
                            "screenRes": "1024x768",
                            "browser": "internet explorer",
                            "browserVer": "48.0",
                            "isManual": true,
                            "browserLang": "EN"
                        }
                    },
                    baseType: "PageviewData",
                    baseData: {
                        "name": "Page View Name",
                        "uri": "https://fakeUri.com",
                        "startTime": new Date(123),
                        properties: {
                            "property1": "val1",
                            "property2": "val2"
                        },
                        measurements: {
                            "measurement1": 50.0,
                        }
                    }
                };

                // Act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData;

                // Assert envelope
                QUnit.assert.deepEqual(appInsightsEnvelope.time, new Date(123).toISOString());

                // Assert measurements
                const resultMeasurements = baseData.measurements;
                QUnit.assert.ok(resultMeasurements);
                QUnit.assert.ok(resultMeasurements["measurement1"]);
                QUnit.assert.equal(50.0, resultMeasurements["measurement1"]);

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("val1", baseData.properties["property1"]);
                QUnit.assert.equal("val2", baseData.properties["property2"]);
                QUnit.assert.equal("true", baseData.properties["isManual"]);
                QUnit.assert.equal("1024x768", baseData.properties["screenRes"]);
                QUnit.assert.equal("true", baseData.properties["userConsent"]);
                QUnit.assert.equal("www.bing.com", baseData.properties["domain"]);

                QUnit.assert.equal("internet explorer", appInsightsEnvelope.tags[CtxTagKeys.deviceBrowser]);
                QUnit.assert.equal("48.0", appInsightsEnvelope.tags[CtxTagKeys.deviceBrowserVersion]);
                QUnit.assert.equal("EN", appInsightsEnvelope.tags[CtxTagKeys.deviceLanguage]);

                // Assert Page View name
                QUnit.assert.ok(baseData.name);
                QUnit.assert.equal("Page View Name", baseData.name);

                // Assert ver
                QUnit.assert.ok(baseData.ver);
                QUnit.assert.equal(2, baseData.ver);

                // Assert baseType
                QUnit.assert.ok(appInsightsEnvelope.data.baseType);
                QUnit.assert.equal("PageviewData", appInsightsEnvelope.data.baseType);

                // Assert name
                QUnit.assert.ok(appInsightsEnvelope.name);
                QUnit.assert.equal("Microsoft.ApplicationInsights.iKey.Pageview", appInsightsEnvelope.name);
            }
        });

        arrForEach([
            { name: "eventsSent", status: 200 },
            { name: "eventsDiscarded", status: 400 },
            { name: "eventsRetry", status: 503 }
        ], (notification) => {
            this.testCase({
                name: "Channel notifications: only extract items for " + notification.name + " listeners",
                useFakeTimers: true,
                useFakeServer: true,
                fakeServerAutoRespond: false,
                test: () => {
                    const core = new AppInsightsCore();
                    const sender = this._sender;
                    const senderConfig: Partial<ISenderConfig> = {
                        enableSessionStorageBuffer: false,
                        transports: [TransportType.Xhr]
                    };
                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        extensionConfig: { [sender.identifier]: senderConfig }
                    }, [sender]);
                    this.onDone(() => {
                        sender.pause();
                        sender._buffer.clear();
                        core.unload(false);
                    });

                    let metadataReads = 0;
                    const items: IInternalStorageItem[] = [{ item: "{}", cnt: 0 }, { item: "{}", cnt: 0 }];
                    arrForEach(items, (item, index) => {
                        // These fields are read by extraction, not by the in-memory send/retry path.
                        objDefine(item, "bT", { g: () => {
                            metadataReads++;
                            return "EventData";
                        } });
                        objDefine(item, "iN", { g: () => {
                            metadataReads++;
                            return "event" + index;
                        } });
                    });
                    const send = () => {
                        sender._buffer.clear();
                        arrForEach(items, (item) => sender._buffer.enqueue(item));
                        sender.flush();
                        this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, notification.status);
                        this.clock.tick(1);
                    };

                    send();
                    QUnit.assert.equal(metadataReads, 0, "No extraction without listeners");

                    const unrelatedListener: INotificationListener = {
                        eventsSendRequest: this.sandbox.spy(),
                        perfEvent: this.sandbox.spy(),
                        offlineEventsStored: this.sandbox.spy()
                    };
                    arrForEach(["eventsSent", "eventsDiscarded", "eventsRetry"], (name) => {
                        if (name !== notification.name) {
                            unrelatedListener[name] = this.sandbox.spy();
                        }
                    });
                    core.addNotificationListener(unrelatedListener);
                    send();
                    QUnit.assert.equal(metadataReads, 0, "Unrelated listeners do not reconstruct either item");

                    const notifySpy = this.sandbox.spy();
                    const listener: INotificationListener = {};
                    // Add the listener after the items have already been buffered.
                    sender._buffer.clear();
                    arrForEach(items, (item) => sender._buffer.enqueue(item));
                    listener[notification.name] = notifySpy;
                    core.addNotificationListener(listener);
                    sender.flush();
                    this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, notification.status);
                    QUnit.assert.equal(notifySpy.callCount, 0, "Notification remains asynchronous");
                    this.clock.tick(1);
                    QUnit.assert.equal(metadataReads, 4, "Read each item's name and baseType exactly once");
                    QUnit.assert.equal(notifySpy.callCount, 1, "New listener receives the notification");
                    QUnit.assert.deepEqual(notifySpy.firstCall.args[0], [
                        { name: "event0", baseType: "EventData" },
                        { name: "event1", baseType: "EventData" }
                    ], "Keep the minimal notification shape and original names");
                    if (notification.name === "eventsDiscarded") {
                        QUnit.assert.equal(notifySpy.firstCall.args[1], 1, "Keep NonRetryableStatus reason");
                        QUnit.assert.equal(notifySpy.firstCall.args[2], 400, "Keep discard status");
                    } else if (notification.name === "eventsRetry") {
                        QUnit.assert.equal(notifySpy.firstCall.args[1], 503, "Keep retry status");
                        QUnit.assert.equal(items[0].cnt, 3, "Retries still increment the buffered count");
                        QUnit.assert.equal(sender._buffer.count(), 2, "Retries retain both items");
                    }

                    delete listener[notification.name];
                    send();
                    QUnit.assert.equal(metadataReads, 4, "Removing the callback stops extraction immediately");
                    listener[notification.name] = notifySpy;
                    send();
                    QUnit.assert.equal(metadataReads, 8, "Restoring the callback enables extraction immediately");
                    QUnit.assert.equal(notifySpy.callCount, 2, "Restored callback receives the notification");
                    core.removeNotificationListener(listener);
                    send();
                    QUnit.assert.equal(metadataReads, 8, "Removing the listener stops extraction");
                }
            });
        });

        arrForEach([
            { status: 200, metric: "Item_Success_Count" },
            { status: 400, metric: "Item_Dropped_Count" },
            { status: 503, metric: "Item_Retry_Count" }
        ], (notification) => {
            this.testCase({
                name: "Channel notifications: sole SDK Stats listener counts status " + notification.status,
                useFakeTimers: true,
                useFakeServer: true,
                fakeServerAutoRespond: false,
                test: () => {
                    const core = new AppInsightsCore();
                    const sender = this._sender;
                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        extensionConfig: {
                            [sender.identifier]: {
                                enableSessionStorageBuffer: false,
                                transports: [TransportType.Xhr]
                            }
                        }
                    }, [sender]);
                    this.onDone(() => {
                        sender.pause();
                        sender._buffer.clear();
                        core.unload(false);
                    });

                    const statsName = "Microsoft.ApplicationInsights.000e0000e0000000a000000000000000.SdkStats";
                    const stats = createSdkStatsNotifCbk(core, "test");
                    const trackSpy = this.sandbox.spy(core, "track");
                    core.addNotificationListener(stats);
                    QUnit.assert.deepEqual(core.getNotifyMgr().listeners, [stats], "SDK Stats is the only listener");

                    const sendBatch = () => {
                        sender._buffer.clear();
                        arrForEach(["first", "second"], (name) => {
                            sender.processTelemetry({ name, baseType: "EventData", baseData: { name } });
                        });
                        sender.processTelemetry({
                            name: "trace", baseType: "MessageData", baseData: { message: "trace" }
                        });
                        sender.processTelemetry({
                            name: statsName, baseType: "MetricData", baseData: { name: "Item_Success_Count", average: 1 }
                        });
                        sender.flush();
                        this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, notification.status);
                        stats.flush();
                        QUnit.assert.equal(trackSpy.callCount, 0, "Stats are not delivered synchronously");
                        this.clock.tick(1);

                        if (notification.status === 503) {
                            QUnit.assert.equal(sender._buffer.count(), 4, "Retry retains customer and stats telemetry");
                            arrForEach(sender._buffer.getItems(), (item) => {
                                QUnit.assert.equal(item.cnt, 1, "Each buffered item is retried once");
                            });
                            sender.flush();
                            this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, 200);
                            this.clock.tick(1);
                        }
                        QUnit.assert.equal(sender._buffer.count(), 0, "Completed items leave the buffer");
                        stats.flush();
                    };

                    const assertCounts = () => {
                        const actual: { metric: string, type: string, count: number, code: string }[] = [];
                        arrForEach(trackSpy.getCalls(), (call) => {
                            const item: ITelemetryItem = call.args[0];
                            const data = item.baseData;
                            QUnit.assert.equal(item.name, statsName, "Stats preserve their self-filtering name");
                            QUnit.assert.equal(item.baseType, "MetricData", "Stats retain their telemetry shape");
                            actual.push({
                                metric: data.name,
                                type: data.properties.telemetryType,
                                count: data.average,
                                code: data.properties.dropCode || data.properties.retryCode || ""
                            });
                        });
                        const code = notification.status === 200 ? "" : "" + notification.status;
                        const expected = [
                            { metric: notification.metric, type: "CUSTOM_EVENT", count: 2, code },
                            { metric: notification.metric, type: "TRACE", count: 1, code }
                        ];
                        if (notification.status === 503) {
                            expected.unshift(
                                { metric: "Item_Success_Count", type: "CUSTOM_EVENT", count: 2, code: "" },
                                { metric: "Item_Success_Count", type: "TRACE", count: 1, code: "" }
                            );
                        }
                        QUnit.assert.deepEqual(actual, expected, "Count ordinary items exactly once and exclude stats themselves");
                        stats.flush();
                        QUnit.assert.equal(trackSpy.callCount, expected.length, "Flushing again does not duplicate counts");
                        trackSpy.resetHistory();
                    };

                    sendBatch();
                    assertCounts();

                    core.removeNotificationListener(stats);
                    sendBatch();
                    QUnit.assert.equal(trackSpy.callCount, 0, "Removed SDK Stats listener receives no counts");

                    core.config.extensionConfig[sender.identifier].enableSessionStorageBuffer = true;
                    this.clock.tick(1);
                    QUnit.assert.ok(sender._buffer instanceof SessionStorageSendBuffer, "Switch buffer configuration dynamically");
                    core.addNotificationListener(stats);
                    sendBatch();
                    assertCounts();
                }
            });
        });

        arrForEach([
            { name: "eventsSent", status: 200 },
            { name: "eventsDiscarded", status: 400 },
            { name: "eventsRetry", status: 503 }
        ], (notification) => {
            this.testCase({
                name: "Channel notifications: custom manager still receives " + notification.name,
                useFakeTimers: true,
                useFakeServer: true,
                fakeServerAutoRespond: false,
                test: () => {
                    const core = new AppInsightsCore();
                    const sender = this._sender;
                    const manager = new NotificationManager();
                    const notifySpy = this.sandbox.spy();
                    // A custom manager may observe notifications independently of its registered listeners.
                    manager[notification.name] = notifySpy;
                    manager.addNotificationListener({ perfEvent: () => {} });
                    core.initialize({
                        instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                        disableDbgExt: true,
                        extensionConfig: {
                            [sender.identifier]: {
                                enableSessionStorageBuffer: false,
                                transports: [TransportType.Xhr]
                            }
                        }
                    }, [sender], undefined, manager);
                    QUnit.assert.equal(manager.listeners.length, 1, "Only the unrelated listener is registered");
                    this.onDone(() => {
                        sender.pause();
                        sender._buffer.clear();
                        core.unload(false);
                    });
                    const checkNotification = () => {
                        sender._buffer.clear();
                        notifySpy.resetHistory();
                        sender.processTelemetry({ name: "event", baseType: "EventData", baseData: { name: "event" } });
                        sender.flush();
                        this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, notification.status);
                        QUnit.assert.equal(notifySpy.callCount, 1, "Preserve calls to a caller-supplied notification manager");
                        if (notifySpy.called) {
                            QUnit.assert.deepEqual(notifySpy.firstCall.args[0], [{ name: "event", baseType: "EventData" }]);
                        }
                    };
                    checkNotification();
                    core.config.extensionConfig[sender.identifier].enableSessionStorageBuffer = true;
                    this.clock.tick(1);
                    QUnit.assert.ok(sender._buffer instanceof SessionStorageSendBuffer, "Switch buffer configuration dynamically");
                    checkNotification();
                    manager.hasListener = undefined;
                    checkNotification();
                    manager.hasListener = () => undefined;
                    checkNotification();
                }
            });
        });

        this.testCase({
            name: "Channel notifications: retries preserve metadata and isolate listener mutations",
            useFakeTimers: true,
            useFakeServer: true,
            fakeServerAutoRespond: false,
            test: () => {
                const core = new AppInsightsCore();
                const sender = this._sender;
                const senderConfig: Partial<ISenderConfig> = {
                    enableSessionStorageBuffer: false,
                    transports: [TransportType.Xhr]
                };
                core.initialize({
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    extensionConfig: { [sender.identifier]: senderConfig }
                }, [sender]);
                this.onDone(() => {
                    sender.pause();
                    sender._buffer.clear();
                    core.unload(false);
                });

                const name = "Microsoft.ApplicationInsights.000e0000e0000000a000000000000000.SdkStats";
                const original: ITelemetryItem = {
                    name,
                    baseType: "MetricData",
                    baseData: { name: "Item_Success_Count", average: 1 }
                };
                sender.processTelemetry(original);
                const stored = sender._buffer.getItems()[0];
                original.name = "changed after buffering";
                original.baseType = "EventData";
                let retryItems: ITelemetryItem[];
                const successSpy = this.sandbox.spy();
                const stats = createSdkStatsNotifCbk(core, "test");
                core.addNotificationListener(stats);
                core.addNotificationListener({
                    eventsRetry: (events) => {
                        retryItems = events;
                        events[0].name = "changed by listener";
                        events[0].baseType = "EventData";
                        events.push({ name: "added by listener" });
                    },
                    eventsSent: successSpy
                });
                sender.flush();
                this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, 503);
                this.clock.tick(1);
                QUnit.assert.equal(stored.cnt, 1, "Item is buffered for retry");
                QUnit.assert.equal(stored.iN, name, "Listener mutation does not change the stored name");
                QUnit.assert.equal(stored.bT, "MetricData", "Listener mutation does not change the stored type");

                sender.flush();
                this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, 200);
                this.clock.tick(1);
                const sent = successSpy.firstCall.args[0];
                QUnit.assert.deepEqual(sent, [{ name, baseType: "MetricData" }], "Retry success gets original metadata");
                QUnit.assert.notStrictEqual(sent, retryItems, "Each notification has a fresh array");
                QUnit.assert.notStrictEqual(sent[0], retryItems[0], "Each notification has a fresh item");
                const trackSpy = this.sandbox.spy(core, "track");
                stats.flush();
                QUnit.assert.equal(trackSpy.callCount, 0, "SDK Stats still self-filters retry and success notifications");
            }
        });

        this.testCase({
            name: "Channel notifications: restored session items preserve partial success and legacy defaults",
            useFakeTimers: true,
            useFakeServer: true,
            fakeServerAutoRespond: false,
            test: () => {
                const core = new AppInsightsCore();
                const sender = this._sender;
                const stored: IInternalStorageItem[] = [
                    { item: "{\"event\":0}", cnt: 0, bT: "MetricData", iN: "original metric" },
                    { item: "{\"event\":1}", cnt: 0 },
                    { item: "{\"event\":2}", cnt: 1, bT: "MessageData" }
                ];
                const storage: { [key: string]: string } = {
                    [BUFFER_KEY]: JSON.stringify(stored.slice(0, 2)),
                    [SENT_BUFFER_KEY]: JSON.stringify(stored.slice(2))
                };
                const senderConfig: Partial<ISenderConfig> = {
                    bufferOverride: {
                        getItem: (logger, key) => storage[key],
                        setItem: (logger, key, value) => {
                            storage[key] = value;
                            return true;
                        }
                    },
                    transports: [TransportType.Xhr]
                };
                core.initialize({
                    instrumentationKey: "000e0000-e000-0000-a000-000000000000",
                    extensionConfig: { [sender.identifier]: senderConfig }
                }, [sender]);
                this.onDone(() => {
                    sender.pause();
                    sender._buffer.clear();
                    core.unload(false);
                });
                QUnit.assert.deepEqual(sender._buffer.getItems(), stored, "Restore current and older session items");
                const sentSpy = this.sandbox.spy();
                const discardedSpy = this.sandbox.spy();
                const retrySpy = this.sandbox.spy();
                core.addNotificationListener({
                    eventsSent: sentSpy,
                    eventsDiscarded: discardedSpy,
                    eventsRetry: retrySpy
                });
                sender.flush();
                this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {
                    itemsReceived: 3,
                    itemsAccepted: 1,
                    errors: [
                        { index: 1, statusCode: 400, message: "rejected" },
                        { index: 2, statusCode: 503, message: "retry" }
                    ]
                }, 206);
                this.clock.tick(1);
                QUnit.assert.deepEqual(sentSpy.firstCall.args[0],
                    [{ name: "original metric", baseType: "MetricData" }], "Only accepted item is sent");
                QUnit.assert.deepEqual(discardedSpy.firstCall.args[0],
                    [{ name: "EventData", baseType: "EventData" }], "Legacy item keeps the default name and type");
                QUnit.assert.equal(retrySpy.callCount, 0, "Partial success does not add new retry notifications");
                const retried = [{ item: "{\"event\":2}", cnt: 2, bT: "MessageData" }];
                QUnit.assert.deepEqual(sender._buffer.getItems(), retried, "Only retriable item remains buffered");
                QUnit.assert.deepEqual(JSON.parse(storage[BUFFER_KEY]), retried, "Persist only existing storage fields");
                QUnit.assert.deepEqual(JSON.parse(storage[SENT_BUFFER_KEY]), [], "Clear completed sent items");

                core.config.extensionConfig[sender.identifier].enableSessionStorageBuffer = false;
                core.config.extensionConfig[sender.identifier].bufferOverride = false;
                this.clock.tick(1);
                QUnit.assert.ok(sender._buffer instanceof ArraySendBuffer, "Support changing buffer type at runtime");
                QUnit.assert.deepEqual(sender._buffer.getItems(), retried, "Buffer transition preserves retry metadata");
                sender.flush();
                this.sendJsonResponse(this._getXhrRequests().slice(-1)[0], {}, 200);
                this.clock.tick(1);
                QUnit.assert.deepEqual(sentSpy.secondCall.args[0],
                    [{ name: "MessageData", baseType: "MessageData" }], "Older stored item falls back to its baseType");
            }
        });

        this.testCase({
            name: "Channel Config: Notification is sent when requests are being sent when requests exceed max batch size",
            useFakeTimers: true,
            test: () => {
                let sendNotifications = [];
                let notificationManager = new NotificationManager();
                notificationManager.addNotificationListener({
                    eventsSendRequest: (sendReason: number, isAsync?: boolean) => {
                        sendNotifications.push({
                            sendReason,
                            isAsync
                        });
                    }
                });

                let core = new AppInsightsCore();
                this.sandbox.stub(core, "getNotifyMgr").returns(notificationManager);

                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 100,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 100
                            }
                        }

                    }, core, []
                );

                const loggerSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                    this._sender.processTelemetry(telemetryItem, null);
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(true, loggerSpy.called);
                this.clock.tick(1);
                QUnit.assert.ok(sendNotifications.length === 1);
                QUnit.assert.ok(sendNotifications[0].sendReason === SendRequestReason.MaxBatchSize);
            }
        });

        this.testCase({
            name: "Channel Config: Notification is sent when requests are being sent with manual flush",
            useFakeTimers: true,
            test: () => {
                let sendNotifications = [];
                let notificationManager = new NotificationManager();
                notificationManager.addNotificationListener({
                    eventsSendRequest: (sendReason: number, isAsync?: boolean) => {
                        sendNotifications.push({
                            sendReason,
                            isAsync
                        });
                    }
                });

                let core = new AppInsightsCore();
                this.sandbox.stub(core, "getNotifyMgr").returns(notificationManager);

                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        extensionConfig: {
                        }

                    }, core, []
                );

                const loggerSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this._sender.flush();
                QUnit.assert.equal(true, loggerSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this.clock.tick(1);

                QUnit.assert.equal(1, sendNotifications.length);
                QUnit.assert.equal(SendRequestReason.ManualFlush, sendNotifications[0].sendReason);
            }
        });

        this.testCase({
            name: "IKey Validation Test",
            test: () => {
                let appInsightsCore = new AppInsightsCore();
                appInsightsCore.logger = new DiagnosticLogger();
                let messageId: _eInternalMessageId = _eInternalMessageId.InvalidInstrumentationKey;
                this._sender.initialize(
                    {
                        instrumentationKey: '1aa11111-bbbb-1ccc-8ddd-eeeeffff3333',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, appInsightsCore, []
                );

                QUnit.assert.equal(0, appInsightsCore.logger.queue.length, "POST: No messageId logged");
                this._sender.teardown();

                appInsightsCore = new AppInsightsCore();
                appInsightsCore.logger = new DiagnosticLogger();
                messageId = _eInternalMessageId.InvalidInstrumentationKey;
                this._sender.initialize(
                    {
                        instrumentationKey: '1aa11111bbbb1ccc8dddeeeeffff3333',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, appInsightsCore, []
                );

                QUnit.assert.equal(1, appInsightsCore.logger.queue.length, "POST: Correct messageId logged");
                QUnit.assert.ok(appInsightsCore.logger.queue[0].message.indexOf('Invalid Instrumentation key') !== -1, "Correct message logged");
                QUnit.assert.equal(messageId, appInsightsCore.logger.queue[0].messageId, "Correct message logged");
                this._sender.teardown();

                appInsightsCore = new AppInsightsCore();
                appInsightsCore.logger = new DiagnosticLogger();
                messageId = _eInternalMessageId.InvalidInstrumentationKey;
                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, appInsightsCore, []
                );

                QUnit.assert.equal(1, appInsightsCore.logger.queue.length, "POST: Correct messageId logged");
                QUnit.assert.ok(appInsightsCore.logger.queue[0].message.indexOf('Invalid Instrumentation key') !== -1, "Correct message logged");
                QUnit.assert.equal(messageId, appInsightsCore.logger.queue[0].messageId, "Correct message logged");
                this._sender.teardown();

                appInsightsCore = new AppInsightsCore();
                appInsightsCore.logger = new DiagnosticLogger();
                messageId = _eInternalMessageId.InvalidInstrumentationKey;
                this._sender.initialize(
                    {
                        instrumentationKey: '',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        }

                    }, appInsightsCore, []
                );

                QUnit.assert.equal(1, appInsightsCore.logger.queue.length, "POST: Correct messageId logged");
                QUnit.assert.ok(appInsightsCore.logger.queue[0].message.indexOf('Invalid Instrumentation key') !== -1, "Correct message logged");
                QUnit.assert.equal(messageId, appInsightsCore.logger.queue[0].messageId, "Correct message logged");
                this._sender.teardown();

                appInsightsCore = new AppInsightsCore();
                appInsightsCore.logger = new DiagnosticLogger();
                messageId = _eInternalMessageId.InvalidInstrumentationKey;
                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        maxBatchSizeInBytes: 654,
                        extensionConfig: {
                            [this._sender.identifier]: {
                                maxBatchSizeInBytes: 456
                            }
                        },
                        disableInstrumentationKeyValidation: true

                    }, appInsightsCore, []
                );

                QUnit.assert.equal(0, appInsightsCore.logger.queue.length, "POST: No messageId logged");
                this._sender.teardown();
            }
        });

        this.testCase({
            name: "Channel Config: convert custom dimension undefined values to customer defined value with config convertUndefined",
            test: () => {
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    iKey: "iKey",
                    data: {
                        "property1": undefined,
                        "property2": "value2"
                    },
                    baseData: {
                        "name": "Event Name"
                    }
                };
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null, "test");

                const baseData = appInsightsEnvelope.data.baseData;

                // Assert custom properties
                QUnit.assert.ok(baseData.properties);
                QUnit.assert.equal("test", baseData.properties["property1"]);
                QUnit.assert.equal("value2", baseData.properties["property2"]);
            }
        });

        this.testCase({
            name: "Channel Config: Validate pausing and resuming sending with manual flush",
            useFakeTimers: true,
            test: () => {
                let sendNotifications = [];
                let notificationManager = new NotificationManager();
                notificationManager.addNotificationListener({
                    eventsSendRequest: (sendReason: number, isAsync?: boolean) => {
                        sendNotifications.push({
                            sendReason,
                            isAsync
                        });
                    }
                });

                let core = new AppInsightsCore();
                this.sandbox.stub(core, "getNotifyMgr").returns(notificationManager);

                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        endpointUrl: 'https://example.com',
                        extensionConfig: {
                        }

                    }, core, []
                );

                const loggerSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };
                try {
                    this._sender.processTelemetry(telemetryItem, null);
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, loggerSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this._sender.pause();
                this._sender.flush();
                QUnit.assert.equal(false, loggerSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this.clock.tick(1);

                QUnit.assert.equal(0, sendNotifications.length);

                this._sender.resume();
                this._sender.flush();
                QUnit.assert.equal(true, loggerSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this.clock.tick(1);

                QUnit.assert.equal(1, sendNotifications.length);
                QUnit.assert.equal(SendRequestReason.ManualFlush, sendNotifications[0].sendReason);
            }
        });

        this.testCase({
            name: "Channel Config: Validate pausing and resuming sending when exceeding the batch size limits",
            useFakeTimers: true,
            test: () => {
                let sendNotifications = [];
                let notificationManager = new NotificationManager();
                notificationManager.addNotificationListener({
                    eventsSendRequest: (sendReason: number, isAsync?: boolean) => {
                        sendNotifications.push({
                            sendReason,
                            isAsync
                        });
                    }
                });

                let core = new AppInsightsCore();
                this.sandbox.stub(core, "getNotifyMgr").returns(notificationManager);

                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        maxBatchSizeInBytes: 4096,
                        endpointUrl: 'https://example.com',
                        extensionConfig: {
                        }

                    }, core, []
                );

                const triggerSendSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                this._sender.pause();

                // Keep sending events until the max payload size is reached
                while (!triggerSendSpy.calledOnce) {
                    try {
                        this._sender.processTelemetry(telemetryItem, null);
                    } catch(e) {
                        QUnit.assert.ok(false);
                    }
                }

                QUnit.assert.equal(true, triggerSendSpy.calledOnce);
                QUnit.assert.equal(0, sendNotifications.length);

                this.clock.tick(1);

                QUnit.assert.equal(0, sendNotifications.length);

                QUnit.assert.equal(false, triggerSendSpy.calledTwice);
                this._sender.resume();

                QUnit.assert.equal(true, triggerSendSpy.calledTwice);
                QUnit.assert.equal(0, sendNotifications.length);

                this.clock.tick(1);

                QUnit.assert.equal(1, sendNotifications.length);
                QUnit.assert.equal(SendRequestReason.MaxBatchSize, sendNotifications[0].sendReason);
            }
        });

        this.testCase({
            name: "Channel Config: Process telemetry when offline and exceeding the batch size limits",
            useFakeTimers: true,
            test: () => {
                const maxBatchSizeInBytes = 1024;
                let core = new AppInsightsCore();
                
                this._sender.initialize(
                    {
                        instrumentationKey: 'abc',
                        maxBatchInterval: 123,
                        maxBatchSizeInBytes: maxBatchSizeInBytes,
                        endpointUrl: 'https://example.com',
                        extensionConfig: {
                        }
                        
                    }, core, []
                );
                
                const triggerSendSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: 'fake item with some really long name to take up space quickly',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Act - Go offline
                const offlineEvent = new Event('offline');
                window.dispatchEvent(offlineEvent);

                // Keep sending events until the max payload size is exceeded
                while (!triggerSendSpy.called && this._sender._buffer.size() < maxBatchSizeInBytes) {
                    try {
                        this._sender.processTelemetry(telemetryItem, null);
                    } catch(e) {
                        QUnit.assert.ok(false);
                    }
                }

                QUnit.assert.equal(false, triggerSendSpy.called);

                this.clock.tick(1);

                QUnit.assert.equal(false, triggerSendSpy.called);
            }
        });

        this.testCase({
            name: "Channel Config: Process telemetry when offline and reponse code is 200",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                
                this._sender.initialize(
                    {
                        instrumentationKey: "abc",
                        endpointUrl: 'https://example.com',
                        extensionConfig: {
                            [this._sender.identifier]: {
                                namePrefix: "offline"
                            }
                        }
                        
                    }, core, []
                );
                
                const triggerSendSpy = this.sandbox.spy(this._sender, "triggerSend");
                const telemetryItem: ITelemetryItem = {
                    name: "testevent",
                    iKey: "iKey",
                    baseType: "some type",
                    baseData: {}
                };

                try {
                    this._sender.processTelemetry(telemetryItem, undefined);
                } catch(e) {
                    QUnit.assert.ok(false);
                }

                QUnit.assert.equal(false, triggerSendSpy.called, "trigger send should not be called");

                let keys = utlGetSessionStorageKeys();
                QUnit.assert.deepEqual(keys.length, 2, "session buffer should contain only two keys");
                let bufferKey = "offline_"+ BUFFER_KEY;
                let sentKey = "offline_" + SENT_BUFFER_KEY;
                QUnit.assert.ok(keys.indexOf(bufferKey) > -1, "session buffer key contain buffer key");
                QUnit.assert.ok(keys.indexOf(sentKey) > -1, "session buffer key contain sent buffer key");
                let itemsStr = sessionStorage.getItem(bufferKey) || "";
                let items =JSON.parse(itemsStr);
                QUnit.assert.equal(items.length, 1, "items should be saved");

                this._sender.flush();

                // Act - Go offline
                const offlineEvent = new Event('offline');
                window.dispatchEvent(offlineEvent);
                QUnit.assert.equal(true, triggerSendSpy.called, "trigger send should be called");
                itemsStr = sessionStorage.getItem(sentKey) || "";
                items =JSON.parse(itemsStr);
                QUnit.assert.equal(items.length, 1, "items should be saved into sent buffer");

                let requests = this._getXhrRequests();
                QUnit.assert.deepEqual(requests.length, 1, "should have only 1 requests");
                let request = requests[0];
                this.sendJsonResponse(request, {}, 200);

                itemsStr = sessionStorage.getItem(bufferKey) || "";
                items =JSON.parse(itemsStr);
                QUnit.assert.equal(items.length, 0, "items should be cleared");

                itemsStr = sessionStorage.getItem(sentKey) || "";
                items =JSON.parse(itemsStr);
                QUnit.assert.equal(items.length, 0, "sent items should be cleared");
                
            }
        });

        this.testCase({
            name: 'Envelope: operation.name is correctly truncated if required',
            test: () => {
                const excessiveName = new Array(1234).join("a"); // exceeds max of 1024

                const bd = new Exception(
                    null,
                    new Error(),
                    {"property1": "val1", "property2": "val2" },
                    {"measurement1": 50.0, "measurement2": 1.3 }
                );
                const inputEnvelope: ITelemetryItem = {
                    name: "test",
                    time: new Date("2018-06-12").toISOString(),
                    iKey: "iKey",
                    baseType: ExceptionDataType,
                    baseData: bd,
                    data: {
                        "property3": "val3",
                        "measurement3": 3.0
                    },
                    ext: {
                        "trace": {
                            "traceID": "1528B5FF-6455-4657-BE77-E6664CAC72DC",
                            "parentID": "1528B5FF-6455-4657-BE77-E6664CACEEEE",
                            "name": excessiveName
                        }
                    },
                    tags: [
                        {"user.accountId": "TestAccountId"},
                    ],
                };

                // Act
                const appInsightsEnvelope = Sender.constructEnvelope(inputEnvelope, this._instrumentationKey, null);
                const baseData = appInsightsEnvelope.data.baseData; 

                QUnit.assert.equal("val3", baseData.properties["property3"], "ExceptionData: customProperties (item.data) are added to the properties of the envelope and not included in the item.data")
                QUnit.assert.equal("val1", baseData.properties["property1"], "ExceptionData: properties (item.baseData.properties) are added to telemetry envelope");
                QUnit.assert.equal(50.0, baseData.measurements["measurement1"], "ExceptionData: measurements (item.baseData.measurements) are added to telemetry envelope");
                QUnit.assert.equal(1024, appInsightsEnvelope.tags["ai.operation.name"].length, "The ai.operation.name should have been truncated to the maximum");
            }
        });

        this.testCase({
            name: "flush method handles synchronous callback execution",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                this._sender.initialize({
                    instrumentationKey: 'abc',
                    endpointUrl: 'https://example.com',
                    isBeaconApiDisabled: true
                }, core, []);
                this.onDone(() => {
                    this._sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'test item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Add some telemetry to flush
                this._sender.processTelemetry(telemetryItem);

                // Test sync flush with callback
                let callbackCalled = false;
                let callbackResult: boolean;
                const result = this._sender.flush(false, (success) => {
                    callbackCalled = true;
                    callbackResult = success;
                });

                QUnit.assert.equal(typeof result, 'boolean', "flush should return boolean when callback provided");
                QUnit.assert.equal(result, true, "flush should return true when callback will be called");
                QUnit.assert.equal(callbackCalled, true, "callback should be called synchronously");
                QUnit.assert.equal(callbackResult, true, "callback should receive success=true");
            }
        });

        this.testCase({
            name: "flush method handles asynchronous callback execution without callback",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                this._sender.initialize({
                    instrumentationKey: 'abc',
                    endpointUrl: 'https://example.com',
                    isBeaconApiDisabled: true
                }, core, []);
                this.onDone(() => {
                    this._sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'test item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Add some telemetry to flush
                this._sender.processTelemetry(telemetryItem);

                // Test async flush without callback - should return promise-like
                const result = this._sender.flush(true);
                
                // Check if result is promise-like (has then method)
                QUnit.assert.ok(isPromiseLike(result), "flush should return promise-like object when async=true and no callback");
            }
        });

        this.testCase({
            name: "flush method handles asynchronous callback execution with callback",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                this._sender.initialize({
                    instrumentationKey: 'abc',
                    endpointUrl: 'https://example.com',
                    isBeaconApiDisabled: true
                }, core, []);
                this.onDone(() => {
                    this._sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'test item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Add some telemetry to flush
                this._sender.processTelemetry(telemetryItem);

                // Test async flush with callback
                let callbackCalled = false;
                let callbackResult: boolean;
                const result = this._sender.flush(true, (success) => {
                    callbackCalled = true;
                    callbackResult = success;
                });

                QUnit.assert.equal(typeof result, 'boolean', "flush should return boolean when callback provided");
                QUnit.assert.equal(result, true, "flush should return true when callback will be called");
                QUnit.assert.equal(callbackCalled, true, "callback should be called synchronously even when async=true");
                QUnit.assert.equal(callbackResult, true, "callback should receive success=true");
            }
        });

        this.testCase({
            name: "flush method returns correct boolean result for sync operation",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                this._sender.initialize({
                    instrumentationKey: 'abc',
                    endpointUrl: 'https://example.com',
                    isBeaconApiDisabled: true
                }, core, []);
                this.onDone(() => {
                    this._sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'test item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Add some telemetry to flush
                this._sender.processTelemetry(telemetryItem);

                // Test sync flush without callback - should return undefined/void
                const result = this._sender.flush(false);
                
                QUnit.assert.ok(isUndefined(result), "flush should return undefined when sync=true and no callback");
            }
        });

        this.testCase({
            name: "flush method handles paused state correctly",
            useFakeTimers: true,
            test: () => {
                let core = new AppInsightsCore();
                this._sender.initialize({
                    instrumentationKey: 'abc',
                    endpointUrl: 'https://example.com',
                    isBeaconApiDisabled: true
                }, core, []);
                this.onDone(() => {
                    this._sender.teardown();
                });

                const telemetryItem: ITelemetryItem = {
                    name: 'test item',
                    iKey: 'iKey',
                    baseType: 'some type',
                    baseData: {}
                };

                // Add some telemetry to flush
                this._sender.processTelemetry(telemetryItem);

                // Pause the sender
                this._sender.pause();

                // Test flush when paused - should return undefined
                const result = this._sender.flush(true);
                
                QUnit.assert.ok(isUndefined(result), "flush should return undefined when sender is paused");
            }
        });
    }

    private _createCompressionTelemetryItem(): ITelemetryItem {
        return {
            name: "compression regression item",
            iKey: "iKey",
            baseType: "some type",
            baseData: {}
        };
    }
}

class AutoCompleteXhrOverride {
    public sendPOST(payload: IPayloadData, oncomplete: (status: number, headers: { [headerName: string]: string }) => void, sync?: boolean) {
        oncomplete(200, null);
    }
}