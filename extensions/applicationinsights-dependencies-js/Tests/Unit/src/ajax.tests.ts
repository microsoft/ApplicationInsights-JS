import { SinonStub } from "sinon";
import { Assert, AITestClass, PollingAssert } from "@microsoft/ai-test-framework";
import { createAllPromise, createAsyncResolvedPromise, createPromise, createSyncPromise, createTimeoutPromise } from "@nevware21/ts-async";
import { AjaxMonitor } from "../../../src/ajax";
import { DisabledPropertyName, IConfig, DistributedTracingModes, RequestHeaders, IDependencyTelemetry, IRequestContext, formatTraceParent, createTraceParent, PropertiesPluginIdentifier } from "@microsoft/applicationinsights-core-js";
import {
    AppInsightsCore, IConfiguration, ITelemetryItem, ITelemetryPlugin, IChannelControls, _eInternalMessageId,
    getPerformance, getGlobalInst, getGlobal, generateW3CId, arrForEach,
    ActiveStatus, InstrumentFunc, UrlRedactionOptions
} from "@microsoft/applicationinsights-core-js";
import { IDependencyListenerDetails } from "../../../src/DependencyListener";
import { TestChannelPlugin } from "./TestChannelPlugin";
import { FakeXMLHttpRequest } from "@microsoft/ai-test-framework";
import { dumpObj, isNullOrUndefined, setBypassLazyCache, strLeft } from "@nevware21/ts-utils";

const AJAX_DATA_CONTAINER = "_ajaxData";

interface IFetchArgs {
    input: RequestInfo,
    init: RequestInit
}

function hookFetch<T>(executor: (resolve: (value?: T | PromiseLike<T>) => void, reject: (reason?: any) => void) => void): IFetchArgs[] {
    let calls:IFetchArgs[] = [];
    let global = getGlobal() as any;
    global.fetch = function(input: RequestInfo, init?: RequestInit) {
        calls.push({
            input,
            init
        });
        return createSyncPromise(executor);
    }

    return calls;
}

function hookTrackDependencyInternal(ajaxMonitor: AjaxMonitor) {
    let orgInternalDependency: (dependency: IDependencyTelemetry, properties?: { [key: string]: any }, sysProperties?: { [key: string]: any }) => void = ajaxMonitor["trackDependencyDataInternal"];
    let dependencyArgs: { dependency: IDependencyTelemetry, sysProperties?: { [key: string]: any } }[] = [];

    ajaxMonitor["trackDependencyDataInternal"] = function (dependency: IDependencyTelemetry, properties?: { [key: string]: any }, sysProperties?: { [key: string]: any }) {
        let orgArguments = arguments;
        dependencyArgs.push({
            dependency,
            sysProperties
        });

        orgInternalDependency.apply(ajaxMonitor, orgArguments);
    };

    return dependencyArgs;
}

export class AjaxTests extends AITestClass {
    private _fetch;
    private _ajax:AjaxMonitor = null;
    private _context:any = {};

    constructor(name?: string, emulateIe?: boolean) {
        super(name, emulateIe);
        this.assertNoEvents = true;
        this.assertNoHooks = true;
    }
    
    public testInitialize() {
        this._context = {};
        this.useFakeServer = true;
        this._fetch = getGlobalInst("fetch");
    }

    public testFinishedCleanup(): void {
        if (this._ajax !== null) {
            this._ajax.teardown();
            this._ajax = null;
        }
    }

    public testCleanup() {
        this._context = {};
        getGlobal().fetch = this._fetch;
    }

    public registerTests() {
        this.testCase({
            name: "XHR: redacts method-prefixed dependency names and query values containing spaces",
            test: () => {
                this._ajax = new AjaxMonitor();
                const core = new AppInsightsCore();
                core.initialize({ instrumentationKey: "instrumentation_key" }, [this._ajax, new TestChannelPlugin()]);
                this.onDone(() => {
                    core.unload(false);
                    this._ajax = null;
                });
                const trackSpy = this.sandbox.spy(core, "track");
                const urls = [
                    ["http://127.0.0.1:18731/api/xhr?sv=2024-11-04&se=2026-11-19&sp=r&sig=secret stuff",
                        "http://127.0.0.1:18731/api/xhr?sv=2024-11-04&se=2026-11-19&sp=r&sig=REDACTED"],
                    ["http://127.0.0.1:18731/api/space?q=two words&sig=secret-stuff",
                        "http://127.0.0.1:18731/api/space?q=two words&sig=REDACTED"],
                    ["http://alice:SECRET_LONG_" + "p".repeat(300) + "@127.0.0.1:59368/api/longpw",
                        "http://REDACTED:REDACTED@127.0.0.1:59368/api/longpw"],
                    ["http://alice@127.0.0.1:59368/api/useronly", "http://alice@127.0.0.1:59368/api/useronly"],
                    ["http://alice@127.0.0.1:59368/api/useronly?sig=SECRET_QUERY",
                        "http://alice@127.0.0.1:59368/api/useronly?sig=REDACTED"],
                    ["http://alice:SECRET_PASSWORD@127.0.0.1:59368/api/userinfo",
                        "http://REDACTED:REDACTED@127.0.0.1:59368/api/userinfo"],
                    ["http://127.0.0.1:59368/api/axios?sv=2024-11-04&sig=SECRET_AXIOS",
                        "http://127.0.0.1:59368/api/axios?sv=2024-11-04&sig=REDACTED"],
                    ["http://127.0.0.1:59368/api/s3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=SECRET_CREDENTIAL"
                        + "&X-Amz-Security-Token=SECRET_TOKEN&X-Amz-Signature=SECRET_SIGNATURE",
                    "http://127.0.0.1:59368/api/s3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=REDACTED"
                        + "&X-Amz-Security-Token=REDACTED&X-Amz-Signature=REDACTED"]
                ];
                for (let i = 0; i < urls.length; i++) {
                    const xhr = new XMLHttpRequest();
                    xhr.open("GET", urls[i][0]);
                    // Axios' XHR adapter uses the same open/header/send instrumentation path.
                    xhr.setRequestHeader("Accept", "application/json, text/plain, */*");
                    xhr.send();
                    (<any>xhr).respond(200, {}, "");

                    Assert.equal(i + 1, trackSpy.callCount, "Each XHR is tracked once");
                    const data = trackSpy.lastCall.args[0].baseData;
                    Assert.equal("Ajax", data.type);
                    Assert.equal("GET " + urls[i][1], data.name, "Dependency name redacts the complete sensitive value");
                    Assert.equal(-1, JSON.stringify(data).indexOf("secret"), "No sensitive query value reaches telemetry");
                    Assert.equal(-1, JSON.stringify(data).indexOf("SECRET_LONG_"), "No long password reaches telemetry");
                    Assert.equal(-1, JSON.stringify(data).indexOf("SECRET_"), "No supplied secret marker reaches telemetry");
                    Assert.equal(urls[i][0], (<any>xhr).url, "Redaction does not modify the actual request URL");
                }

                const config = core.config;
                config.redactQueryParams = ["token"];
                const modes = [false, UrlRedactionOptions.false, UrlRedactionOptions.replaceDefault,
                    UrlRedactionOptions.appendToDefault, UrlRedactionOptions.usernamePasswordOnly, UrlRedactionOptions.queryParamsOnly];
                const queries = ["sig=secret stuff&token=custom value", "sig=secret stuff&token=custom value",
                    "sig=secret stuff&token=REDACTED", "sig=REDACTED&token=REDACTED",
                    "sig=secret stuff&token=custom value", "sig=REDACTED&token=custom value"];
                for (let i = 0; i < modes.length; i++) {
                    config.redactUrls = modes[i];
                    const url = "http://127.0.0.1:18731/api/xhr?sig=secret stuff&token=custom value";
                    const xhr = new XMLHttpRequest();
                    xhr.open("GET", url);
                    xhr.send();
                    (<any>xhr).respond(200, {}, "");
                    Assert.equal(urls.length + i + 1, trackSpy.callCount, "Each configuration update tracks one XHR");
                    Assert.equal("GET http://127.0.0.1:18731/api/xhr?" + queries[i], trackSpy.lastCall.args[0].baseData.name,
                        "Dependency name honors updated redaction mode " + modes[i]);
                    Assert.equal(url, (<any>xhr).url, "Configuration does not modify the actual request URL");
                }
            }
        });

        this.testCase({
            name: "Fetch: redacts method-prefixed dependency names and query values containing spaces",
            test: () => {
                this.useFakeFetch = true;
                this.fakeFetchAutoRespond = true;
                this._ajax = new AjaxMonitor();
                const core = new AppInsightsCore();
                const config: IConfiguration & IConfig = { instrumentationKey: "instrumentation_key", disableFetchTracking: false };
                core.initialize(config, [this._ajax, new TestChannelPlugin()]);
                this.onDone(() => {
                    core.unload(false);
                    this._ajax = null;
                    this.fakeFetchAutoRespond = false;
                    this.useFakeFetch = false;
                });
                const trackSpy = this.sandbox.spy(core, "track");
                const urls = [
                    ["http://127.0.0.1:18731/api/fetch?sig=secret stuff", "http://127.0.0.1:18731/api/fetch?sig=REDACTED"],
                    ["http://127.0.0.1:18731/api/space?q=two words&sig=secret-stuff",
                        "http://127.0.0.1:18731/api/space?q=two words&sig=REDACTED"],
                    ["http://alice@127.0.0.1:59368/api/useronly", "http://alice@127.0.0.1:59368/api/useronly"],
                    ["http://alice@127.0.0.1:59368/api/useronly?sig=secret",
                        "http://alice@127.0.0.1:59368/api/useronly?sig=REDACTED"],
                    ["http://" + "u".repeat(300) + ":secret_" + "p".repeat(300) + "@127.0.0.1:59368/api/longpw",
                        "http://REDACTED:REDACTED@127.0.0.1:59368/api/longpw"]
                ];
                const fetchSpy = this.sandbox.spy(getGlobal(), "fetch");
                return createAllPromise(urls.map((url) => {
                    return fetch(url[0], { method: "GET" });
                })).then(() => {
                    Assert.equal(urls.length, trackSpy.callCount, "Each fetch is tracked once");
                    for (let i = 0; i < urls.length; i++) {
                        const data = trackSpy.args[i][0].baseData;
                        Assert.equal("Fetch", data.type);
                        Assert.equal("GET " + urls[i][1], data.name, "Dependency name redacts the complete sensitive value");
                        Assert.equal(-1, JSON.stringify(data).indexOf("secret"), "No sensitive query value reaches telemetry");
                        Assert.equal(urls[i][0], fetchSpy.args[i][0], "Redaction does not modify the actual request URL");
                    }
                    core.config.redactQueryParams = ["token"];
                    const modes = [false, UrlRedactionOptions.false, UrlRedactionOptions.replaceDefault,
                        UrlRedactionOptions.appendToDefault, UrlRedactionOptions.usernamePasswordOnly, UrlRedactionOptions.queryParamsOnly];
                    const queries = ["sig=secret stuff&token=custom value", "sig=secret stuff&token=custom value",
                        "sig=secret stuff&token=REDACTED", "sig=REDACTED&token=REDACTED",
                        "sig=secret stuff&token=custom value", "sig=REDACTED&token=custom value"];
                    // Chain requests so each one observes the next runtime configuration.
                    let result = createSyncPromise<void>((resolve) => resolve());
                    arrForEach(modes, (mode, i) => {
                        result = result.then(() => {
                            core.config.redactUrls = mode;
                            const url = "http://127.0.0.1:18731/api/fetch?sig=secret stuff&token=custom value";
                            return fetch(url, { method: "GET" }).then(() => {
                                Assert.equal(urls.length + i + 1, trackSpy.callCount, "Each configuration update tracks one fetch");
                                Assert.equal("GET http://127.0.0.1:18731/api/fetch?" + queries[i],
                                    trackSpy.lastCall.args[0].baseData.name, "Dependency name honors updated redaction mode " + mode);
                                Assert.equal(url, fetchSpy.lastCall.args[0], "Configuration does not modify the actual request URL");
                            });
                        });
                    });
                    return result;
                });
            }
        });

        this.testCase({
            name: "Fetch: redaction preserves string inputs and endpoint exclusions",
            test: () => {
                this.useFakeFetch = true;
                this.fakeFetchAutoRespond = true;
                this._ajax = new AjaxMonitor();
                const core = new AppInsightsCore();
                core.initialize({
                    instrumentationKey: "instrumentation_key",
                    disableFetchTracking: false,
                    excludeRequestFromAutoTrackingPatterns: ["/excluded"]
                } as IConfiguration & IConfig, [this._ajax, new TestChannelPlugin()]);
                this.onDone(() => {
                    core.unload(false);
                    this._ajax = null;
                    this.fakeFetchAutoRespond = false;
                    this.useFakeFetch = false;
                });
                const trackSpy = this.sandbox.spy(core, "track");
                const fetchSpy = this.sandbox.spy(getGlobal(), "fetch");
                const base = "http://127.0.0.1:59368/api/";
                const cases = [
                    ["fetchstr?sv=2024-11-04&sig=SECRET_STRING", "fetchstr?sv=2024-11-04&sig=REDACTED"],
                    ["space?q=two%20words&sig=SECRET_SPACE", "space?q=two%20words&sig=REDACTED"],
                    ["space?q=two  words&sig=SECRET_SPACE", "space?q=two  words&sig=REDACTED"],
                    ["s3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=SECRET_CREDENTIAL"
                        + "&X-Amz-Security-Token=SECRET_TOKEN&X-Amz-Signature=SECRET_SIGNATURE",
                    "s3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=REDACTED"
                        + "&X-Amz-Security-Token=REDACTED&X-Amz-Signature=REDACTED"],
                    ["duplicates?sig=SECRET_FIRST&&sig=SECRET_SECOND&flag&empty=&",
                        "duplicates?sig=REDACTED&&sig=REDACTED&flag&empty=&"]
                ];
                let result = createSyncPromise<void>((resolve) => resolve());
                arrForEach(cases, (url) => {
                    result = result.then(() => {
                        const input = base + url[0];
                        const count = trackSpy.callCount;
                        return fetch(input).then((response) => {
                            Assert.equal(200, response.status, "The original fetch response is returned");
                            Assert.equal(count + 1, trackSpy.callCount, "Each string input is tracked once");
                            const data = trackSpy.lastCall.args[0].baseData;
                            Assert.equal("GET " + base + url[1], data.name, "The string URL is redacted correctly");
                            Assert.equal(-1, JSON.stringify(data).indexOf("SECRET_"), "No secret marker reaches telemetry");
                            Assert.strictEqual(input, fetchSpy.lastCall.args[0], "The original fetch string is forwarded");
                        });
                    });
                });
                arrForEach([base + "excluded?sig=SECRET_EXCLUDED", "https://dc.services.visualstudio.com/v2/track?sig=SECRET_INTERNAL"],
                    (url) => {
                        result = result.then(() => {
                            const count = trackSpy.callCount;
                            return fetch(url).then(() => {
                                Assert.equal(count, trackSpy.callCount, "String URLs retain endpoint exclusion behavior");
                                Assert.strictEqual(url, fetchSpy.lastCall.args[0], "Excluded requests are forwarded unchanged");
                            });
                        });
                    });
                return result;
            }
        });

        this.testCase({
            name: "Fetch: redacts URL strings before storing fetch records without changing request inputs",
            test: () => {
                this.useFakeFetch = true;
                this.fakeFetchAutoRespond = true;
                const fetchSpy = this.sandbox.spy(getGlobal(), "fetch");
                this._ajax = new AjaxMonitor();
                const core = new AppInsightsCore();
                core.initialize({
                    instrumentationKey: "instrumentation_key",
                    disableFetchTracking: false
                } as IConfiguration & IConfig, [this._ajax, new TestChannelPlugin()]);
                this.onDone(() => {
                    core.unload(false);
                    this._ajax = null;
                    this.fakeFetchAutoRespond = false;
                    this.useFakeFetch = false;
                });
                const rawUrl = "http://alice@127.0.0.1:59368/api/fetch?sig=SECRET_QUERY&q=two words";
                const redactedUrl = "http://alice@127.0.0.1:59368/api/fetch?sig=REDACTED&q=two words";
                const trackSpy = this.sandbox.spy(core, "track");
                const recordUrls: string[] = [];
                const ajax = this._ajax;
                const includeCorrelationHeaders = ajax.includeCorrelationHeaders;
                this.sandbox.stub(ajax, "includeCorrelationHeaders").callsFake((ajaxData, input, init, xhr) => {
                    recordUrls.push(ajaxData.requestUrl);
                    return includeCorrelationHeaders.call(ajax, ajaxData, input, init, xhr);
                });
                return fetch(rawUrl).then(() => {
                    Assert.equal(1, trackSpy.callCount, "Fetch is tracked once");
                    Assert.equal(1, fetchSpy.callCount, "The underlying fetch is called once");
                    Assert.strictEqual(rawUrl, fetchSpy.lastCall.args[0], "The original fetch string is forwarded");
                    Assert.equal(redactedUrl, recordUrls[0], "The fetch record is redacted before correlation handling");
                    const data = trackSpy.lastCall.args[0].baseData;
                    Assert.equal("GET " + redactedUrl, data.name, "Dependency name is redacted at telemetry creation");
                    Assert.equal(-1, JSON.stringify(data).indexOf("SECRET_"), "Telemetry still redacts the original URL");
                }).then(() => {
                    core.config.redactUrls = false;
                    return fetch(rawUrl).then(() => {
                        Assert.equal(2, fetchSpy.callCount, "The second request reaches the underlying fetch");
                        Assert.equal(rawUrl, recordUrls[1], "Disabling redaction preserves the string");
                        Assert.strictEqual(rawUrl, fetchSpy.lastCall.args[0], "Disabling redaction does not change the request input");
                        Assert.equal("GET " + rawUrl, trackSpy.lastCall.args[0].baseData.name,
                            "Disabling redaction preserves telemetry's original URL");
                    });
                }).then(() => {
                    core.config.redactUrls = true;
                    const init = {
                        get method() {
                            core.config.redactUrls = false;
                            return "POST";
                        }
                    };
                    return fetch(rawUrl, init).then(() => {
                        Assert.equal(false, core.config.redactUrls, "The existing method getter is still evaluated");
                        Assert.equal(redactedUrl, recordUrls[2], "URL redaction still occurs before request method access");
                        Assert.equal("POST " + redactedUrl, trackSpy.lastCall.args[0].baseData.name,
                            "Changing settings inside a method getter does not undo the existing redaction order");
                        Assert.strictEqual(rawUrl, fetchSpy.lastCall.args[0], "Request options do not change the original URL");
                    });
                });
            }
        });

        arrForEach([DistributedTracingModes.AI, DistributedTracingModes.AI_AND_W3C, DistributedTracingModes.W3C], (mode) => {
            this.testCase({
                name: "Manual dependency IDs preserve backend format in tracing mode " + mode,
                useFakeTimers: true,
                test: () => {
                    this._ajax = new AjaxMonitor();
                    let core = new AppInsightsCore();
                    let config: IConfiguration & IConfig = {
                        instrumentationKey: "instrumentation_key",
                        distributedTracingMode: mode
                    };
                    core.initialize(config, [this._ajax, new TestChannelPlugin()]);
                    this.onDone(() => {
                        core.unload(false);
                        this._ajax = null;
                    });
                    let trackSpy = this.sandbox.spy(core, "track");
                    let id = "|4bf92f3577b34da6a3ce929d0e0e4736.00f067aa0ba902b7";

                    let checkIds = (currentMode: DistributedTracingModes) => {
                        arrForEach([
                            { input: id, w3c: id + "." },
                            { input: id + ".", w3c: id + "." },
                            { input: "00f067aa0ba902b7", w3c: "00f067aa0ba902b7." }
                        ], (testCase) => {
                            this._ajax.trackDependencyData({ id: testCase.input, responseCode: 200 });
                            let expectedId = currentMode === DistributedTracingModes.AI ? testCase.input : testCase.w3c;
                            Assert.equal(expectedId, trackSpy.lastCall.args[0].baseData.id, "ID sent to the backend in mode " + currentMode);
                        });
                    };
                    checkIds(mode);
                    arrForEach([DistributedTracingModes.AI, DistributedTracingModes.W3C, DistributedTracingModes.AI_AND_W3C, DistributedTracingModes.AI], (nextMode) => {
                        core.config.extensionConfig[this._ajax.identifier].distributedTracingMode = nextMode;
                        this.clock.tick(1);
                        checkIds(nextMode);
                    });
                    Assert.equal(15, trackSpy.callCount, "Each manual dependency is tracked once");
                }
            });
        });

        this.testCase({
            name: "Dependencies Configuration: Config can be set from root config",
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentation_key",
                    maxAjaxCallsPerView: 5,
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                for (let lp = 0; lp < 5; lp++) {
                    var xhr = new XMLHttpRequest();
                    xhr.open("GET", "http://microsoft.com");
                    xhr.setRequestHeader("header name", "header value");
                    xhr.send();
                    // Emulate response
                    (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                }
                Assert.equal(5, trackSpy.callCount, "Track has been called 5 times");
                Assert.equal(false, throwSpy.called, "We should not have thrown an internal error -- yet");

                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("header name", "header value");
                xhr.send();
                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");

                Assert.equal(5, trackSpy.callCount, "Track has still only been called 5 times");
                Assert.equal(true, throwSpy.called, "We should have thrown an internal error");
                Assert.equal(_eInternalMessageId.MaxAjaxPerPVExceeded, throwSpy.args[0][1], "Reported error should be max exceeded");
                Assert.equal(true, throwSpy.args[0][2].indexOf("ajax per page view limit") !== -1, "Reported error should be contain text describing the issue");

                Assert.equal(6, dependencyFields.length, "trackDependencyDataInternal should have been called");
                for (let lp = 0; lp < 6; lp++) {
                    Assert.ok(dependencyFields[lp].dependency.startTime, `startTime ${lp} was specified before trackDependencyDataInternal was called`);
                }
            }
        });

        this.testCase({
            name: "Dependencies Configuration: resetAjaxAttempts resets ajax call counter",
            useFakeTimers: true,
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentation_key",
                    maxAjaxCallsPerView: 3, // Set lower limit for easier testing
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                
                // Track 3 ajax calls to reach the limit
                for (let i = 0; i < 3; i++) {
                    var xhr = new XMLHttpRequest();
                    xhr.open("GET", "http://microsoft.com");
                    xhr.setRequestHeader("header name", "header value");
                    xhr.send();
                    (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                }
                
                Assert.equal(3, trackSpy.callCount, "Track should be called 3 times");
                Assert.equal(false, throwSpy.called, "Should not have thrown error yet");
                
                // Try one more - should trigger the limit error
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("header name", "header value");
                xhr.send();
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                
                Assert.equal(3, trackSpy.callCount, "Track should still be 3 after exceeding limit");
                Assert.equal(true, throwSpy.called, "Should have thrown error for exceeding limit");
                Assert.equal(_eInternalMessageId.MaxAjaxPerPVExceeded, throwSpy.args[0][1], "Error should be max exceeded");
                
                // Reset the ajax attempts counter
                this._ajax.resetAjaxAttempts();
                
                // Clear the spy to start fresh
                throwSpy.resetHistory();
                
                // Now try again - should work because counter was reset
                var xhr2 = new XMLHttpRequest();
                xhr2.open("GET", "http://microsoft.com");
                xhr2.setRequestHeader("header name", "header value");
                xhr2.send();
                (<any>xhr2).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                
                Assert.equal(4, trackSpy.callCount, "Track should now be called 4 times after reset");
                Assert.equal(false, throwSpy.called, "Should not throw error after reset");
            }
        });

        this.testCase({
            name: "Dependencies Configuration: Config can be set dynamically",
            useFakeTimers: true,
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
            
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentation_key",
                    extensionConfig: {
                        [this._ajax.identifier]: {
                            disableAjaxTracking: true,
                            enableRequestHeaderTracking: false,
                            enableCorsCorrelation: true,
                            addRequestContext: (requestContext: IRequestContext) => {
                                return {
                                    headers: {...requestContext?.xhr[AJAX_DATA_CONTAINER].i[ajaxDataId].requestHeaders} || {}
                                }
                            }
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                var trackStub = this.sandbox.stub(appInsightsCore, "track");
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                Assert.equal( appInsightsCore.config["extensionConfig"][this._ajax.identifier].disableAjaxTracking, true, "extension config should be set from root");
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("Content-type", "application/json");
                xhr.send();
                Assert.ok(!(<any>xhr)[AJAX_DATA_CONTAINER], "should not have xhr hooks");
                Assert.equal(0, trackStub.callCount, "Track should not be called");

                appInsightsCore.config["extensionConfig"][this._ajax.identifier].disableAjaxTracking = false;
                this.clock.tick(1);

                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("Content-type", "application/json");
                
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER]);
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId]);
                var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                Assert.equal(ajaxData.method, "GET", "ajax data should have right fields");
                Assert.deepEqual(ajaxData.requestHeaders, {}, "request headers should not be set in ajaxData");
                Assert.equal(0, trackStub.callCount, "Track should not be called");

                appInsightsCore.config["extensionConfig"][this._ajax.identifier].enableRequestHeaderTracking = true;
                this.clock.tick(1);
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("header name", "some value");
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER]);
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId]);
                var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                Assert.equal(ajaxData.method, "GET", "ajax data should have right fields");
                Assert.deepEqual(ajaxData.requestHeaders, {"header name":"some value"}, "request headers should not be set in ajaxData");
                Assert.equal(0, trackStub.callCount, "Track should not be called");


                for (let lp = 0; lp < 2; lp++) {
                    var xhr = new XMLHttpRequest();
                    xhr.open("GET", "http://microsoft.com");
                    xhr.setRequestHeader("header name", "header value");
                    xhr.send();
                    // Emulate response
                    (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                }
                Assert.equal(2, trackStub.callCount, "Track has been called 2 times");
                Assert.equal(false, throwSpy.called, "We should not have thrown an internal error -- yet");


                Assert.equal(2, dependencyFields.length, "trackDependencyDataInternal was called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal(data.type, "Ajax", "request type should be ajax");
                Assert.ok(data.properties, "properties should be added");
                Assert.ok(data.properties.headers, "headers should be added");
                Assert.equal(data.properties.headers["header name"], "header value","headers should be added");
            }
        });

        this.testCase({
            name: "Dependencies Configuration: init with cs promise ikey promise and default enableAjaxPerfTracking",
            useFakeTimers: true,
            test: () => {
                this._ajax = new AjaxMonitor();
                let csPromise = createAsyncResolvedPromise("testIkey");
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: csPromise,
                    initTimeOut: 80000
                    
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
          
                let trackStub = this.sandbox.stub(appInsightsCore, "track");
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                Assert.equal(false, trackStub.called, "Track should not be called");
                Assert.equal(false, throwSpy.called, "We should not have thrown an internal error");

                this._context.core = appInsightsCore;
                this._context.trackStub = trackStub;
                this._context.throwSpy  = throwSpy;

                return this._asyncQueue()
                    .add(() => {
                        let xhr = new XMLHttpRequest();
                        xhr.open("GET", "http://microsoft.com");
                        xhr.setRequestHeader("Content-type", "application/json");
                        xhr.send();
                        // Emulate response
                        (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                        Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER], "should have xhr hooks");
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let core = this._context.core
                        let activeStatus = core.activeStatus && core.activeStatus();
                        let trackStub =  this._context.trackStub;
                        let throwSpy = this._context.throwSpy;
                    
                        if (activeStatus === ActiveStatus.ACTIVE) {
                            Assert.equal("testIkey", core.config.instrumentationKey, "ikey should be set");
                            Assert.equal(1, trackStub.callCount, "Track should be called once");
                            Assert.equal(false, throwSpy.called, "We should not have thrown an internal error test1");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal(data.type, "Ajax", "request type should be ajax");
                            Assert.ok(data.properties, "properties should be added");
                            return true;
                        }
                        return false;
                    }, "Wait for promise response" + new Date().toISOString(), 60, 1000))
            }
        });

        this.testCase({
            name: "Dependencies Configuration: Make sure we don't fail for invalid arguments",
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentation_key",
                    maxAjaxCallsPerView: 5,
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                var xhr = new XMLHttpRequest();
                xhr.open("GET", null);
                xhr.setRequestHeader("header name", "header value");
                xhr.send();
                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");

                var xhr = new XMLHttpRequest();
                xhr.open("GET", undefined);
                xhr.setRequestHeader("header name", "header value");
                xhr.send();
                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");

                Assert.equal(2, trackSpy.callCount, "Track has been called 2 times");
                Assert.equal(2, dependencyFields.length, "trackDependencyDataInternal should have been called");
                Assert.ok(dependencyFields[0].dependency.startTime, "startTime 0 was specified before trackDependencyDataInternal was called")
                Assert.ok(dependencyFields[1].dependency.startTime, "startTime 1 was specified before trackDependencyDataInternal was called")

                Assert.equal(false, throwSpy.called, "We should not have thrown an internal error -- yet");
            }
        });

        this.testCase({
            name: "Ajax: xhr.open gets instrumented",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER])
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId])
                var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                Assert.equal("http://microsoft.com", ajaxData.requestUrl, "RequestUrl is collected correctly");
            }
        });

        this.testCase({
            name: "Ajax: xhr with disabled flag isn't tracked",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "", disableAjaxTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                // act
                var xhr = new XMLHttpRequest();
                xhr[DisabledPropertyName] = true;
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "RequestUrl is collected correctly");
            }
        });

        this.testCase({
            name: "Ajax: Validate that internal endpoints are not automatically instrumented",
            useFakeServer: true,
            test: () => {
                const endpointUrls = [
                    "https://browser.aria.pipe.microsoft.com/Collector/3.0/?qsp-true",
                    "https://browser.events.data.microsoft.com/OneCollector/1.0",
                    "https://self.pipe.aria.microsoft.com/Collector/3.0/",
                    "https://blah.events.data.microsoft.com/OneCollector/1.0/",
                    "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
                    "https://collector.azure.domain/Collector/3.0/",
                    "https://collector.azure.microsoft.domain/Collector/3.0/",
                    "https://collector.azure.microsoft.domain/OneCollector/1.0/",
                    "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
                    "https://collector.azure.cn/OneCollector/1.0/"
                ];
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "", disableAjaxTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                arrForEach(endpointUrls, (endpointUrl) => {
                    // act
                    var xhr = new XMLHttpRequest();
                    xhr.open("GET", endpointUrl);

                    // assert
                    Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "RequestUrl is collected correctly");
                });
            }
        });


        this.testCase({
            name: "Ajax: Validate that internal endpoints are instrumented if disabled",
            useFakeServer: true,
            test: () => {
                const endpointUrls = [
                    "https://browser.aria.pipe.microsoft.com/Collector/3.0/?qsp-true",
                    "https://browser.events.data.microsoft.com/OneCollector/1.0",
                    "https://self.pipe.aria.microsoft.com/Collector/3.0/",
                    "https://blah.events.data.microsoft.com/OneCollector/1.0/",
                    "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
                    "https://collector.azure.domain/Collector/3.0/",
                    "https://collector.azure.microsoft.domain/Collector/3.0/",
                    "https://collector.azure.microsoft.domain/OneCollector/1.0/",
                    "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
                    "https://collector.azure.cn/OneCollector/1.0/"
                ];
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = {
                    instrumentationKey: "",
                    disableAjaxTracking: false,
                    addIntEndpoints: false
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                arrForEach(endpointUrls, (endpointUrl) => {
                    // act
                    var xhr = new XMLHttpRequest();
                    xhr.open("GET", endpointUrl);

                    // assert
                    Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER], "Ajax Container created");

                    var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                    Assert.equal(endpointUrl, ajaxData.requestUrl, "RequestUrl is collected correctly");
                });
            }
        });

        this.testCase({
            name: "Ajax: Validate dependency initializer",
            useFakeServer: true,
            test: () => {
                let initializerCalled = false;
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyInitializer((details) => {
                    let props = details.item.properties = details.item.properties || {};
                    props.initializer = { called: true };
                    initializerCalled = true;
                });
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = {
                    instrumentationKey: "",
                    disableAjaxTracking: false,
                    addIntEndpoints: false
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                let trackSpy = this.sandbox.spy(appInsightsCore, "track")

                Assert.equal(0, trackSpy.callCount, "Track has not been called");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                Assert.equal("http://microsoft.com", ajaxData.requestUrl, "RequestUrl is collected correctly");

                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                Assert.ok(initializerCalled, "Initializer was not called");

                // assert
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER], "The ajax data container should still exist");
                Assert.ok(!(<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId], "The ajax data should have been removed");
                Assert.equal(1, trackSpy.callCount, "Track has been called");
                Assert.equal(true, trackSpy.args[0][0].baseData.properties.initializer.called, "The value set in the initializer was added");
            }
        });

        this.testCase({
            name: "Ajax: Validate dependency initializer returning false to drop the request",
            useFakeServer: true,
            test: () => {
                let initializerCalled = false;
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyInitializer((details) => {
                    initializerCalled = true;
                    return false;
                });
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = {
                    instrumentationKey: "",
                    disableAjaxTracking: false,
                    addIntEndpoints: false
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                let trackSpy = this.sandbox.spy(appInsightsCore, "track")

                Assert.equal(0, trackSpy.callCount, "Track has not been called");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                var ajaxData = (<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId];
                Assert.equal("http://microsoft.com", ajaxData.requestUrl, "RequestUrl is collected correctly");

                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                Assert.ok(initializerCalled, "Initializer was not called");

                // assert
                Assert.ok((<any>xhr)[AJAX_DATA_CONTAINER], "The ajax data container should still exist");
                Assert.ok(!(<any>xhr)[AJAX_DATA_CONTAINER].i[ajaxDataId], "The ajax data should have been removed");
                Assert.equal(0, trackSpy.callCount, "Track has not been called");
            }
        });

        this.testCase({
            name: "Ajax: xhr with disabled flag isn't tracked and any followup request to the same URL event without the disabled flag are also not tracked",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "", disableAjaxTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                // act
                var xhr = new XMLHttpRequest();
                xhr[DisabledPropertyName] = true;
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "RequestUrl is collected correctly");

                xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up GET Request was not instrumented");

                xhr = new XMLHttpRequest();
                xhr.open("POST", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up POST Request was not instrumented");
            }
        });

        this.testCase({
            name: "Ajax: xhr without disabled flag but with exclude string configured are not tracked",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                const ExcludeRequestRegex = ["microsoft"];
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "", disableAjaxTracking: true, excludeRequestFromAutoTrackingPatterns: ExcludeRequestRegex };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "RequestUrl is collected correctly");

                xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up GET Request was not instrumented");

                xhr = new XMLHttpRequest();
                xhr.open("POST", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up POST Request was not instrumented");
            }
        });

        this.testCase({
            name: "Ajax: xhr without disabled flag but with sealed exclude regex configured are not tracked",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                const ExcludeRequestRegex = [Object.freeze(/microsoft/i), Object.seal(/microsoft/i) ];
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "", disableAjaxTracking: true, excludeRequestFromAutoTrackingPatterns: ExcludeRequestRegex };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "RequestUrl is collected correctly");

                xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up GET Request was not instrumented");

                xhr = new XMLHttpRequest();
                xhr.open("POST", "http://microsoft.com");

                // assert
                Assert.equal(undefined, (<any>xhr)[AJAX_DATA_CONTAINER], "Follow up POST Request was not instrumented");
            }
        });

        this.testCase({
            name: "Ajax: add context into custom dimension with call back configuration on AI initialization.",
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                let coreConfig: IConfiguration & IConfig = { 
                    instrumentationKey: "", 
                    disableAjaxTracking: false,
                    addRequestContext: (requestContext: IRequestContext) => {
                        return {
                            test: "ajax context",
                            xhrStatus: requestContext.status
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal("ajax context", data.properties.test, "xhr request's request context is added when customer configures addRequestContext.");
                Assert.equal(200, data.properties.xhrStatus, "xhr object properties are captured");
            }
        });

        this.testCase({
            name: "Ajax: Track changing the traceId / SpanId still sends the original traceId / SpanId for any ajax requests.",
            useFakeServer: true,
            test: () => {
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                let coreConfig: IConfiguration & IConfig = { 
                    instrumentationKey: "", 
                    disableAjaxTracking: false
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                let traceCtx = appInsightsCore.getTraceCtx();
                let expectedTraceId = generateW3CId();
                let expectedSpanId = generateW3CId().substring(0, 16);

                // Note: Replaces the global current traceId and spanId with new values
                traceCtx!.setTraceId(expectedTraceId);
                traceCtx!.setSpanId(expectedSpanId);

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // change the traceId
                let newExpectedTraceId = generateW3CId();
                let newExpectedSpanId = generateW3CId().substring(0, 16);

                // Note: Replaces the global current traceId and spanId with new values
                traceCtx!.setTraceId(newExpectedTraceId);
                traceCtx!.setSpanId(newExpectedSpanId);

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");

                xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");
                Assert.equal(2, dependencyFields.length, "trackDependencyDataInternal was called again");

                Assert.equal(expectedTraceId, dependencyFields[0].sysProperties!.trace.traceID, "Check first traceId");
                Assert.equal(newExpectedTraceId, dependencyFields[1].sysProperties!.trace.traceID, "Check second traceId");

                Assert.equal(expectedSpanId, dependencyFields[0].sysProperties!.trace.parentID, "Check first spanId");
                Assert.equal(newExpectedSpanId, dependencyFields[1].sysProperties!.trace.parentID, "Check second spanId");
            }
        });

        this.testCase({
            name: "Ajax: should create unique spanId for traceparent header without modifying current trace context",
            useFakeServer: true,
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { 
                    instrumentationKey: "instrumentationKey", 
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C,
                            enableRequestHeaderTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // Use test hook to simulate the correct url location host to enable correlation headers
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Set up trace context with known values
                let traceCtx = appInsightsCore.getTraceCtx();
                let originalTraceId = generateW3CId();
                let originalSpanId = generateW3CId().substring(0, 16);
                traceCtx!.setTraceId(originalTraceId);
                traceCtx!.setSpanId(originalSpanId);

                // Verify initial state
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "Initial traceId should be set");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "Initial spanId should be set");

                // Act - make first AJAX request
                var xhr1 = new XMLHttpRequest();
                var spy1 = this.sandbox.spy(xhr1, "setRequestHeader");
                xhr1.open("GET", "http://www.example.com/api1");
                xhr1.send();

                // Verify trace context is unchanged after first request
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "TraceId should remain unchanged after first request");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "SpanId should remain unchanged after first request");

                // Extract headers from first request
                let firstRequestHeaders: { [key: string]: string } = {};
                spy1.getCalls().forEach(call => {
                    firstRequestHeaders[call.args[0]] = call.args[1];
                });

                // Act - make second AJAX request
                var xhr2 = new XMLHttpRequest();
                var spy2 = this.sandbox.spy(xhr2, "setRequestHeader");
                xhr2.open("GET", "http://www.example.com/api2");
                xhr2.send();

                // Verify trace context is still unchanged after second request
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "TraceId should remain unchanged after second request");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "SpanId should remain unchanged after second request");

                // Extract headers from second request
                let secondRequestHeaders: { [key: string]: string } = {};
                spy2.getCalls().forEach(call => {
                    secondRequestHeaders[call.args[0]] = call.args[1];
                });

                // Validate that both requests have traceparent headers
                Assert.ok(firstRequestHeaders[RequestHeaders.traceParentHeader], "First request should have traceparent header");
                Assert.ok(secondRequestHeaders[RequestHeaders.traceParentHeader], "Second request should have traceparent header");

                // Parse traceparent headers (format: 00-{traceId}-{spanId}-{flags})
                let firstTraceParent = firstRequestHeaders[RequestHeaders.traceParentHeader];
                let secondTraceParent = secondRequestHeaders[RequestHeaders.traceParentHeader];
                
                let firstTraceParentParts = firstTraceParent.split('-');
                let secondTraceParentParts = secondTraceParent.split('-');

                Assert.equal(4, firstTraceParentParts.length, "First traceparent should have 4 parts");
                Assert.equal(4, secondTraceParentParts.length, "Second traceparent should have 4 parts");

                let firstHeaderTraceId = firstTraceParentParts[1];
                let firstHeaderSpanId = firstTraceParentParts[2];
                let secondHeaderTraceId = secondTraceParentParts[1];
                let secondHeaderSpanId = secondTraceParentParts[2];

                // Validate traceId consistency - all should use the same traceId
                Assert.equal(originalTraceId, firstHeaderTraceId, "First request traceId in header should match original");
                Assert.equal(originalTraceId, secondHeaderTraceId, "Second request traceId in header should match original");

                // Validate spanId isolation - each request should have unique spanId, different from current context
                Assert.notEqual(originalSpanId, firstHeaderSpanId, "First request spanId in header should be different from current context spanId");
                Assert.notEqual(originalSpanId, secondHeaderSpanId, "Second request spanId in header should be different from current context spanId");
                Assert.notEqual(firstHeaderSpanId, secondHeaderSpanId, "Each request should have unique spanId");

                // Validate spanId format (should be 16 hex characters)
                Assert.equal(16, firstHeaderSpanId.length, "First request spanId should be 16 characters");
                Assert.equal(16, secondHeaderSpanId.length, "Second request spanId should be 16 characters");
                Assert.ok(/^[0-9a-f]{16}$/.test(firstHeaderSpanId), "First request spanId should be valid hex");
                Assert.ok(/^[0-9a-f]{16}$/.test(secondHeaderSpanId), "Second request spanId should be valid hex");

                // Validate AI Request-Id header format consistency
                let firstRequestId = firstRequestHeaders[RequestHeaders.requestIdHeader];
                let secondRequestId = secondRequestHeaders[RequestHeaders.requestIdHeader];
                
                Assert.ok(firstRequestId?.startsWith("|" + originalTraceId + "."), "First AI Request-Id should start with correct traceId");
                Assert.ok(secondRequestId?.startsWith("|" + originalTraceId + "."), "Second AI Request-Id should start with correct traceId");
                Assert.notEqual(firstRequestId, secondRequestId, "Each request should have unique AI Request-Id");

                // Clean up responses
                (<any>xhr1).respond(200, {}, "");
                (<any>xhr2).respond(200, {}, "");

                // Final verification that trace context is still unchanged
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "TraceId should remain unchanged at end");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "SpanId should remain unchanged at end");
            }
        });

        this.testCase({
            name: "Ajax: xhr request header is tracked as part C data when enableRequestHeaderTracking flag is true",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableRequestHeaderTracking: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.setRequestHeader("header name", "header value");
                xhr.setRequestHeader("Authorization", "Authorization");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.notEqual(undefined, data.properties.requestHeaders, "xhr request's request header is stored");
                Assert.equal(undefined, data.properties.requestHeaders["Authorization"], "xhr request's request header is not ignored when the header is in ignoreHeaders");
                Assert.equal(undefined, data.properties.responseHeaders, "xhr request's reponse header is not stored when enableResponseHeaderTracking flag is not set, default is false");
            }
        });

        this.testCase({
            name: "Ajax: xhr request header is tracked as part C data when enableResponseHeaderTracking flag is true",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableResponseHeaderTracking: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*","Authorization":"Authorization"}, "");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(undefined, data.properties.requestHeaders, "xhr request's request header is not stored when enableRequestHeaderTracking flag is not set, default is false");
                Assert.notEqual(undefined, data.properties.responseHeaders, "xhr request's reponse header is stored");
                Assert.equal(undefined, data.properties.responseHeaders["Authorization"], "xhr request's reponse header is not ignored when the header is in ignoreHeader");
            }
        });

        this.testCase({
            name: "Ajax: xhr respond error data is tracked as part C data when enableAjaxErrorStatusText flag is true",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(403, {}, "error data with status code 403");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.notEqual(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
                Assert.strictEqual("Forbidden - error data with status code 403", data.properties.responseText, "xhr responseType is \"\"");

                // act
                var xhr2 = new XMLHttpRequest();
                xhr2.open("GET", "http://microsoft.com");
                xhr2.responseType = "json";
                xhr2.send();

                // Emulate response
                let responseJSON = '{ "error":"error data with status code 403" }';
                (<any>xhr2).respond(403, {}, responseJSON);

                // assert
                Assert.ok(trackStub.calledTwice, "track is called");
                data = trackStub.args[1][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.notEqual(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
                Assert.strictEqual("Forbidden - {\"error\":\"error data with status code 403\"}", data.properties.responseText, "xhr responseType is JSON, response got parsed");
            }
        });

        this.testCase({
            name: "Ajax: xhr respond error data is not tracked as part C data when enableAjaxErrorStatusText flag is false",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(403, {}, "error data with status code 403");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is not stored in part C");

                // act
                var xhr2 = new XMLHttpRequest();
                xhr2.open("GET", "http://microsoft.com");
                xhr2.responseType = "json";
                xhr2.send();

                // Emulate response
                let responseJSON = '{ "error":"error data with status code 403" }';
                (<any>xhr2).respond(403, {}, responseJSON);

                // assert
                Assert.ok(trackStub.calledTwice, "track is called");
                data = trackStub.args[1][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is not stored in part C");
                Assert.equal(undefined, data.properties.aborted, "The aborted flag should not be set");
            }
        });

        this.testCase({
            name: "Ajax: xhr respond error data is not tracked as part C data when enableAjaxErrorStatusText flag is default",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(403, {}, "error data with status code 403");

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is not stored in part C");

                // act
                var xhr2 = new XMLHttpRequest();
                xhr2.open("GET", "http://microsoft.com");
                xhr2.responseType = "json";
                xhr2.send();

                // Emulate response
                let responseJSON = '{ "error":"error data with status code 403" }';
                (<any>xhr2).respond(403, {}, responseJSON);

                // assert
                Assert.ok(trackStub.calledTwice, "track is called");
                data = trackStub.args[1][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is not stored in part C");
            }
        });

        this.testCase({
            name: "Ajax: xhr abort is tracked as part C data when enableAjaxErrorStatusText flag is true",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                xhr.abort();

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(0, data.responseCode, "Check the response code");
                Assert.equal(true, data.properties.aborted, "The aborted flag should be set");
                Assert.notEqual(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
                Assert.strictEqual("", data.properties.responseText, "Check the status Text");
            }
        });
        
        this.testCase({
            name: "Ajax: xhr abort is tracked as part C data when enableAjaxErrorStatusText flag is false",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                xhr.abort();

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(0, data.responseCode, "Check the response code");
                Assert.equal(true, data.properties.aborted, "The aborted flag should be set");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
            }
        });
        
        this.testCase({
            name: "Ajax: xhr respond with status code zero is tracked as part C data when enableAjaxErrorStatusText flag is true",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                (<any>xhr).respond(0);

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(0, data.responseCode, "Check the response code");
                Assert.equal(undefined, data.properties.aborted, "The aborted flag should be set");
                Assert.notEqual(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
                Assert.strictEqual("", data.properties.responseText, "Check the status Text");
            }
        });
        
        this.testCase({
            name: "Ajax: xhr respond with status code zero is tracked as part C data when enableAjaxErrorStatusText flag is false",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { instrumentationKey: "abc", disableAjaxTracking: false, enableAjaxErrorStatusText: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "http://microsoft.com");
                xhr.send();

                (<any>xhr).respond(0);

                // assert
                Assert.ok(trackStub.calledOnce, "track is called");
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(0, data.responseCode, "Check the response code");
                Assert.equal(undefined, data.properties.aborted, "The aborted flag should be set");
                Assert.equal(undefined, data.properties.responseText, "xhr request's reponse error is stored in part C");
            }
        });

        this.testCase({
            name: "Fetch: fetch with disabled flag isn't tracked",
            timeout: 10000,
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")

                return this._asyncQueue()
                    .add(() => {
                        hookFetch((resolve) => {
                            AITestClass.orgSetTimeout(function() {
                                resolve({
                                    headers: new Headers(),
                                    ok: true,
                                    body: null,
                                    bodyUsed: false,
                                    redirected: false,
                                    status: 200,
                                    statusText: "Hello",
                                    trailer: null,
                                    type: "basic",
                                    url: "http://localhost:9001/shared/"
                                });
                            }, 0);
                        });

                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: true}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.notCalled, "The request was not tracked");
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        const endpointUrls = [
            "https://browser.aria.pipe.microsoft.com/Collector/3.0/?qsp-true",
            "https://browser.events.data.microsoft.com/OneCollector/1.0",
            "https://self.pipe.aria.microsoft.com/Collector/3.0/",
            "https://blah.events.data.microsoft.com/OneCollector/1.0/",
            "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
            "https://collector.azure.domain/Collector/3.0/",
            "https://collector.azure.microsoft.domain/Collector/3.0/",
            "https://collector.azure.microsoft.domain/OneCollector/1.0/",
            "https://self.pipe.aria.int.microsoft.com/Collector/3.0/",
            "https://collector.azure.cn/OneCollector/1.0/"
        ];

        arrForEach(endpointUrls, (endpointUrl) => {

            this.testCase({
                name: "Fetch: internal url fetch isn't tracked [" + endpointUrl + "]",
                timeout: 10000,
                test: () => {
                    hookFetch((resolve) => {
                        AITestClass.orgSetTimeout(function() {
                            resolve({
                                headers: new Headers(),
                                ok: true,
                                body: null,
                                bodyUsed: false,
                                redirected: false,
                                status: 200,
                                statusText: "Hello",
                                trailer: null,
                                type: "basic",
                                url: endpointUrl
                            });
                        }, 0);
                    });

                    this._ajax = new AjaxMonitor();
                    let appInsightsCore = new AppInsightsCore();
                    let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                    appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                    let fetchSpy = this.sandbox.spy(appInsightsCore, "track");

                    return this._asyncQueue()
                        .add(() => {
                            // Act
                            Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                            return fetch(endpointUrl, {method: "post" }).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.notCalled, "The request was not tracked");
                            }, () => {
                                Assert.ok(false, "fetch failed!");
                            });
                        })
                }
            });


            this.testCase({
                name: "Fetch: internal url using fetch is tracked [" + endpointUrl + "]",
                timeout: 10000,
                test: () => {
                    hookFetch((resolve) => {
                        AITestClass.orgSetTimeout(function() {
                            resolve({
                                headers: new Headers(),
                                ok: true,
                                body: null,
                                bodyUsed: false,
                                redirected: false,
                                status: 200,
                                statusText: "Hello",
                                trailer: null,
                                type: "basic",
                                url: endpointUrl
                            });
                        }, 0);
                    });

                    this._ajax = new AjaxMonitor();
                    let appInsightsCore = new AppInsightsCore();
                    let coreConfig = {
                        instrumentationKey: "",
                        disableFetchTracking: false,
                        addIntEndpoints: false
                    };
                    appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                    let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                    
                    return this._asyncQueue()
                        .add(() => {
                            // Act
                            Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                            return fetch(endpointUrl, {method: "post" }).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.called, "The request was tracked");
                            }, () => {
                                Assert.ok(false, "fetch failed!");
                            });
                        })
                }
            });
        });

        this.testCase({
            name: "Fetch: fetch with disabled flag isn't tracked and any followup request to the same URL event without the disabled flag are also not tracked",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: true}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.notCalled, "The initial request was not tracked");

                            return fetch("http://localhost:9001/shared/", {method: "post" }).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.notCalled, "The follow up request should also not have been tracked");
                            }, () => {
                                Assert.ok(false, "fetch failed!");
                            });
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: fetch with disabled flag false and with exclude request regex pattern isn't tracked and any followup request to the same URL event without the disabled flag are also not tracked",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                const ExcludeRequestRegex = ["localhost:9001"];
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false, excludeRequestFromAutoTrackingPatterns: ExcludeRequestRegex };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                // Flush any initial requests made during initialization
                appInsightsCore.flush(false);

                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post"}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.notCalled, "The initial request was not tracked");

                            return fetch("http://localhost:9001/shared/", {method: "post" }).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.notCalled, "The follow up request should also not have been tracked");
                            }, () => {
                                Assert.ok(false, "fetch failed!");
                            });
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: add context into custom dimension with call back configuration on AI initialization.",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "",
                    disableFetchTracking: false,
                    addRequestContext: (requestContext: IRequestContext) => {
                        return {
                            test: "Fetch context",
                            fetchRequestUrl: requestContext.request,
                            fetchResponseType: (requestContext.response as Response).type
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // assert
                            Assert.ok(fetchSpy.calledOnce, "track is called");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.equal("Fetch context", data.properties.test, "Fetch request's request context is added when customer configures addRequestContext.");
                            Assert.equal("http://localhost:9001/shared/", data.properties.fetchRequestUrl, "Fetch request is captured.");
                            Assert.equal("basic", data.properties.fetchResponseType, "Fetch response is captured.");
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: fetch gets instrumented",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.ok(throwSpy.notCalled, "Make sure we didn't fail internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called")
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });
        
        this.testCase({
            name: "Fetch: Respond with status 0 and no status text",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 0,
                            statusText: "Blocked",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        let fetchSpy = this._context.fetchSpy;
                        let throwSpy = this._context.throwSpy;
                        let dependencyFields = this._context.dependencyFields;
                        
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.ok(throwSpy.notCalled, "Make sure we didn't fail internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.equal(0, dependencyFields[0].dependency.responseCode, "Check the response code");
                            Assert.equal(undefined, dependencyFields[0].dependency.properties.responseText);
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: Respond with status 0 and no status text",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 0,
                            statusText: "Blocked",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false, enableAjaxErrorStatusText: true };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        let fetchSpy = this._context.fetchSpy;
                        let throwSpy = this._context.throwSpy;
                        let dependencyFields = this._context.dependencyFields;
                        
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.ok(throwSpy.notCalled, "Make sure we didn't fail internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.equal(0, dependencyFields[0].dependency.responseCode, "Check the response code");
                            Assert.equal("Blocked", dependencyFields[0].dependency!.properties.responseText);
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });


        this.testCase({
            name: "Fetch: fetch addDependencyInitializer adding context",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                let initializerCalled = false;
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyInitializer((details) => {
                    let props = details.item.properties = details.item.properties || {};
                    props.initializer = { called: true };
                    initializerCalled = true;
                });

                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;
                this._context.initializerCalled = () => initializerCalled;

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.ok(throwSpy.notCalled, "Make sure we didn't fail internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.ok(initializerCalled, "Initializer was called");
                            Assert.equal(true, data.properties.initializer.called, "The value set in the initializer was added");
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: fetch addDependencyInitializer drops the event",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                let initializerCalled = false;
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyInitializer((details) => {
                    initializerCalled = true;
                    return false;
                });

                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("http://localhost:9001/shared/", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(initializerCalled, "Initializer was not called");
                            Assert.ok(fetchSpy.notCalled, "track was not called");
                            
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                            
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: instrumentation handles invalid / missing request or url",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                let traceCtx = appInsightsCore.getTraceCtx();

                let expectedsysProperties = {
                    trace: {
                        traceID: traceCtx!.getTraceId(),
                        parentID: traceCtx!.getSpanId()
                    } as any
                };

                if (!isNullOrUndefined(traceCtx!.getTraceFlags())) {
                    expectedsysProperties.trace.traceFlags = traceCtx!.getTraceFlags();
                }

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;

                return this._asyncQueue()
                    .add(() => {
                
                        // Act
                        
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch(null, {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.equal(false, throwSpy.called, "We should not have failed internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.deepEqual(expectedsysProperties, dependencyFields[0].sysProperties, "no system properties");

                            return fetch(undefined, null).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.calledTwice, "createFetchRecord called once after using fetch");
                                Assert.equal(false, throwSpy.called, "We should still not have failed internally");
                                Assert.equal(2, dependencyFields.length, "trackDependencyDataInternal was called");
                                Assert.ok(dependencyFields[1].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                                Assert.deepEqual(expectedsysProperties, dependencyFields[1].sysProperties, "no system properties");

                            }, () => {
                                Assert.ok(false, "fetch failed!");
                                
                            });
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                            
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: instrumentation handles invalid / missing request or url with traceId",
            timeout: 10000,
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                let traceCtx = appInsightsCore.getTraceCtx();
                let expectedTraceId = generateW3CId();
                let expectedSpanId = generateW3CId().substring(0, 16);
                traceCtx!.setTraceId(expectedTraceId);
                traceCtx!.setSpanId(expectedSpanId);

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;
                this._context.expectedTraceId = expectedTraceId;
                this._context.expectedSpanId = expectedSpanId;

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch(null, {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.equal(false, throwSpy.called, "We should not have failed internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.equal(expectedTraceId, dependencyFields[0].sysProperties!.trace.traceID, "system properties traceId");
                            Assert.equal(expectedSpanId, dependencyFields[0].sysProperties!.trace.parentID, "system properties spanId");

                            return fetch(undefined, null).then(() => {
                                // Assert
                                Assert.ok(fetchSpy.calledTwice, "createFetchRecord called once after using fetch");
                                Assert.equal(false, throwSpy.called, "We should still not have failed internally");
                                Assert.equal(2, dependencyFields.length, "trackDependencyDataInternal was called");
                                Assert.ok(dependencyFields[1].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                                Assert.equal(expectedTraceId, dependencyFields[1].sysProperties!.trace.traceID, "system properties traceId");
                                Assert.equal(expectedSpanId, dependencyFields[1].sysProperties!.trace.parentID, "system properties spanId");
                                
                            }, () => {
                                Assert.ok(false, "fetch failed!");
                                
                            });
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                            
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: instrumentation handles empty string",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                let traceCtx = appInsightsCore.getTraceCtx();

                let expectedsysProperties = {
                    trace: {
                        traceID: traceCtx.getTraceId(),
                        parentID: traceCtx.getSpanId()
                    } as any
                };

                if (!isNullOrUndefined(traceCtx.getTraceFlags())) {
                    expectedsysProperties.trace.traceFlags = traceCtx.getTraceFlags();
                }

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;
                this._context.fetchCalls = fetchCalls;

                return this._asyncQueue()
                    .add(() => {
                
                        // Act
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.equal(false, throwSpy.called, "We should not have failed internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.deepEqual(expectedsysProperties, dependencyFields[0].sysProperties, "no system properties");
                            Assert.equal(window.location.href.split("#")[0], dependencyFields[0].dependency.target, "Target is captured.");

                            // Assert that the HTTP method was preserved
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            Assert.equal("post", fetchCalls[0].init?.method, "Has post method");

                        }, () => {
                            Assert.ok(false, "fetch failed!");
                            
                        });
                    })
            }
        });

        this.testCase({
            name: "Fetch: instrumentation handles empty string with traceId",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let dependencyFields = hookTrackDependencyInternal(this._ajax);
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "", disableFetchTracking: false };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(appInsightsCore, "track")
                let throwSpy = this.sandbox.spy(appInsightsCore.logger, "throwInternal");
                let traceCtx = appInsightsCore.getTraceCtx();
                let expectedTraceId = generateW3CId();
                let expectedSpanId = generateW3CId().substring(0, 16);
                traceCtx!.setTraceId(expectedTraceId);
                traceCtx!.setSpanId(expectedSpanId);

                this._context.dependencyFields = dependencyFields;
                this._context.fetchSpy = fetchSpy;
                this._context.throwSpy = throwSpy;
                this._context.expectedTraceId = expectedTraceId;
                this._context.expectedSpanId = expectedSpanId;
                this._context.fetchCalls = fetchCalls;

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        
                        Assert.ok(fetchSpy.notCalled, "No fetch called yet");
                        return fetch("", {method: "post", [DisabledPropertyName]: false}).then(() => {
                            // Assert
                            Assert.ok(fetchSpy.calledOnce, "createFetchRecord called once after using fetch");
                            let data = fetchSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            Assert.equal(false, throwSpy.called, "We should not have failed internally");
                            Assert.equal(1, dependencyFields.length, "trackDependencyDataInternal was called");
                            Assert.ok(dependencyFields[0].dependency.startTime, "startTime was specified before trackDependencyDataInternal was called");
                            Assert.equal(expectedTraceId, dependencyFields[0].sysProperties!.trace.traceID, "system properties traceId");
                            Assert.equal(expectedSpanId, dependencyFields[0].sysProperties!.trace.parentID, "system properties spanId");
                            Assert.equal(window.location.href.split("#")[0], dependencyFields[0].dependency.target, "Target is captured.");

                            // Assert that the HTTP method was preserved
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            Assert.equal("post", fetchCalls[0].init?.method, "Has post method");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header should be present"); // AI
                            Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
            }
        });


        this.testCase({
            name: "Fetch: fetch keeps custom headers",
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve();
                    }, 0);
                });

                try {
                    this._ajax = new AjaxMonitor();
                    let appInsightsCore = new AppInsightsCore();
                    let coreConfig = {
                        instrumentationKey: "",
                        disableFetchTracking: false,
                        disableAjaxTracking: true
                    };
                    appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                    let fetchSpy = this.sandbox.spy(window, "fetch");

                    // Setup
                    let headers = new Headers();
                    headers.append('My-Header', 'Header field');
                    let init = {
                        method: 'get',
                        headers: headers
                    };
                    const url = 'http://localhost:9001/shared/';

                    let headerSpy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");

                    // Act
                    Assert.ok(fetchSpy.notCalled);
                    fetch(url, init);

                    // Assert
                    Assert.ok(fetchSpy.calledOnce);
                    Assert.ok(headerSpy.calledOnce);
                    Assert.deepEqual(init, headerSpy.returnValue || headerSpy.returnValues[0]);
                } catch (e) {
                    console && console.warn("Exception: " + e);
                    Assert.ok(false, e);
                }
            }
        });

        this.testCase({
            name: "Fetch: fetch keeps custom headers when correlation headers are discarded by dependencyListeners",
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve();
                    }, 0);
                });

                
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyListener((details: IDependencyListenerDetails) => {
                    return false;
                });
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "",
                    disableFetchTracking: false,
                    disableAjaxTracking: true
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(window, "fetch");

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                let init = {
                    method: 'get',
                    headers: headers
                };
                const url = 'http://localhost:9001/shared/';

                let headerSpy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");

                // Act
                Assert.ok(fetchSpy.notCalled);
                fetch(url, init);

                // Assert
                Assert.ok(fetchSpy.calledOnce);
                Assert.ok(headerSpy.calledOnce);
                Assert.deepEqual(init, headerSpy.returnValue || headerSpy.returnValues[0]);
            }
        });

        this.testCase({
            name: "Fetch: fetch keeps custom headers when correlation headers are discarded by dependencyListeners",
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve();
                    }, 0);
                });

                
                this._ajax = new AjaxMonitor();
                this._ajax.addDependencyListener((details: IDependencyListenerDetails) => {
                    return false;
                });
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "",
                    disableFetchTracking: false,
                    disableAjaxTracking: true
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let fetchSpy = this.sandbox.spy(window, "fetch");

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                let init = {
                    method: 'get',
                    headers: headers
                };
                const url = 'http://localhost:9001/shared/';

                let headerSpy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");

                // Act
                Assert.ok(fetchSpy.notCalled);
                fetch(url, init);

                // Assert
                Assert.ok(fetchSpy.calledOnce);
                Assert.ok(headerSpy.calledOnce);
                Assert.deepEqual(init, headerSpy.returnValue || headerSpy.returnValues[0]);
            }
        });

        this.testCase({
            name: "Fetch: should create and pass a traceparent header if ai and w3c is enabled with custom headers",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                return this._asyncQueue()
                    .add(() => {

                        // Setup
                        
                        let headers = new Headers();
                        headers.append('My-Header', 'Header field');
                        let init = {
                            method: 'get',
                            headers: headers
                        };
                        const url = 'http://localhost:9001/shared/';

                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        return fetch(url, init).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has("My-Header"), "My-Header should be present");
                            Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        if (trackSpy.called) {
                            Assert.ok(trackSpy.calledOnce, "track is called");
                            let data = trackSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            Assert.equal(".", id[id.length - 1]);
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        })

        this.testCase({
            name: "Fetch: should create and pass a traceparent header if ai and w3c is enabled with no init param",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";
                    
                const url = 'http://localhost:9001/shared/';

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        return fetch(url).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        if (trackSpy.called) {
                            Assert.ok(trackSpy.calledOnce, "track is called");
                            let data = trackSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            Assert.equal(".", id[id.length - 1]);
                            return true;
                        }

                        return false;
                    }, 'response received', 60, 1000))
            }
        });

        this.testCase({
            name: "Fetch: should create and pass a traceparent header if w3c only is enabled with custom headers",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                let init = {
                    method: 'get',
                    headers: headers
                };
                const url = 'http://localhost:9001/shared/';
                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url, init).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has("My-Header"), "My-Header should be present");
                            Assert.equal(false, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            Assert.equal(".", id[id.length - 1]);
                            return true;
                        }

                        return false;
                    }, 'response received', 60, 1000))
            }
        });

        this.testCase({
            name: "Fetch: should create and pass a traceparent header if w3c only is enabled with no init param",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;
                this._context["fetchCalls"] = fetchCalls;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Setup
                const url = 'http://localhost:9001/shared/';

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(false, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        if (trackSpy.called) {
                            Assert.ok(trackSpy.calledOnce, "track is called");
                            let data = trackSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            Assert.equal(".", id[id.length - 1]);
                            return true;
                        }

                        return false;
                    }, 'response received', 60, 1000))
            }
        })

        this.testCase({
            name: "Fetch: should create and pass a request header if AI only is enabled with custom headers",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;
                this._context["fetchCalls"] = fetchCalls;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                let init = {
                    method: 'get',
                    headers: headers
                };
                const url = 'http://localhost:9001/shared/';

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url, init).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has("My-Header"), "My-Header should be present");
                            Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(false, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                            
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        if (trackSpy.called) {
                            Assert.ok(trackSpy.calledOnce, "track is called");
                            let data = trackSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        })

        this.testCase({
            name: "Fetch: should create and pass a request header if AI only is enabled with no init param",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;
                this._context["fetchCalls"] = fetchCalls;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";
                // Setup
                const url = 'http://localhost:9001/shared/';

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            // Assert that both headers are sent
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.notEqual(undefined, headers, "has headers");
                            Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                            Assert.equal(false, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        if (trackSpy.called) {
                            Assert.ok(trackSpy.calledOnce, "track is called");
                            let data = trackSpy.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        })

        this.testCase({
            name: "Fetch: should add request headers to all valid argument variants",
            timeout: 10000,
            useFakeTimers: true,
            test: () => {
                this._context["fetchCalls"] = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    enableRequestHeaderTracking: true,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                headers.append("Authorization","Authorization");
                let init = {
                    method: 'get',
                    headers: headers
                };
                const url = "http://localhost:9001/shared/?sig=SECRET_REQUEST&visible=keep%20this";
                this.onDone(() => {
                    appInsightsCore.unload(false);
                    this._ajax = null;
                });

                return this._asyncQueue()
                    .add(() => {
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url);
                        fetch(url, {});
                        fetch(url, { headers: {} });
                        fetch(url, { headers: new Headers() });
                        fetch(url, { headers });
                        fetch(url, init);
                        fetch(new Request(url));
                        fetch(new Request(url, {}));
                        fetch(new Request(url, { headers: {} }));
                        fetch(new Request(url, { headers: new Headers() }));
                        fetch(new Request(url, { headers }));
                        fetch(new Request(url, init));
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        let fetchCalls = this._context["fetchCalls"] as IFetchArgs[];
                        Assert.ok(true, "Track: " + trackStub.args.length + " Fetch Calls: " + fetchCalls.length);
                        if (trackStub.called && trackStub.args.length === 12 && fetchCalls.length === 12) {
                            for (let lp = 0; lp < trackStub.args.length; lp++) {
                                let evtData = trackStub.args[lp][0];
                                this._checkFetchTraceId(evtData, "Fetch " + lp);
                                Assert.equal("GET http://localhost:9001/shared/?sig=REDACTED&visible=keep%20this",
                                    evtData.baseData.name, "Existing string and Request inputs still redact URL strings");
                                Assert.equal(-1, JSON.stringify(evtData.baseData).indexOf("SECRET_REQUEST"),
                                    "No sensitive query value reaches dependency telemetry");
                                Assert.equal(url, lp < 6 ? fetchCalls[lp].input : (fetchCalls[lp].input as Request).url,
                                    "Existing request handling leaves the original URL unchanged");
                                let properties = evtData.baseData.properties || {};
                                let trackHeaders = properties.requestHeaders || {};

                                Assert.notEqual(undefined, fetchCalls[lp].init, "Has init param");
                                let headers:Headers = fetchCalls[lp].init.headers as Headers;
                                Assert.notEqual(undefined, headers, "has headers");
                                switch (lp) {
                                case 4:
                                case 5:
                                case 10:
                                case 11:
                                    // All headers should be added to the init (2nd param) as this overrides
                                    // any headers on any request object
                                    Assert.equal(true, headers.has("My-Header"), "My-Header should be present");
                                    Assert.equal(true, headers.has("Authorization"), "Authorization should be present");
                                    Assert.equal("Header field", trackHeaders["my-header"], "my-header present in outbound event");
                                    Assert.equal(undefined, trackHeaders["Authorization"],"Authorization header should be ignored")
                                    break;
                                }

                                Assert.equal(true, headers.has(RequestHeaders.requestContextHeader), "requestContext header shoud be present");
                                Assert.equal(true, headers.has(RequestHeaders.requestIdHeader), "AI header shoud be present"); // AI
                                Assert.equal(true, headers.has(RequestHeaders.traceParentHeader), "W3c header should be present"); // W3C
                                Assert.equal(false, headers.has(RequestHeaders.traceStateHeader), "traceState should not be present in outbound event");

                                Assert.notEqual(undefined, trackHeaders[RequestHeaders.requestIdHeader], "RequestId present in outbound event");
                                Assert.notEqual(undefined, trackHeaders[RequestHeaders.requestContextHeader], "RequestContext present in outbound event");
                                Assert.notEqual(undefined, trackHeaders[RequestHeaders.traceParentHeader], "traceParent present in outbound event");
                                Assert.equal(undefined, trackHeaders[RequestHeaders.traceStateHeader], "traceState should not be present in outbound event");
                            }
                            return true;
                        }
                        this.clock.tick(1000);
                        return false;
                    }, 'response received', 60, 1000))
            }
        })

        this.testCase({
            name: "Fetch: should create unique spanId for traceparent header without modifying current trace context",
            test: () => {
                // Setup fetch hook to capture headers
                let fetchCalls: any[] = [];
                let hookFetch = (resolve) => {
                    fetchCalls.push = function() {
                        let result = Array.prototype.push.apply(this, arguments);
                        AITestClass.orgSetTimeout(function() {
                            resolve({
                                headers: new Headers(),
                                ok: true,
                                body: "ab",
                                bodyUsed: false,
                                redirected: false,
                                status: 200,
                                statusText: "Hello",
                                trailer: null,
                                type: "basic",
                                url: "http://localhost:9001/shared/",
                                clone: () => null,
                                arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
                                blob: () => Promise.resolve(new Blob()),
                                bytes: () => Promise.resolve(new Uint8Array()),
                                formData: () => Promise.resolve(new FormData()),
                                json: () => Promise.resolve({}),
                                text: () => Promise.resolve("ab")
                            } as unknown as Response);
                        }, 50);
                        return result;
                    };
                    return fetchCalls;
                };

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig: IConfiguration & IConfig = { 
                    instrumentationKey: "instrumentationKey", 
                    disableFetchTracking: false,
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C,
                            enableRequestHeaderTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // Use test hook to simulate the correct url location host to enable correlation headers
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Set up trace context with known values
                let traceCtx = appInsightsCore.getTraceCtx();
                let originalTraceId = generateW3CId();
                let originalSpanId = generateW3CId().substring(0, 16);
                traceCtx!.setTraceId(originalTraceId);
                traceCtx!.setSpanId(originalSpanId);

                // Verify initial state
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "Initial traceId should be set");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "Initial spanId should be set");

                // Mock fetch function to capture headers
                let originalFetch = window.fetch;
                let capturedHeaders: any[] = [];
                
                window.fetch = function(input: any, init?: any) {
                    capturedHeaders.push({
                        input: input,
                        init: init,
                        headers: init ? new Headers(init.headers || {}) : new Headers()
                    });
                    return Promise.resolve({
                        ok: true,
                        status: 200,
                        headers: new Headers(),
                        json: () => Promise.resolve({}),
                        text: () => Promise.resolve("response")
                    } as Response);
                };

                try {
                    // Act - make first fetch request (this should trigger header addition)
                    fetch("http://localhost:9001/shared/", {
                        method: "GET",
                        headers: { "Custom-Header": "Value1" }
                    });

                    // Act - make second fetch request  
                    fetch("https://localhost:9001/api/test", {
                        method: "POST", 
                        headers: { "Custom-Header": "Value2" }
                    });

                    // Verify trace context is unchanged
                    Assert.equal(originalTraceId, traceCtx!.getTraceId(), "TraceId should remain unchanged");
                    Assert.equal(originalSpanId, traceCtx!.getSpanId(), "SpanId should remain unchanged");

                    // We should have 2 captured fetch calls
                    Assert.equal(2, capturedHeaders.length, "Should have captured 2 fetch calls");

                    if (capturedHeaders.length >= 2) {
                        let firstHeaders = capturedHeaders[0].headers;
                        let secondHeaders = capturedHeaders[1].headers;

                        // Both should have traceparent headers if correlation is enabled
                        if (firstHeaders.has(RequestHeaders.traceParentHeader) && secondHeaders.has(RequestHeaders.traceParentHeader)) {
                            let firstTraceParent = firstHeaders.get(RequestHeaders.traceParentHeader);
                            let secondTraceParent = secondHeaders.get(RequestHeaders.traceParentHeader);
                            
                            let firstParts = firstTraceParent.split('-');
                            let secondParts = secondTraceParent.split('-');

                            if (firstParts.length === 4 && secondParts.length === 4) {
                                let firstSpanId = firstParts[2];
                                let secondSpanId = secondParts[2];

                                // Validate spanId isolation
                                Assert.notEqual(originalSpanId, firstSpanId, "First fetch spanId should differ from context");
                                Assert.notEqual(originalSpanId, secondSpanId, "Second fetch spanId should differ from context");
                                Assert.notEqual(firstSpanId, secondSpanId, "Each fetch should have unique spanId");
                                
                                // Validate traceId consistency
                                Assert.equal(originalTraceId, firstParts[1], "First fetch should use same traceId");
                                Assert.equal(originalTraceId, secondParts[1], "Second fetch should use same traceId");
                            }
                        }
                    }

                } finally {
                    // Restore original fetch
                    window.fetch = originalFetch;
                }

                // Final verification
                Assert.equal(originalTraceId, traceCtx!.getTraceId(), "TraceId should remain unchanged at end");
                Assert.equal(originalSpanId, traceCtx!.getSpanId(), "SpanId should remain unchanged at end");
            }
        })

        this.testCase({
            name: "Ajax: successful request, ajax monitor doesn't change payload",
            test: () => {
                var callback = this.sandbox.spy();
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);

                // Act
                var xhr = new XMLHttpRequest();
                xhr.onload = callback;
                xhr.open("GET", "example.com/bla");
                xhr.send();


                // Emulate response
                (<any>xhr).respond(200, { "Content-Type": "application/json" }, "bla");
                //Assert.ok((<any>ajaxMonitor)._trackAjaxAttempts === 1, "TrackAjax is called");

                // Assert
                var result = callback.args[0][0].target;
                Assert.ok(callback.called, "Ajax callback is called");
                Assert.equal("bla", result.responseText, "Expected result match");
                Assert.equal(200, result.status, "Expected 200 response code");
                Assert.equal(4, xhr.readyState, "Expected readyState is 4 after request is finished");
            }
        });

        this.testCase({
            name: "Ajax: custom onreadystatechange gets called",
            useFakeServer: true,
            useFakeTimers: true,
            test: () => {
                var onreadystatechangeSpy = this.sandbox.spy();
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // Act
                var xhr = new XMLHttpRequest();
                xhr.onreadystatechange = onreadystatechangeSpy;
                xhr.open("GET", "example.com/bla");
                xhr.send();

                Assert.ok(trackStub.notCalled, "track should not be called yet");

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                // Assert
                Assert.ok(trackStub.called, "TrackAjax is called");
                Assert.ok(onreadystatechangeSpy.callCount >= 4, "custom onreadystatechange should be called");
            }
        });

        this.testCase({
            name: "Ajax: 200 means success",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // Act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "example.com/bla");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {}, "");

                // Assert
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(true, data.success, "TrackAjax should receive true as a 'success' argument");
            }
        });

        this.testCase({
            name: "Ajax: non 200 means failure",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // Act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "example.com/bla");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(404, {}, "");

                // Assert
                let data = trackStub.args[0][0].baseData;
                Assert.equal("Ajax", data.type, "request is Ajax type");
                Assert.equal(false, data.success, "TrackAjax should receive false as a 'success' argument");
            }
        });

        [200, 201, 202, 203, 204, 301, 302, 303, 304].forEach((responseCode) => {
            this.testCase({
                name: "Ajax: test success http response code: " + responseCode,
                test: () => {
                    this.testAjaxSuccess(responseCode, true);
                }
            })
        });

        [400, 401, 402, 403, 404, 500, 501].forEach((responseCode) => {
            this.testCase({
                name: "Ajax: test failure http response code: " + responseCode,
                test: () => {
                    this.testAjaxSuccess(responseCode, false);
                }
            })
        });

        this.testCase({
            name: "Ajax: overriding ready state change handlers in all possible ways",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");
                var cb1 = this.sandbox.spy();
                var cb2 = this.sandbox.spy();
                var cb3 = this.sandbox.spy();
                var cb4 = this.sandbox.spy();
                var cb5 = this.sandbox.spy();
                var cb6 = this.sandbox.spy();
                var cb7 = this.sandbox.spy();

                // Act
                var xhr = new XMLHttpRequest();
                xhr.addEventListener("readystatechange", cb1);
                xhr.addEventListener("readystatechange", cb2);
                xhr.open("GET", "example.com/bla");
                xhr.onreadystatechange = cb3;
                xhr.addEventListener("readystatechange", cb4);
                xhr.addEventListener("readystatechange", cb5);
                xhr.send();
                xhr.addEventListener("readystatechange", cb6);
                xhr.addEventListener("readystatechange", cb7);

                Assert.ok(!trackStub.called, "TrackAjax should not be called yet");

                // Emulate response
                (<any>xhr).respond(404, {}, "");

                // Assert
                Assert.ok(trackStub.calledOnce, "TrackAjax should be called");
                Assert.ok(cb1.called, "callback 1 should be called");
                Assert.ok(cb2.called, "callback 2 should be called");
                Assert.ok(cb3.called, "callback 3 should be called");
                Assert.ok(cb4.called, "callback 4 should be called");
                Assert.ok(cb5.called, "callback 5 should be called");
                Assert.ok(cb6.called, "callback 6 should be called");
                Assert.ok(cb7.called, "callback 7 should be called");
            }
        });

        this.testCase({
            name: "Ajax: test ajax duration is calculated correctly",
            test: () => {
                var initialPerformance = window.performance;
                setBypassLazyCache(true);
                this._ajax = new AjaxMonitor();
                try {
                    // Mocking window performance (sinon doesn't have it).
                    // tick() is similar to sinon's clock.tick()
                    (<any>window).performance = <any>{
                        current: 0,

                        now: function () {
                            return this.current;
                        },

                        tick: function (ms: number) {
                            this.current += ms;
                        },

                        timing: initialPerformance.timing
                    };

                    let appInsightsCore = new AppInsightsCore();
                    let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                    appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                    var trackStub = this.sandbox.stub(appInsightsCore, "track");
                // tick to set the initial time be non zero
                    (<any>window.performance).tick(23);

                    // Act
                    var xhr = new XMLHttpRequest();
                    var clock = this.clock;
                    var expectedResponseDuration = 50;
                    xhr.onreadystatechange = () => {
                        if (xhr.readyState == 3) {
                            (<any>window.performance).tick(expectedResponseDuration);
                        }
                    }
                    xhr.open("GET", "example.com/bla");
                    xhr.send();
                    // Emulate response
                    (<any>xhr).respond(404, {}, "");

                    // Assert
                    Assert.ok(trackStub.calledOnce, "TrackAjax should be called");
                    let data = trackStub.args[0][0].baseData;
                    Assert.equal("Ajax", data.type, "It should be an XHR request");
                    Assert.ok(data.startTime);
                    Assert.equal(expectedResponseDuration, data.duration, "Ajax duration should match expected duration");
                } finally {
                    (<any>window.performance) = initialPerformance;
                }
            }
        });

        this.testCase({
            name: "Ajax: 2nd invocation of xhr.send doesn't cause send wrapper to execute 2nd time",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var spy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "example.com/bla");
                xhr.send();

                try {
                    xhr.send();
                } catch (e) { }

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");

                // Assert
                Assert.ok(spy.calledOnce, "sendPrefixInstrumentor/includeCorrelationHeaders should be called only once");
            }
        });

        this.testCase({
            name: "Ajax: 2nd invocation of xhr.send doesn't cause send wrapper to execute 2nd time even if after response",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var spy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");
                let trackSpy = this.sandbox.spy(appInsightsCore, "track")
                this._context["trackStub"] = trackSpy;

                // Act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "example.com/bla");
                xhr.send();

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");

                try {
                    xhr.send();
                } catch (e) { }

                // Assert
                Assert.ok(spy.calledOnce, "sendPrefixInstrumentor/includeCorrelationHeaders should be called only once");
            }
        });

        this.testCase({
            name: "Ajax: 2 invocation of xhr.open() doesn't cause send wrapper to execute 2nd time",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let ajaxDataId = (this._ajax as any)._ajaxDataId;

                // Act
                var xhr = new XMLHttpRequest();
                xhr.open("GET", "example.com/bla");

                Assert.ok(xhr[AJAX_DATA_CONTAINER], "Expecting the ajax data set the method");
                Assert.equal("GET", xhr[AJAX_DATA_CONTAINER].i[ajaxDataId].method, "Expecting the ajax data set the method");
                // Reset the method to something else
                xhr[AJAX_DATA_CONTAINER].i[ajaxDataId].method = "TEST";

                try {
                    xhr.open("GET", "example.com/bla");
                } catch (e) { }

                Assert.equal("TEST", xhr[AJAX_DATA_CONTAINER].i[ajaxDataId].method, "sendPrefixInstrumentor should be called only once");
            }
        });

        this.testCase({
            name: "Ajax: should create and pass a traceparent header if w3c is enabled",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var stub = this.sandbox.stub(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                // Assert that both headers are sent
                Assert.equal(true, stub.calledWith(RequestHeaders.requestIdHeader)); // AI
                Assert.equal(true, stub.calledWith(RequestHeaders.traceParentHeader)); // W3C

                // Emulate response so perf monitoring is cleaned up
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                var id = trackStub.args[0][0].baseData.id;
                Assert.equal("|", id[0]);
                Assert.equal(".", id[id.length - 1]);
            }
        });

        this.testCase({
            name: "Ajax: should create and pass a single traceparent header if w3c is enabled with multiple instances",
            test: () => {
                // Switch back to the "real" XMLHttpRequest so that the instrumentation hooks work
                this.useFakeServer = false;
                let _ajax2 = new AjaxMonitor();
                let appInsightsFirst = new AppInsightsCore();
                let coreConfig2 = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsFirst.initialize(coreConfig2, [_ajax2, new TestChannelPlugin()]);
                appInsightsFirst.getTraceCtx(true)?.setTraceId(generateW3CId());
                appInsightsFirst.getTraceCtx(true)?.setSpanId(strLeft(generateW3CId(), 16));
                let firstTraceId = appInsightsFirst.getTraceCtx()?.getTraceId();
                let firstSpanId = appInsightsFirst.getTraceCtx()?.getSpanId();

                const firstExpectedTraceParent = formatTraceParent(createTraceParent(firstTraceId, firstSpanId, 0x01));
                appInsightsFirst.track({ name: "Test1" });
                appInsightsFirst.flush(false);
                this.onDone(() => {
                    appInsightsFirst.unload(false);
                });

                // Use test hook to simulate the correct url location
                _ajax2["_currentWindowHost"] = "localhost:9001";


                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                appInsightsCore.getTraceCtx(true)?.setTraceId(generateW3CId());
                appInsightsCore.getTraceCtx(true)?.setSpanId(strLeft(generateW3CId(), 16));
                let coreTraceId = appInsightsCore.getTraceCtx()?.getTraceId();
                let coreSpanId = appInsightsCore.getTraceCtx()?.getSpanId();

                const coreExpectedTraceParent = formatTraceParent(createTraceParent(coreTraceId, coreSpanId, 0x01));
                appInsightsCore.track({ name: "Test2" });
                appInsightsCore.flush(false);

                Assert.notEqual(firstTraceId, coreTraceId, "Make sure that the traceId's are different");

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                return createPromise<void>((resolve) => {
                    // Act
                    var xhr = new XMLHttpRequest();
                    var spy = this.sandbox.spy(xhr, "setRequestHeader");
                    xhr.open("GET", "http://localhost:9001/shared/");
                    xhr.onload = () => {
                        try {
                            if (xhr && xhr.readyState === 4) {
                                resolve();
                            }
                        } catch (e) {
                            resolve();
                        }
                    };
                    xhr.onerror = () => {
                        resolve();
                    };
                    
                    xhr.send();

                    // Assert that both headers are sent and that it was only called by the first instances (3 headers one only)
                    Assert.equal(3, spy.callCount, "setRequestHeader called multiple times");
                    Assert.equal(true, spy.calledWith(RequestHeaders.requestIdHeader)); // AI
                    Assert.equal(true, spy.calledWith(RequestHeaders.traceParentHeader)); // W3C

                    // Assert that the W3C header is included
                    Assert.equal(RequestHeaders.traceParentHeader, spy.args[2][0], "Validate the actual header sent");
                    Assert.ok(spy.args[2][1].indexOf("00-" + firstTraceId) != -1, "Validate the actual header sent - actual: [" + spy.args[2][1] + "], expected parent [" + firstExpectedTraceParent + "] - alt: " + coreExpectedTraceParent);

                    Assert.equal(RequestHeaders.requestIdHeader, spy.args[0][0], "Validate the actual header sent");
                    Assert.ok(spy.args[0][1].indexOf("|" + firstTraceId + ".") != -1, "Validate the actual header sent - actual: [" + spy.args[0][1] + "], expected parent [" + firstExpectedTraceParent + "] - alt: " + coreExpectedTraceParent);
                    // Emulate response so perf monitoring is cleaned up
                });
            }
        });

        this.testCase({
            name: "Ajax: should not create and pass a traceparent header if correlationHeaderExcludePatterns set to exclude all",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    correlationHeaderExcludePatterns: [/.*/],
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                var trackStub = this.sandbox.stub(appInsightsCore, "track");

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var stub = this.sandbox.stub(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                // Assert that both headers are not sent
                Assert.equal(false, stub.calledWith(RequestHeaders.requestIdHeader)); // AI
                Assert.equal(false, stub.calledWith(RequestHeaders.traceParentHeader)); // W3C

                // Emulate response so perf monitoring is cleaned up
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
                var id = trackStub.args[0][0].baseData.id;
                Assert.equal("|", id[0]);
                Assert.equal(".", id[id.length - 1]);
            }
        });

        this.testCase({
            name: "Ajax: should create and only pass a traceparent header if w3c is enabled",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var stub = this.sandbox.stub(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                // Assert that the AI header was not included
                Assert.equal(false, stub.calledWith(RequestHeaders.requestIdHeader)); // AI
                // Assert that the W3C header is included
                Assert.equal(true, stub.calledWith(RequestHeaders.traceParentHeader)); // W3C

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
            }
        })

        this.testCase({
            name: "Ajax: should create and only pass AI is enabled",
            test: () => {
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var stub = this.sandbox.stub(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                // Assert that the AI header was not included
                Assert.equal(true, stub.calledWith(RequestHeaders.requestIdHeader)); // AI
                // Assert that the W3C header is included
                Assert.equal(false, stub.calledWith(RequestHeaders.traceParentHeader)); // W3C

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
            }
        })

        this.testCase({
            name: "Ajax DependencyListener: traceparent should use the default trace and span id's",
            test: () => {
                let allDetails: IDependencyListenerDetails[] = [];
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };

                let traceId: string;
                let spanId: string;

                this._ajax.addDependencyListener((details: IDependencyListenerDetails) => {
                    traceId = details.traceId;
                    spanId = details.spanId;
                    allDetails.push(details);
                });
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var spy = this.sandbox.spy(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                const expectedRequestId = "|" + traceId + "." + spanId;
                const expectedTraceParent = formatTraceParent(createTraceParent(traceId, spanId, 0x01));

                // Assert that the AI header was not included
                Assert.equal(true, spy.calledWith(RequestHeaders.requestIdHeader, expectedRequestId)); // AI
                Assert.equal(expectedRequestId, (xhr as FakeXMLHttpRequest).requestHeaders[RequestHeaders.requestIdHeader], "Validate the actual header sent");

                // Assert that the W3C header is included
                Assert.equal(true, spy.calledWith(RequestHeaders.traceParentHeader, expectedTraceParent)); // W3C
                Assert.equal(expectedTraceParent, (xhr as FakeXMLHttpRequest).requestHeaders[RequestHeaders.traceParentHeader], "Validate the actual header sent");

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
            }
        })

        this.testCase({
            name: "Ajax DependencyListener: traceparent should use the trace and span id's from listener values",
            test: () => {
                let allDetails: IDependencyListenerDetails[] = [];
                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };

                const traceId = generateW3CId();
                const spanId = generateW3CId().substr(0, 16);
                const expectedRequestId = "|" + traceId + "." + spanId;
                const expectedTraceParent = formatTraceParent(createTraceParent(traceId, spanId, 0x00));

                this._ajax.addDependencyListener((details: IDependencyListenerDetails) => {
                    details.traceId = traceId;
                    details.spanId = spanId;
                    details.traceFlags = 0x00;    
                    allDetails.push(details);
                });
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                // Act
                var xhr = new XMLHttpRequest();
                var spy = this.sandbox.spy(xhr, "setRequestHeader");
                xhr.open("GET", "http://www.example.com");
                xhr.send();

                // Assert that the AI header was not included
                Assert.equal(true, spy.calledWith(RequestHeaders.requestIdHeader, expectedRequestId)); // AI
                Assert.equal(expectedRequestId, (xhr as FakeXMLHttpRequest).requestHeaders[RequestHeaders.requestIdHeader], "Validate the actual header sent");

                // Assert that the W3C header is included
                Assert.equal(true, spy.calledWith(RequestHeaders.traceParentHeader, expectedTraceParent)); // W3C
                Assert.equal(expectedTraceParent, (xhr as FakeXMLHttpRequest).requestHeaders[RequestHeaders.traceParentHeader], "Validate the actual header sent - actual: [" + (xhr as FakeXMLHttpRequest).requestHeaders[RequestHeaders.traceParentHeader] + "], expected parent [" + expectedTraceParent + "]");

                // Emulate response
                (<any>xhr).respond(200, {"Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"}, "");
            }
        });
    }

    private testAjaxSuccess(responseCode: number, success: boolean) {
        this._ajax = new AjaxMonitor();
        let appInsightsCore = new AppInsightsCore();
        let coreConfig = { instrumentationKey: "instrumentationKey", extensionConfig: {"AjaxPlugin": {}}};
        appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
        var trackStub = this.sandbox.stub(appInsightsCore, "track");

        // Act
        var xhr = new XMLHttpRequest();
        xhr.open("GET", "example.com/bla");
        xhr.send();

        // Emulate response
        (<any>xhr).respond(responseCode, {}, "");

        // Assert
        let data = trackStub.args[0][0].baseData;
        Assert.equal("Ajax", data.type, "request is Ajax type");
        Assert.equal(success, data.success, "TrackAjax should receive " + success + " as a 'success' argument");
    }

    private _checkFetchTraceId(evtData:any, message:string) {
        Assert.notEqual(undefined, evtData, message + " - Must have track data");
        if (evtData) {
            let data = evtData.baseData;
            Assert.equal("Fetch", data.type, message + " - request is Fatch type");
            var id = data.id;
            Assert.equal("|", id[0], message + " - check id starts with |");
            Assert.equal(".", id[id.length - 1], message + " - check id ends with .");
        }
    }
}

export class AjaxPerfTrackTests extends AITestClass {

    private _fetch:any;
    private _ajax:AjaxMonitor;
    private _initialPerformance: Performance;
    private _perfEntries: PerformanceEntry[];
    private _context:any;

    constructor(name?: string, emulateIe?: boolean) {
        super(name, emulateIe);
        this.assertNoEvents = true;
        this.assertNoHooks = true;
        this.useFakeServer = false;
        this._perfEntries = [];
        this._context = {};
    }

    public addPerfEntry(entry:any) {
        this._perfEntries.push(entry);
    }

    public testInitialize() {
        this._context = {};
        this._fetch = getGlobalInst("fetch");

        let performance = getPerformance();
        if (performance && performance.clearResourceTimings) {
            // Make sure we don't pick up some elses value
            performance.clearResourceTimings();
        }

        let testThis = this;
        testThis._initialPerformance = performance;

        testThis._perfEntries = [];
        setBypassLazyCache(true);

        // Add polyfil / mock
        (<any>window).performance = {
            _current: 0,
            _tick: function (ms: number) {
                this._current += ms;
            },
            now: function() {
                return this._current;
            },
            getEntries: function() {
                return testThis._perfEntries;
            },
            getEntriesByName: function (name) {
                let result = [];
                testThis._perfEntries.forEach((entry) => {
                    if (entry.name === name) {
                        result.push(entry);
                    }
                });
                return result;
            },
            mark: function (name) {
                testThis.addPerfEntry({
                    entryType: "mark",
                    name: name,
                    startTime: this._current,
                    duration: 0
                });
            }
        }
    }

    public testFinishedCleanup(): void {
        if (this._ajax) {
            this._ajax.teardown();
            this._ajax = null;
        }
    }

    public testCleanup() {
        this._context = {};

        if (this._initialPerformance) {
            (<any>window).performance = this._initialPerformance;
            this._initialPerformance = null;
        }

        // Restore the real fetch
        window.fetch = this._fetch;
    }

    public registerTests() {

        this.testCase({
            name: "AjaxPerf: check that performance tracking is disabled for xhr requests by default",
            test: () => {
                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId"
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        var xhr = new XMLHttpRequest();

                        // trigger the request that should cause a track event once the xhr request is complete
                        xhr.open("GET", "http://localhost:9001/shared/");
                        xhr.send();
                        Assert.equal(false, markSpy.called, "The code should not have called mark()");
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Ajax", data.type, "request is Ajax type");
                            let props = data.properties || {};
                            Assert.equal(undefined, props.ajaxPerf, "Should contain properties perf object");
                            return true;
                        }
                        return false;
                    }, 'response received', 600, 1000))
            }
        });

        this.testCase({
            name: "AjaxPerf: check that performance tracking is included when enabled for xhr requests",
            test: () => {
                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        var xhr = new XMLHttpRequest();

                        // trigger the request that should cause a track event once the xhr request is complete
                        xhr.open("GET", "http://localhost:9001/shared/");
                        xhr.send();
                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                        this.addPerfEntry({
                            entryType: "resource",
                            initiatorType: "xmlhttprequest",
                            name: "http://localhost:9001/shared/",
                            startTime: getPerformance().now(),
                            duration: 10
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Ajax", data.type, "request is Ajax type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            if (props) {
                                let perf = props.ajaxPerf || {};
                                Assert.equal(10, perf.duration, "Duration exists - " + JSON.stringify(data));
                            }
                            return true;
                        }

                        return false;
                    }, 'response received', 600, 1000))
            }
        });

        this.testCase({
            name: "AjaxPerf: check that performance tracking is included when enabled for xhr requests with server timing",
            test: () => {
                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        var xhr = new XMLHttpRequest();

                        // trigger the request that should cause a track event once the xhr request is complete
                        xhr.open("GET", "http://localhost:9001/shared/");
                        xhr.send();
                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                        this.addPerfEntry({
                            entryType: "resource",
                            initiatorType: "xmlhttprequest",
                            name: "http://localhost:9001/shared/",
                            startTime: getPerformance().now(),
                            duration: 10,
                            serverTiming: [
                                { name: "cache", duration: 23.2, description: "Cache Read"},
                                { name: "db", duration: 53, description: ""},
                                { name: "app", duration: 47.2, description: ""},
                                { name: "dup", description: "dup1"},
                                { name: "dup", description: "dup2"},
                            ]
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Ajax", data.type, "request is Ajax type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            if (props) {
                                let perf = props.ajaxPerf || {};
                                Assert.equal(10, perf.duration, "Duration exists - " + JSON.stringify(data));
                                Assert.equal(23.2, perf.serverTiming.cache.duration, "Check that the server timing was set")
                                Assert.equal("Cache Read", perf.serverTiming.cache.description, "Check that the server timing was set")
                                Assert.equal("dup1;dup2", perf.serverTiming.dup.description, "Check that the server timing was set")
                            }
                            return true;
                        }

                        return false;
                    }, 'response received', 600, 1000))
            }
        });

        this.testCase({
            name: "AjaxPerf: check perf mark prefix is correctly set for multiple xhr requests",
            test: () => {
                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";
                this.onDone(() => {
                    appInsightsCore.unload(false);
                });
                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

                let xhr = new XMLHttpRequest();

                let resolve1Promise = createPromise<void>((resolve) => {
                    xhr.onreadystatechange = () => {
                        try {
                            if (xhr.readyState === 4) {
                                resolve();
                            }
                        } catch (e) {
                            resolve();
                        }
                    };

                    xhr.onerror = () => {
                        resolve();
                    };
                });

                var xhr2 = new XMLHttpRequest();
                let resolve2Promise = createPromise<void>((resolve) => {
                    xhr2.onreadystatechange = () => {
                        try {
                            if (xhr2.readyState === 4) {
                                resolve();
                            }
                        } catch (e) {
                            resolve();
                        }
                    };

                    xhr2.onerror = () => {
                        resolve();
                    };
                });

                return this._asyncQueue()
                    .add(() => {
                        // trigger the request that should cause a track event once the xhr request is complete
                        xhr.open("GET", "http://localhost:9001/shared/");
                        xhr.send();

                        xhr2.open("GET", "https://localhost:9001/anything");
                        xhr2.send();

                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                        let spyDetails = markSpy.args;
                        let prefix1 = spyDetails[0][0];
                        let prefix2 = spyDetails[1][0];
                        Assert.equal(prefix1.indexOf("ajaxData"), 0, "Prefix1 should start with 'ajaxData'");
                        Assert.equal(prefix2.indexOf("ajaxData"), 0, "Prefix2 should start with 'ajaxData'");

                        let ajaxCountOne = parseInt(prefix1.substring(prefix1.indexOf('#') + 1), 10);
                        let ajaxCountTwo = parseInt(prefix2.substring(prefix2.indexOf('#') + 1), 10);
                        Assert.equal(1, ajaxCountTwo-ajaxCountOne, "the count should increase by 1");
                    }).add(() => {
                        return createAllPromise([resolve1Promise, resolve2Promise]).then(() => {
                            // Wait a bit for the track to be called
                            return createTimeoutPromise(250).then(() => {
                                let trackStub = this._context["trackStub"] as SinonStub;
                                Assert.ok(trackStub.calledTwice, "track is called twice");
                            });
                        });
                    });
            }
        });


        this.testCase({
            name: "AjaxPerf: check that performance tracking is reported, even if the entry is missing when enabled for xhr requests",
            test: () => {
                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        var xhr = new XMLHttpRequest();
                        // trigger the request that should cause a track event once the xhr request is complete
                        xhr.open("GET", "http://localhost:9001/shared/");
                        xhr.send();
                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Ajax", data.type, "request is Ajax type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            if (props) {
                                let perf = props.ajaxPerf || {};
                                Assert.equal(true, !!perf.missing, "Performance was executed but browser did not populate the window.performance entries - " + JSON.stringify(data));
                            }
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        });

        this.testCase({
            name: "AjaxPerf: check that performance tracking is disabled for fetch requests by default",
            test: () => {

                 hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve();
                    }, 0);
                });

                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId"
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                this.onDone(() => {
                    appInsightsCore.unload(false);
                });

                let trackSpy = this.sandbox.spy(appInsightsCore, "track");
                this._context["trackStub"] = trackSpy;
                return this._asyncQueue()
                    .add(() => {

                        // Send fetch request that should trigger a track event when complete
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch("http://localhost:9001/shared/", {method: "post",  }).then((value) => {
                            this._context["fetchComplete"] = true;
                            return value;
                        });
                        Assert.equal(false, markSpy.called, "The code should not have called been mark()");
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (this._context["fetchComplete"]) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            Assert.equal(undefined, props.ajaxPerf, "No performance data should exist");
                            return true;
                        }

                        return false;
                    }, 'response received', 60, 1000))
            }
        });

        this.testCase({
            name: "AjaxPerf: check that performance tracking is included for fetch requests when enabled",
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            disableFetchTracking: false,
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                let trackSpy = this.sandbox.spy(appInsightsCore, "track");
                this._context["trackStub"] = trackSpy;

                return this._asyncQueue()
                    .add(() => {
                        // Send fetch request that should trigger a track event when complete
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch("http://localhost:9001/shared/", {method: "post" });
                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                    }).add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            window.console && window.console.warn("Performance Entries: " + window.performance.getEntries().length);

                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            if (props) {
                                let perf = props.ajaxPerf || {};
                                if (perf.missing) {
                                    Assert.equal(true, !!perf.missing, "Performance was executed but browser did not populate the window.performance entries - " + JSON.stringify(data));
                                } else {
                                    Assert.notEqual(undefined, perf.duration, "Duration exists - " + JSON.stringify(data));
                                }
                            }
                            return true;
                        }

                        return false;
                    }, 'response received', 30, 1000))
            }
        });


        arrForEach([1, 2, 0], (lookupAttempt) => {
            this.testCase({
                name: "AjaxPerf: AWS-signed fetches match original resource URLs on lookup " + lookupAttempt,
                useFakeTimers: true,
                test: () => {
                    const responses: { resolve: (value: Response) => void; reject: (reason: any) => void }[] = [];
                    const fetchCalls = this.hookFetch<Response>((resolve, reject) => responses.push({ resolve, reject }));
                    const performance = getPerformance();
                    let lookups = 0;
                    let resources: PerformanceResourceTiming[] = [];
                    this.sandbox.stub(performance, "getEntries").callsFake(() => {
                        lookups++;
                        return this._perfEntries.concat(lookupAttempt && lookups >= lookupAttempt ? resources : []);
                    });
                    const otherContexts: any[] = [];
                    const hookCallbacks = {
                        rsp: (details) => {
                            const ctx = details.ctx();
                            ctx.perfRequestUrl = "another hook's lookup key";
                            otherContexts.push(ctx);
                        }
                    };
                    // Exercise hooks registered both before and after the dependency monitor.
                    let otherHook = lookupAttempt === 2 ? InstrumentFunc(getGlobal(), "fetch", hookCallbacks) : null;
                    this.onDone(() => otherHook && otherHook.rm());
                    this._ajax = new AjaxMonitor();
                    const core = new AppInsightsCore();
                    core.initialize({
                        instrumentationKey: "instrumentation_key",
                        extensionConfig: {
                            [this._ajax.identifier]: {
                                disableFetchTracking: false,
                                enableAjaxPerfTracking: true,
                                maxAjaxPerfLookupAttempts: 2,
                                ajaxPerfLookupDelay: 1
                            }
                        }
                    }, [this._ajax, new TestChannelPlugin()]);
                    this.onDone(() => {
                        core.unload(false);
                        this._ajax = null;
                    });
                    const trackSpy = this.sandbox.spy(core, "track");
                    const recordSpy = this.sandbox.spy(this._ajax, "includeCorrelationHeaders");
                    otherHook = otherHook || InstrumentFunc(getGlobal(), "fetch", hookCallbacks);
                    const base = "http://localhost:9001/api/s3?X-Amz-Algorithm=AWS4-HMAC-SHA256";
                    const redacted = base + "&X-Amz-Credential=REDACTED&X-Amz-Security-Token=REDACTED&X-Amz-Signature=REDACTED";
                    for (let i = 0; i < 5; i++) {
                        const redact = i !== 2;
                        const perfEnabled = i !== 3;
                        core.config.redactUrls = redact;
                        core.config.extensionConfig[this._ajax.identifier].enableAjaxPerfTracking = perfEnabled;
                        this.clock.tick(1);
                        lookups = 0;
                        const url = base + "&X-Amz-Credential=SECRET_CREDENTIAL&X-Amz-Security-Token=SECRET_TOKEN"
                            + "&X-Amz-Signature=SECRET_" + i;
                        const decoy = base + "&X-Amz-Credential=SECRET_CREDENTIAL&X-Amz-Security-Token=SECRET_TOKEN"
                            + "&X-Amz-Signature=SECRET_DECOY";
                        let response: Response;
                        let error: any;
                        const input = i === 1 ? new Request(url, { method: "POST" }) : url;
                        fetch(input).then((value) => response = value, (reason) => error = reason);
                        const record = recordSpy.lastCall.args[0] as any;
                        Assert.equal(redact ? redacted : url, record.requestUrl, "Fetch record retains configured URL redaction");
                        Assert.equal(false, "perfRequestUrl" in record, "The original lookup URL is not exposed on the record");
                        // Keep a different signature inside the lookup window to detect matching by redacted URL or path alone.
                        this.addPerfEntry({ entryType: "resource", initiatorType: "fetch", name: decoy,
                            startTime: performance.now(), duration: 999, transferSize: 9999 });
                        if (redact) {
                            this.addPerfEntry({ entryType: "resource", initiatorType: "fetch", name: url + "2",
                                startTime: performance.now(), duration: 998, transferSize: 9998 });
                            this.addPerfEntry({ entryType: "resource", initiatorType: "fetch", name: url.slice(0, -1),
                                startTime: performance.now(), duration: 997, transferSize: 9997 });
                        }
                        resources = [{ entryType: "resource", initiatorType: "fetch", name: url,
                            startTime: performance.now(), duration: 10 + i, transferSize: 123 + i,
                            encodedBodySize: 80 + i, decodedBodySize: 100 + i,
                            requestStart: 1, responseStart: 4, responseEnd: 8 } as PerformanceResourceTiming];
                        const expectedResponse = new Response("", { status: 200 });
                        const expectedError = new Error("Expected fetch rejection");
                        if (i === 4) {
                            responses[i].reject(expectedError);
                        } else {
                            responses[i].resolve(expectedResponse);
                        }
                        if (perfEnabled && lookupAttempt !== 1) {
                            Assert.equal(i, trackSpy.callCount, "Telemetry waits for the original URL's resource timing entry");
                            this.clock.tick(1);
                        }
                        if (i === 4) {
                            Assert.strictEqual(expectedError, error, "Fetch preserves the original rejection");
                        } else {
                            Assert.strictEqual(expectedResponse, response, "Fetch still returns the original response");
                        }
                        Assert.equal(i + 1, trackSpy.callCount, "Each signed fetch is tracked once");
                        Assert.strictEqual(input, fetchCalls[i].input, "The underlying fetch receives the original signed input");
                        if (i === 1) {
                            Assert.equal(url, (input as Request).url, "The Request URL remains unchanged");
                            Assert.equal("POST", (input as Request).method, "The Request method remains unchanged");
                        }
                        Assert.equal("another hook's lookup key", otherContexts[i].perfRequestUrl,
                            "Performance lookup does not read or clear another hook's context");
                        Assert.equal(redact ? redacted : url, record.requestUrl, "Resource lookup does not expose the original URL");
                        Assert.equal(false, "perfRequestUrl" in record, "Resource lookup does not add fields to the record");
                        const data = trackSpy.lastCall.args[0].baseData;
                        Assert.equal((i === 1 ? "POST " : "GET ") + (redact ? redacted : url), data.name,
                            "Dependency name respects the existing request method and URL redaction");
                        if (redact) {
                            Assert.equal(-1, JSON.stringify(trackSpy.lastCall.args[0]).indexOf("SECRET_"),
                                "The original lookup URL is never copied into telemetry");
                        }
                        if (perfEnabled) {
                            Assert.equal(lookupAttempt || 2, lookups, "Lookup completes or exhausts the configured retry count");
                            const perf = data.properties.ajaxPerf;
                            if (lookupAttempt) {
                                Assert.equal(undefined, perf.missing, "Signed URL matching does not exhaust lookup retries");
                                Assert.equal(10 + i, perf.duration,
                                    "The correct signature's timing is used, not a decoy or earlier request");
                                Assert.equal(123 + i, perf.transferSize, "Transfer size is retained");
                                Assert.equal(80 + i, perf.encodedBodySize, "Encoded size is retained");
                                Assert.equal(100 + i, perf.decodedBodySize, "Decoded size is retained");
                                Assert.equal("00:00:00.004", perf.response, "Response timing is retained");
                            } else {
                                Assert.equal(2, perf.missing, "A missing entry reports the exhausted retries");
                                Assert.equal(undefined, perf.duration, "A different signature's resource entry is not used");
                            }
                        } else {
                            Assert.equal(0, lookups, "Disabling performance tracking at runtime skips resource lookup");
                            Assert.equal(undefined, data.properties.ajaxPerf, "No performance data is added while disabled");
                        }
                    }

                    if (lookupAttempt) {
                        core.config.redactUrls = true;
                        core.config.extensionConfig[this._ajax.identifier].enableAjaxPerfTracking = true;
                        this.clock.tick(1);
                        const urls = [base + "&X-Amz-Signature=SECRET_FIRST", base + "&X-Amz-Signature=SECRET_SECOND"];
                        const results: Response[] = [];
                        arrForEach(urls, (url, i) => {
                            fetch(url).then((value) => results[i] = value);
                        });
                        resources = urls.map((url, i) => ({ entryType: "resource", initiatorType: "fetch", name: url,
                            startTime: performance.now(), duration: 20 + i, transferSize: 200 + i } as PerformanceResourceTiming));
                        lookups = lookupAttempt;
                        arrForEach([1, 0], (index, i) => {
                            const response = new Response("", { status: 200 });
                            responses[5 + index].resolve(response);
                            Assert.strictEqual(response, results[index], "Overlapping fetches preserve their own responses");
                            Assert.equal(6 + i, trackSpy.callCount, "Each overlapping fetch is tracked once");
                            const data = trackSpy.lastCall.args[0].baseData;
                            Assert.equal(20 + index, data.properties.ajaxPerf.duration,
                                "Out-of-order completion matches this request's original lookup key");
                            Assert.equal(200 + index, data.properties.ajaxPerf.transferSize, "Request-specific size is preserved");
                            Assert.equal(-1, JSON.stringify(data).indexOf("SECRET_"), "Overlapping telemetry stays redacted");
                            Assert.equal("another hook's lookup key", otherContexts[5 + index].perfRequestUrl,
                                "Overlapping requests do not modify another hook's state");
                        });
                    }
                }
            });
        });

        this.testCase({
            name: "AjaxPerf: check that performance tracking is included for fetch requests when enabled when the fetch has a delayed promise",
            test: () => {
                hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 500);
                });

                let performance = getPerformance();
                let markSpy = this.sandbox.spy(performance, "mark");

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            disableFetchTracking: false,
                            enableAjaxPerfTracking: true
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "www.example.com";

                let trackSpy = this.sandbox.spy(appInsightsCore, "track");
                this._context["trackStub"] = trackSpy;

                return this._asyncQueue()
                    .add(() => {
                        // Send fetch request that should trigger a track event when complete
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch("http://localhost:9001/shared/", { method: "post" });
                        Assert.equal(true, markSpy.called, "The code should have called been mark()");
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            window.console && window.console.warn("Performance Entries: " + window.performance.getEntries().length);

                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fetch type");
                            let props = data.properties;
                            Assert.notEqual(undefined, props, "Should contain properties");
                            if (props) {
                                Assert.notEqual(undefined, props.ajaxPerf, "Perf detail exists");
                                let perf = props.ajaxPerf || {};
                                if (perf.missing) {
                                    Assert.equal(true, !!perf.missing, "Performance was executed but browser did not populate the window.performance entries - " + JSON.stringify(data));
                                } else {
                                    Assert.notEqual(undefined, perf.duration, "Duration exists - " + JSON.stringify(data));
                                }
                            }
                            return true;
                        }
                        return false;
                    }, 'response received', 600, 1000))
            }
        });

        this.testCase({
            name: "Fetch: should not create and pass correlation header if correlationHeaderExcludePatterns set to exclude all.",
            timeout: 10000,
            test: () => {
                let fetchCalls = hookFetch((resolve) => {
                    AITestClass.orgSetTimeout(function() {
                        resolve({
                            headers: new Headers(),
                            ok: true,
                            body: null,
                            bodyUsed: false,
                            redirected: false,
                            status: 200,
                            statusText: "Hello",
                            trailer: null,
                            type: "basic",
                            url: "http://localhost:9001/shared/"
                        });
                    }, 0);
                });

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    disableFetchTracking: false,
                    disableAjaxTracking: false,
                    correlationHeaderExcludePatterns: [/.*/],
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId",
                            distributedTracingMode: DistributedTracingModes.AI_AND_W3C
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                let trackSpy = this.sandbox.spy(appInsightsCore, "track");
                this._context["trackStub"] = trackSpy;
                this._context["fetchCalls"] = fetchCalls;

                // Use test hook to simulate the correct url location
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Setup
                let headers = new Headers();
                headers.append('My-Header', 'Header field');
                let init = {
                    method: 'get',
                    headers
                };
                const url = 'http://localhost:9001/shared/';

                return this._asyncQueue()
                    .add(() => {
                        // Act
                        Assert.ok(trackSpy.notCalled, "No fetch called yet");
                        fetch(url, init).then(() => {
                            // Assert
                            Assert.ok(trackSpy.called, "The request was not tracked");
                            Assert.equal(1, fetchCalls.length);
                            Assert.notEqual(undefined, fetchCalls[0].init, "Has init param");
                            let headers:Headers = fetchCalls[0].init.headers as Headers;
                            Assert.equal(true, headers.has("My-Header"), "My-Header should be present");
                            Assert.equal(false, headers.has(RequestHeaders.requestIdHeader), "Correlation header - AI header should be excluded"); // AI
                            Assert.equal(false, headers.has(RequestHeaders.traceParentHeader), "Correlation header - W3c header should be excluded"); // W3C
                        }, () => {
                            Assert.ok(false, "fetch failed!");
                        });
                    })
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let trackStub = this._context["trackStub"] as SinonStub;
                        if (trackStub.called) {
                            Assert.ok(trackStub.calledOnce, "track is called");
                            let data = trackStub.args[0][0].baseData;
                            Assert.equal("Fetch", data.type, "request is Fatch type");
                            var id = data.id;
                            Assert.equal("|", id[0]);
                            Assert.equal(".", id[id.length - 1]);
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        });
    }
}

export class AjaxFrozenTests extends AITestClass {

    private _fetch:any;
    private _xmlHttpRequest:XMLHttpRequest;
    private _ajax:AjaxMonitor;
    private _context:any;

    constructor(name?: string, emulateIe?: boolean) {
        super(name, emulateIe);
        this.assertNoEvents = true;
        this.assertNoHooks = true;

        this.useFakeServer = false;
        this._context = {};
    }

    public testInitialize() {
        this._context = {};
        this._fetch = getGlobalInst("fetch");
        this._xmlHttpRequest = getGlobalInst("XMLHttpRquest)");
    }

    public testFinishedCleanup(): void {
        if (this._ajax) {
            this._ajax.teardown();
            this._ajax = null;
        }
    }

    public testCleanup() {
        this._context = {};

        // Restore the real fetch
        window.fetch = this._fetch;
        if (this._xmlHttpRequest) {
            getGlobal()["XMLHttpRequest"] = this._xmlHttpRequest;
        }
    }

    public registerTests() {

        this.testCase({
            name: "AjaxFrozenTests: check for prevent extensions",
            test: () => {
                Object.preventExtensions(XMLHttpRequest);
                Object.freeze(XMLHttpRequest);
                let reflect:any = getGlobalInst("Reflect");
                if (reflect) {
                    reflect.preventExtensions(XMLHttpRequest);
                }

                this._ajax = new AjaxMonitor();
                let appInsightsCore = new AppInsightsCore();
                let coreConfig = {
                    instrumentationKey: "instrumentationKey",
                    extensionConfig: {
                        "AjaxDependencyPlugin": {
                            appId: "appId"
                        }
                    }
                };
                appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
                this._ajax["_currentWindowHost"] = "localhost:9001";

                // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
                this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");
                this._context["throwSpy"] = this.sandbox.spy(appInsightsCore.logger, "throwInternal");

                // Act
                var xhr = new XMLHttpRequest();

                // Make sure the instance can't be changed
                Object.preventExtensions(xhr);
                Object.freeze(xhr);
                if (reflect) {
                    reflect["preventExtensions"](xhr);
                }

                // trigger the request that should cause a track event once the xhr request is complete
                xhr.open("GET", "http://localhost:9001/shared/");
                xhr.send();

                return this._asyncQueue()
                    .add(PollingAssert.asyncTaskPollingAssert(() => {
                        let throwSpy = this._context["throwSpy"] as SinonStub;
                        if (throwSpy.called) {
                            Assert.ok(throwSpy.calledOnce, "track is called");
                            let message = throwSpy.args[0][2];
                            Assert.notEqual(-1, message.indexOf("Failed to monitor XMLHttpRequest"));
                            let data = throwSpy.args[0][3];
                            Assert.notEqual(-1, data.exception.indexOf("Cannot add property _ajaxData"));
                            return true;
                        }
                        return false;
                    }, 'response received', 60, 1000))
            }
        });
        
        // This is currently a manual test as we don't have hooks / mocks defined to automated this today
        // this.testCaseAsync({
        //     name: "AjaxFrozenTests: check frozen prototype",
        //     stepDelay: 10,
        //     steps: [ () => {
        //         Object.preventExtensions(XMLHttpRequest.prototype);
        //         Object.freeze(XMLHttpRequest.prototype);
        //         let reflect:any = getGlobalInst("Reflect");
        //         if (reflect) {
        //             reflect.preventExtensions(XMLHttpRequest.prototype);
        //         }

        //         this._ajax = new AjaxMonitor();
        //         let appInsightsCore = new AppInsightsCore();
        //         let coreConfig = {
        //             instrumentationKey: "instrumentationKey",
        //             extensionConfig: {
        //                 "AjaxDependencyPlugin": {
        //                     appId: "appId"
        //                 }
        //             }
        //         };
        //         let testThis = this;
        //         appInsightsCore.initialize(coreConfig, [this._ajax, new TestChannelPlugin()]);
        //         appInsightsCore.addNotificationListener({
        //             eventsSent: (events: ITelemetryItem[]) => {
        //                 testThis._context["_eventsSent"] = events;
        //             }
        //         });
        //         this._ajax["_currentWindowHost"] = "localhost:9001";

        //         // Used to "wait" for App Insights to finish initializing which should complete after the XHR request
        //         this._context["trackStub"] = this.sandbox.stub(appInsightsCore, "track");

        //         // Act
        //         var xhr = new XMLHttpRequest();

        //         // Make sure the instance can't be changed
        //         Object.preventExtensions(xhr);
        //         Object.freeze(xhr);
        //         if (reflect) {
        //             reflect["preventExtensions"](xhr);
        //         }

        //         // trigger the request that should cause a track event once the xhr request is complete
        //         xhr.open("GET", "http://localhost:9001/shared/");
        //         xhr.send();
        //         appInsightsCore.track({
        //             name: "Hello World!"
        //         });
        //     }]
        //     .concat(PollingAssert.createPollingAssert(() => {
        //         let trackStub = this._context["trackStub"] as SinonStub;
        //         if (trackStub.called) {
        //             Assert.ok(trackStub.calledOnce, "track is called");
        //             let data = trackStub.args[0][0].baseData;
        //             Assert.equal("Ajax", data.type, "request is Ajax type");
        //             let props = data.properties || {};
        //             Assert.equal(undefined, props.ajaxPerf, "Should contain properties perf object");
        //             return true;
        //         }

        //         return false;
        //     }, 'response received', 600, 1000) as any)
        // });

    }
}



