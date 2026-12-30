// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { AITestClass, Assert } from "@microsoft/ai-test-framework";
import * as browser from "@microsoft/opentelemetry-browser";
import { createAsyncAllPromise, createAsyncPromise, createAsyncResolvedPromise, doAwait, IPromise } from "@nevware21/ts-async";
import { arrForEach, objKeys } from "@nevware21/ts-utils";
import { context, propagation, ROOT_CONTEXT, trace, TraceFlags } from "@opentelemetry/api";
import * as pako from "pako";
import { ApplicationInsights } from "../../../src/shim/ApplicationInsights";
import { translateConfig } from "../../../src/shim/configuration";
import { eventRecord, exceptionRecord, traceRecord } from "../../../src/shim/logRecords";

const CONNECTION = "InstrumentationKey=00000000-0000-4000-8000-000000000001;IngestionEndpoint=https://shim.invalid";

/** Tests live with AISKU, which owns the legacy facade, rather than in the distro. */
export class ApplicationInsightsShimTests extends AITestClass {
    private _clients: ApplicationInsights[] = [];
    private _requests: any[] = [];

    constructor() {
        super("ApplicationInsightsShimTests");
    }

    public testInitialize() {
        this._clients = [];
        this._requests = [];
        this.useFakeServer = false;
        this._requests = this.hookFetch((resolve) => {
            resolve(new Response("{}", { status: 200 }));
        });
        this.sandbox.stub(console, "warn");
    }

    public testFinishedCleanup() {
        // Also runs when an assertion fails: prevent a client from retaining observers or queues.
        arrForEach(this._clients, (client) => {
            client.unload();
        });
        context.disable();
        propagation.disable();
        trace.disable();
    }

    private _client(config: any = { connectionString: CONNECTION }): ApplicationInsights {
        const client = new ApplicationInsights({ config });
        this._clients.push(client);
        return client;
    }

    private _records(): any[] {
        let result: any[] = [];
        arrForEach(this._requests, (request) => {
            // Internal exporter health metrics use a separate endpoint, not the application's destination.
            if (String(request.input).indexOf("https://shim.invalid/") === 0) {
                // Modern browsers gzip the exporter's UTF-8 JSON envelope array.
                const body = request.init.body;
                const bytes = typeof body !== "string" && body[0] === 31 && body[1] === 139 ? pako.ungzip(body) : body;
                const text = typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes);
                result = result.concat(JSON.parse(text));
            }
        });
        return result;
    }

    private _finish(client: ApplicationInsights, check: () => void): IPromise<void> {
        return client.flush().then(() => {
            check();
        }).finally(() => client.unload().then(() => undefined));
    }

    private _mockRuntime(): any {
        const runtime: any = { logger: { emit: this.sandbox.spy() } };
        const pending = createAsyncPromise<any>((resolve, reject) => {
            runtime.resolve = resolve;
            runtime.reject = reject;
        });
        runtime.started = createAsyncPromise<void>((resolve) => {
            this.sandbox.stub(browser, "useMicrosoftOpenTelemetry").callsFake((config) => {
                config.instrumentations[0].setLoggerProvider({ getLogger: () => runtime.logger });
                resolve();
                return pending;
            });
        });
        let closed: () => void;
        runtime.closed = createAsyncPromise<void>((resolve) => {
            closed = resolve;
        });
        runtime.handle = {
            updateCfg: this.sandbox.stub().callsFake(() => createAsyncResolvedPromise(undefined)),
            forceFlush: this.sandbox.stub().callsFake(() => createAsyncResolvedPromise(undefined)),
            shutdown: this.sandbox.stub().callsFake(() => {
                closed();
                return createAsyncResolvedPromise(undefined);
            })
        };
        return runtime;
    }

    public registerTests() {
        this.testCase({
            name: "Immediate legacy calls export in order, preserving dimensions, measurements, severity and exception details",
            test: () => {
                const client = this._client();
                Assert.strictEqual(client, client.loadAppInsights(), "load returns the client immediately");
                Assert.strictEqual(client, client.loadAppInsights(), "repeated load is idempotent");
                const event = {
                    name: "legacy event",
                    properties: { label: "original", numericDimension: 42, collision: "property" },
                    measurements: { collision: 8, invalid: Infinity }
                };
                client.trackEvent(event, { secondArg: true, extraMeasure: 7, collision: 9 });
                event.name = "mutated after tracking";
                client.trackTrace({ message: "verbose message", severityLevel: 0 });
                client.trackException({ error: new TypeError("legacy exception"), severityLevel: 3 });
                return this._finish(client, () => {
                    const records = this._records();
                    Assert.equal(3, records.length, "only the three manual records are exported");
                    Assert.equal("EventData", records[0].data.baseType, "event envelope");
                    Assert.equal("legacy event", records[0].data.baseData.name, "tracking takes a snapshot");
                    Assert.deepEqual({ label: "original", numericDimension: "42", secondArg: "true" },
                        records[0].data.baseData.properties, "dimensions are strings");
                    Assert.deepEqual({ collision: 9, extraMeasure: 7 }, records[0].data.baseData.measurements, "measurement precedence");
                    Assert.equal("MessageData", records[1].data.baseType, "trace envelope");
                    Assert.equal(0, records[1].data.baseData.severityLevel, "verbose severity is preserved");
                    Assert.equal("ExceptionData", records[2].data.baseType, "exception envelope");
                    Assert.equal("TypeError", records[2].data.baseData.exceptions[0].typeName, "exception type");
                    Assert.equal("legacy exception", records[2].data.baseData.exceptions[0].message, "exception message");
                    Assert.equal(3, records[2].data.baseData.severityLevel, "error severity");
                });
            }
        });

        this.testCase({
            name: "Timed events export the elapsed milliseconds as a legacy property and consume the timer",
            test: () => {
                let now = Date.now();
                this.sandbox.stub(Date, "now").callsFake(() => now);
                const client = this._client();
                client.startTrackEvent("before load");
                client.loadAppInsights();
                client.stopTrackEvent("before load");
                client.startTrackEvent(" ");
                client.startTrackEvent("__proto__");
                now += 10;
                client.startTrackEvent("__proto__");
                now += 25;
                const properties = { label: "original", duration: "ignored" };
                client.stopTrackEvent("__proto__", properties, { count: 2, duration: 999 });
                client.stopTrackEvent("__proto__");
                Assert.equal("ignored", properties.duration, "caller properties were not mutated");
                properties.label = "mutated after stopping";

                return this._finish(client, () => {
                    const records = this._records();
                    Assert.equal(1, records.length, "only the completed timer exported an event");
                    const warnings = (console.warn as any).args.map((args) => args[0]).join(" ");
                    Assert.ok(warnings.indexOf("before loadAppInsights") !== -1, "pre-load calls warn");
                    Assert.ok(warnings.indexOf("requires a non-empty event name") !== -1, "invalid names warn");
                    Assert.ok(warnings.indexOf("restarting its timer") !== -1, "duplicate starts warn");
                    Assert.ok(warnings.indexOf("without a matching start") !== -1, "unmatched stops warn");
                    const data = records[0].data.baseData;
                    Assert.equal("EventData", records[0].data.baseType, "timed events export as custom events");
                    Assert.equal("__proto__", data.name, "event names do not collide with timer store properties");
                    Assert.deepEqual({ label: "original", duration: "25" }, data.properties, "elapsed duration is a string property");
                    Assert.deepEqual({ count: 2 }, data.measurements, "other measurements are preserved");
                });
            }
        });

        this.testCase({
            name: "Event timers are bounded and free a slot when stopped",
            test: () => {
                const client = this._client().loadAppInsights();
                for (let index = 0; index < 100; index++) {
                    client.startTrackEvent("pending-" + index);
                }
                client.startTrackEvent("overflow");
                client.stopTrackEvent("pending-0");
                client.stopTrackEvent("overflow");
                client.startTrackEvent("reused slot");
                client.stopTrackEvent("reused slot");
                return this._finish(client, () => {
                    Assert.deepEqual(["pending-0", "reused slot"], this._records().map((record) => record.data.baseData.name),
                        "overflow timer did not start and a completed timer freed capacity");
                });
            }
        });

        this.testCase({
            name: "Clients can time the same event independently and unload drops unfinished timers",
            test: () => {
                let now = Date.now();
                this.sandbox.stub(Date, "now").callsFake(() => now);
                const first = this._client().loadAppInsights();
                const second = this._client({ connectionString: CONNECTION.replace("000000000001", "000000000002") }).loadAppInsights();
                first.startTrackEvent("shared name");
                now += 10;
                second.startTrackEvent("shared name");
                now += 20;
                first.stopTrackEvent("shared name");
                first.startTrackEvent("unfinished");
                return first.flush().then(() => first.unload()).then(() => {
                    first.stopTrackEvent("unfinished");
                    now += 5;
                    second.stopTrackEvent("shared name");
                    return this._finish(second, () => {
                        const records = this._records();
                        Assert.deepEqual(["shared name", "shared name"], records.map((record) => record.data.baseData.name),
                            "only completed timers exported");
                        Assert.deepEqual(["30", "25"], records.map((record) => record.data.baseData.properties.duration),
                            "each instance used its own start time");
                        Assert.notEqual(records[0].iKey, records[1].iKey, "events reached separate instances");
                    });
                });
            }
        });

        this.testCase({
            name: "Manual page views preserve legacy fields and snapshot caller input",
            test: () => {
                const client = this._client().loadAppInsights();
                const page = {
                    name: "Manual page",
                    uri: "https://example.test/manual?sig=private-value",
                    refUri: "https://user:private-password@example.test/referrer",
                    startTime: new Date("2026-01-02T03:04:05.000Z"),
                    properties: { label: "original", duration: 100, "url.full": "https://example.test/ignored" },
                    measurements: { count: 2, duration: 200 }
                };
                client.trackPageView(page, { duration: 1234, "browser.page_view.id": "spoofed" });
                client.trackPageView();
                Assert.equal(100, page.properties.duration, "caller duration is unchanged");
                page.properties.label = "mutated";
                return this._finish(client, () => {
                    const records = this._records();
                    Assert.deepEqual(["PageViewData", "PageViewData"], records.map((record) => record.data.baseType),
                        "each manual call exports one page view");
                    const data = records[0].data.baseData;
                    Assert.equal("Manual page", data.name, "explicit name is preserved");
                    Assert.ok(data.url.indexOf("https://example.test/manual") === 0, "custom fields cannot change the URL");
                    Assert.ok(data.referredUri.indexOf("example.test/referrer") !== -1, "referrer is preserved");
                    const exported = JSON.stringify(data);
                    Assert.equal(-1, exported.indexOf("private-value"), "known sensitive URL query values are redacted");
                    Assert.equal(-1, exported.indexOf("private-password"), "referrer credentials are redacted");
                    Assert.equal("00:00:00.1000000", data.duration, "page property duration takes precedence over custom duration");
                    Assert.equal(page.startTime.toISOString(), records[0].time, "explicit page start time is preserved");
                    Assert.equal("original", data.properties.label, "properties are captured at call time");
                    Assert.deepEqual({ count: 2 }, data.measurements, "duration is consumed, not duplicated as a measurement");
                    Assert.notEqual("spoofed", data.id, "custom fields cannot set the page-view ID");
                    Assert.equal(document.title || location.href, records[1].data.baseData.name, "omitted name uses the current page title");
                    Assert.equal(location.href, records[1].data.baseData.url, "omitted URL defaults to the current location");
                    Assert.equal(document.referrer, records[1].data.baseData.referredUri, "omitted referrer uses the document referrer");
                    Assert.equal(undefined, (records[1].tags || {})["ai.operation.name"], "fallback names do not set operation names");
                    Assert.equal(undefined, records[1].data.baseData.duration, "omitted duration is not synthesized");
                });
            }
        });

        this.testCase({
            name: "Page timers are isolated, restart on duplicate names, and discard unfinished timers on unload",
            test: () => {
                let now = Date.now();
                this.sandbox.stub(Date, "now").callsFake(() => now);
                const first = this._client().loadAppInsights();
                const second = this._client().loadAppInsights();
                const url = "https://example.test/timed";
                first.startTrackPage("__proto__");
                now += 10;
                second.startTrackPage("__proto__");
                now += 15;
                first.startTrackPage("__proto__");
                const restartedAt = now;
                now += 25;
                const properties = { label: "timed", duration: "ignored" };
                first.stopTrackPage("__proto__", url, properties, { count: 3 });
                first.stopTrackPage("__proto__", url);
                first.startTrackPage("unfinished");
                Assert.equal("ignored", properties.duration, "caller properties are unchanged");
                return first.flush().then(() => first.unload()).then(() => {
                    first.stopTrackPage("unfinished", url);
                    second.stopTrackPage("__proto__", url);
                    return this._finish(second, () => {
                        const records = this._records();
                        Assert.deepEqual(["PageViewData", "PageViewData"], records.map((record) => record.data.baseType),
                            "only matched timers export page views");
                        Assert.deepEqual(["00:00:00.0250000", "00:00:00.0400000"],
                            records.map((record) => record.data.baseData.duration), "each instance records its own elapsed time");
                        Assert.equal(new Date(restartedAt).toISOString(), records[0].time, "timed page uses the timer's start timestamp");
                        Assert.equal("__proto__", records[0].data.baseData.name, "names do not collide with timer store properties");
                        Assert.equal(url, records[0].data.baseData.url, "stop URL is used");
                        Assert.equal("timed", records[0].data.baseData.properties.label, "custom dimension is preserved");
                        Assert.equal(3, records[0].data.baseData.measurements.count, "custom measurement is preserved");
                    });
                });
            }
        });

        this.testCase({
            name: "Page timers are bounded and omitted arguments use the document title and location",
            test: () => {
                const client = this._client().loadAppInsights();
                for (let index = 0; index < 100; index++) {
                    client.startTrackPage("pending-" + index);
                }
                client.startTrackPage("overflow");
                client.stopTrackPage("pending-0");
                client.stopTrackPage("overflow");
                client.startTrackPage();
                client.stopTrackPage();
                return this._finish(client, () => {
                    const records = this._records();
                    Assert.deepEqual(["pending-0", document.title || location.href], records.map((record) => record.data.baseData.name),
                        "a completed timer frees capacity and omitted names match by document title");
                    Assert.equal(location.href, records[1].data.baseData.url, "omitted URL uses the current location");
                });
            }
        });

        this.testCase({
            name: "Collection defaults stay manual-only and unsupported settings fail closed without logging values",
            test: () => {
                const warnings: string[] = [];
                const warn = (message: string) => {
                    warnings.push(message);
                };
                const config = { connectionString: CONNECTION, isStorageUseDisabled: true, disableCookiesUsage: true };
                const translated = translateConfig({ connectionString: CONNECTION }, warn);
                Assert.deepEqual({ enabled: false }, translated.storage, "storage is off");
                Assert.deepEqual({ enabled: false }, translated.userContext, "identity is off");
                Assert.deepEqual({ enabled: false }, translated.session, "sessions are off");
                Assert.deepEqual({ enabled: false }, translated.pageView, "page views are off");
                Assert.deepEqual([], translated.spanProcessors, "trace collection is off");
                Assert.equal(false, translateConfig(config, warn).storage.enabled, "legacy opt-outs also block storage");
                config.connectionString = "changed";
                Assert.equal(CONNECTION, translated.azureMonitor.connectionString, "translation snapshots configuration");
                arrForEach([
                    null, [], {}, { connectionString: " " },
                    { connectionString: CONNECTION, disableTelemetry: true },
                    { connectionString: CONNECTION, disableCookiesUsage: "yes" },
                    { connectionString: CONNECTION, cookieCfg: { enabled: false, domain: "not logged" } },
                    { connectionString: CONNECTION, autoTrackPageVisitTime: true },
                    { connectionString: CONNECTION, samplingPercentage: NaN },
                    { connectionString: CONNECTION, samplingPercentage: 50, secret: "not logged" }
                ], (invalid) => {
                    Assert.equal(undefined, translateConfig(invalid as any, warn), "invalid or unsupported configuration is off");
                });
                Assert.equal(-1, warnings.join(" ").indexOf("not logged"), "diagnostics never echo values");
                const client = this._client({ connectionString: CONNECTION, disableTelemetry: true }).loadAppInsights();
                client.trackEvent({ name: "not sent" });
                return this._finish(client, () => Assert.equal(0, this._records().length, "disabled telemetry is never exported"));
            }
        });

        this.testCase({
            name: "Legacy key, route collection, cookie settings, sampling and beacon policy translate at startup",
            test: () => {
                const key = CONNECTION.split(";")[0];
                const warn = () => {};
                const config = {
                    instrumentationKey: key.split("=")[1], enableAutoRouteTracking: true, autoTrackPageVisitTime: true,
                    isCookieUseDisabled: true, cookieCfg: { enabled: false }, samplingPercentage: 0, onunloadDisableBeacon: true
                };
                const translated = translateConfig(config, warn);
                Assert.deepEqual({ enabled: true, autoTrackPageVisitTime: true }, translated.pageView, "page views are explicitly opted in");
                Assert.equal(false, translated.storage.enabled, "page visits cannot enable persistence");
                Assert.equal(false, translated.userContext.enabled, "page views do not enable anonymous identity");
                Assert.strictEqual(0, translated.samplingPercentage, "zero is preserved");
                Assert.deepEqual({ connectionString: key, disableBeacon: true }, translated.azureMonitor, "legacy key and beacon policy map");
                Assert.equal(CONNECTION, translateConfig({ ...config, connectionString: CONNECTION }, warn).azureMonitor.connectionString,
                    "explicit connection string wins");
                Assert.equal(undefined, translateConfig({ ...config, connectionString: "" }, warn), "invalid destination does not fall back");
                Assert.equal(undefined, translateConfig({ instrumentationKey: key + ";Location=invalid" }, warn), "keys cannot inject fields");
            }
        });

        this.testCase({
            name: "Route tracking opts into page views without adding managed identity or sessions",
            test: () => {
                const client = this._client({
                    connectionString: CONNECTION, enableAutoRouteTracking: true, isStorageUseDisabled: true, cookieCfg: { enabled: false }
                }).loadAppInsights();
                client.trackEvent({ name: "manual with route tracking" });
                return this._finish(client, () => {
                    const records = this._records();
                    Assert.ok(records.some((record) => record.data.baseType === "PageViewData"), "the initial page view is collected");
                    Assert.ok(records.some((record) => record.data.baseType === "EventData"), "manual records are still collected");
                    arrForEach(records, (record) => {
                        const tags = record.tags || {};
                        Assert.equal(undefined, tags["ai.user.id"], "no managed user ID");
                        Assert.equal(undefined, tags["ai.session.id"], "no managed session ID");
                    });
                });
            }
        });

        arrForEach([true, false], (trackVisitTime) => {
            this.testCase({
                name: "SPA navigation exports a second page view with visit timing " + (trackVisitTime ? "enabled" : "omitted"),
                timeout: 20000,
                test: () => {
                    const initialUrl = location.href;
                    const state = history.state;
                    const nextUrl = new URL(initialUrl);
                    nextUrl.searchParams.set("shim-test-route", "next");
                    const manualUrl = "https://example.test/manual-route";
                    const config = { connectionString: CONNECTION, enableAutoRouteTracking: true };
                    const client = this._client(trackVisitTime ? { ...config, autoTrackPageVisitTime: true } : config).loadAppInsights();
                    const pageViews = () => this._records().filter((record) => record.data.baseType === "PageViewData");
                    const restoreHistory = () => {
                        history.replaceState(state, "", initialUrl);
                    };
                    const cleanup = () => client.unload().then(restoreHistory, (error) => {
                        restoreHistory();
                        throw error;
                    });

                    return client.flush().then(() => {
                        Assert.deepEqual([initialUrl], pageViews().map((record) => record.data.baseData.url), "initial page view exported");
                        client.trackPageView({ name: "Manual route", uri: manualUrl });
                        // replaceState exercises same-document navigation without leaving a history entry behind.
                        history.replaceState(state, "", nextUrl.href);
                        return createAsyncPromise<void>((resolve, reject) => {
                            // The distro waits for paint and idle, with a 10-second cap for soft navigation.
                            const deadline = Date.now() + 12000;
                            function check() {
                                client.flush().then(() => {
                                    if (pageViews().some((record) => record.data.baseData.url === nextUrl.href)) {
                                        resolve();
                                    } else if (Date.now() >= deadline) {
                                        reject(new Error("Timed out waiting for the SPA page view to export."));
                                    } else {
                                        setTimeout(check, 50);
                                    }
                                }).then(undefined, reject);
                            }
                            check();
                        });
                    }).then(() => {
                        Assert.deepEqual([initialUrl, manualUrl, nextUrl.href], pageViews().map((record) => record.data.baseData.url),
                            "manual tracking and one SPA navigation each add a distinct page view");
                        const visits = this._records().filter((record) => record.data.baseType === "MetricData" &&
                            record.data.baseData.metrics.some((metric) => metric.name === "PageVisitTime"));
                        Assert.equal(trackVisitTime ? 1 : 0, visits.length, "visit timing is opt-in");
                        if (trackVisitTime && visits.length) {
                            const data = visits[0].data.baseData;
                            const metric = data.metrics.filter((item) => item.name === "PageVisitTime")[0];
                            Assert.equal(initialUrl, data.properties.PageUrl, "visit duration belongs to the previous page");
                            Assert.ok(typeof metric.value === "number" && isFinite(metric.value) && metric.value >= 0,
                                "visit duration is a finite elapsed time");
                        }
                    }).then(cleanup, (error) => cleanup().then(() => {
                        throw error;
                    }));
                }
            });
        });

        this.testCase({
            name: "Live sampling updates affect later events and invalid patches cannot partially apply",
            test: () => {
                const client = this._client({ connectionString: CONNECTION, samplingPercentage: 0 }).loadAppInsights();
                client.trackEvent({ name: "startup sampled out" });
                return client.flush().then(() => {
                    Assert.equal(0, this._records().length, "startup sampling was applied");
                    return client.updateCfg({ samplingPercentage: 100, isStorageUseDisabled: false } as any);
                }).then(() => {
                    Assert.ok(false, "startup-only update must reject");
                }, () => {
                    client.trackEvent({ name: "still sampled out" });
                    return client.flush();
                }).then(() => {
                    Assert.equal(0, this._records().length, "rejected patch did not change sampling");
                    return client.updateCfg({ samplingPercentage: undefined });
                }).then(() => {
                    client.trackEvent({ name: "after reset" });
                    return this._finish(client, () => {
                        const records = this._records();
                        Assert.equal(1, records.length, "only the record after resetting sampling was sent");
                        Assert.equal("after reset", records[0].data.baseData.name, "sampling reset restored collection");
                    });
                });
            }
        });

        this.testCase({
            name: "Runtime beacon updates snapshot the patch during startup and reject after unload",
            test: () => {
                const runtime = this._mockRuntime();
                const client = this._client().loadAppInsights();
                const patch = { onunloadDisableBeacon: true };
                const update = client.updateCfg(patch);
                patch.onunloadDisableBeacon = false;
                return runtime.started.then(() => {
                    Assert.equal(0, runtime.handle.updateCfg.callCount, "waits for the handle");
                    runtime.resolve(runtime.handle);
                    return update;
                }).then(() => {
                    Assert.deepEqual({ onunloadDisableBeacon: true }, runtime.handle.updateCfg.firstCall.args[0], "captured the patch");
                    return client.unload();
                }).then(() => {
                    return client.updateCfg({ onunloadDisableBeacon: false }).then(() => {
                        Assert.ok(false, "unloaded client must reject");
                    }, () => {
                        Assert.equal(1, runtime.handle.updateCfg.callCount, "unloaded client never delegates");
                    });
                });
            }
        });

        this.testCase({
            name: "Unsupported explicit ingestion endpoints drop telemetry instead of falling back",
            test: () => {
                const key = CONNECTION.split(";")[0];
                const proxy = "http://private-proxy.invalid";
                const warn = () => {};
                arrForEach([
                    "", "/relative", "https://", "ftp://localhost", proxy, "http://localhost.invalid",
                    "https://bad host", "https://bad%20host",
                    "https://bad\thost", "https://bad\nhost", "https://bad\rhost",
                    "https://shim.invalid/path?key=value", "https://shim.invalid/path#fragment",
                    "https://shim.invalid/path?", "https://shim.invalid/path#",
                    "https://shim.invalid; InGeStIoNeNdPoInT = " + proxy
                ], (endpoint) => {
                    const connectionString = key + ";IngestionEndpoint=" + endpoint;
                    Assert.equal(undefined, translateConfig({ connectionString }, warn), "unsupported explicit endpoint is rejected");
                });
                arrForEach([
                    ";EndpointSuffix=", ";EndpointSuffix=bad host", ";EndpointSuffix=bad%20host", ";EndpointSuffix=bad\thost",
                    ";EndpointSuffix=applicationinsights.azure.cn;Location=bad location",
                    ";EndpointSuffix=applicationinsights.azure.cn;Location=bad%20location",
                    ";EndpointSuffix=applicationinsights.azure.cn;Location=bad\nlocation",
                    ";EndpointSuffix=applicationinsights.azure.cn?key=value"
                ], (fields) => {
                    Assert.equal(undefined, translateConfig({ connectionString: key + fields }, warn), "invalid suffix-derived destination is rejected");
                });
                arrForEach([";BadField", ";=value"], (fields) => {
                    const connectionString = key + fields + ";IngestionEndpoint=https://shim.invalid";
                    Assert.equal(undefined, translateConfig({ connectionString }, warn), "malformed pairs cannot bypass an explicit destination");
                });
                arrForEach([
                    "", "; ;", ";EndpointSuffix=applicationinsights.azure.cn", ";IngestionEndpoint=https://shim.invalid/path%3Fkey%23tag",
                    "; InGeStIoNeNdPoInT = http://localhost:3000 ", ";IngestionEndpoint=http://localhost.:3000",
                    ";IngestionEndpoint=http://127.0.0.2:3000", ";IngestionEndpoint=http://[::1]:3000",
                    ";EndpointSuffix=bad host;IngestionEndpoint=https://shim.invalid",
                    ";IngestionEndpoint=" + proxy + ";IngestionEndpoint=https://shim.invalid"
                ], (fields) => {
                    const connectionString = key + fields;
                    const translated = translateConfig({ connectionString }, warn);
                    Assert.equal(connectionString, translated && translated.azureMonitor.connectionString, "supported destination is unchanged");
                });
                const operations: IPromise<void>[] = [];
                arrForEach([proxy, "https://shim.invalid/path?key=value", "https://shim.invalid/path#fragment"], (endpoint) => {
                    const client = this._client({ connectionString: key + ";IngestionEndpoint=" + endpoint }).loadAppInsights();
                    client.trackEvent({ name: "must not fall back" });
                    operations.push(this._finish(client, () => {}));
                });
                return createAsyncAllPromise(operations).then(() => {
                    Assert.equal(0, this._requests.length, "neither the proxy nor the fallback destination receives a request");
                    const warnings = (console.warn as any).args.join(" ");
                    Assert.ok(warnings.indexOf("Invalid IngestionEndpoint") !== -1, "invalid destination is diagnosed");
                    Assert.equal(-1, warnings.indexOf(proxy), "diagnostics do not echo the endpoint");
                });
            }
        });

        this.testCase({
            name: "Reserved fields cannot change telemetry type, sampling or identity and exception fields survive the attribute limit",
            test: () => {
                const warn = () => {};
                const properties: any = { "user.id": "custom identity", "exception.message": "not the message" };
                for (let idx = 0; idx < 130; idx++) {
                    properties[String(idx)] = "value";
                }
                const record = exceptionRecord({ exception: new Error("kept"), properties },
                    { "microsoft.sample_rate": 10 }, warn);
                Assert.equal("kept", record.attributes["exception.message"], "exception message is protected");
                Assert.equal(undefined, record.attributes["user.id"], "identity is not promoted");
                Assert.equal(undefined, record.attributes["microsoft.sample_rate"], "sampling is not promoted");
                Assert.equal(128, objKeys(record.attributes).length, "three exception fields plus 125 custom keys");
                arrForEach(["exception", "browser.page_view", "browser.navigation", "browser.console", "browser.page_visit"], (name) => {
                    Assert.equal(undefined, eventRecord({ name }, null, warn), "reserved event name is rejected");
                });
                arrForEach([0, 1, 2, 3, 4], (value) => {
                    Assert.equal([5, 9, 13, 17, 21][value], traceRecord({ message: "message", severityLevel: value }, null, warn)
                        .severityNumber, "legacy severity mapping");
                });
                Assert.equal(undefined, traceRecord({ message: "message", severityLevel: 1.5 }, null, warn).severityNumber,
                    "invalid severity omitted");
            }
        });

        this.testCase({
            name: "Invalid and unsupported calls do not prevent subsequent telemetry or expose payloads",
            test: () => {
                const client = this._client();
                client.trackEvent({ name: "before load" });
                client.loadAppInsights();
                client.trackEvent({ name: "exception" });
                client.trackEvent(null);
                client.trackException({});
                client.trackTrace({ message: null });
                client.trackEvent({ name: "wrong destination", iKey: "private destination" });
                client.trackTrace({ message: "wrong destination", iKey: "private destination" });
                client.trackPageView({ name: "wrong destination", iKey: "private destination" });
                client.trackDependencyData({ target: "sensitive.invalid" });
                client.trackMetric({ name: "unsupported" });
                client.trackEvent({ name: "still works" });
                return this._finish(client, () => {
                    Assert.equal(1, this._records().length, "only valid supported telemetry exports");
                    const warnings = (console.warn as any).args.join(" ");
                    Assert.ok(warnings.indexOf("unsupported") !== -1, "unsupported features are diagnosed");
                    Assert.equal(-1, warnings.indexOf("sensitive.invalid"), "payload is not echoed");
                    Assert.equal(-1, warnings.indexOf("private destination"), "per-item routing values are not echoed");
                });
            }
        });

        this.testCase({
            name: "Configuration is captured at load and later destination or collection-policy mutations are ignored",
            test: () => {
                const config = { connectionString: CONNECTION, disableTelemetry: false };
                const client = this._client(config).loadAppInsights();
                config.connectionString = CONNECTION.replace("000000000001", "000000000002");
                config.disableTelemetry = true;
                client.trackEvent({ name: "original destination" });
                const disabledConfig = { connectionString: CONNECTION, disableTelemetry: true };
                const disabled = this._client(disabledConfig).loadAppInsights();
                disabledConfig.disableTelemetry = false;
                disabled.trackEvent({ name: "must remain disabled" });
                return createAsyncAllPromise([client.flush(), disabled.flush()]).then(() => {
                    client.trackEvent({ name: "post-initialization update ignored" });
                    return this._finish(client, () => {
                        const records = this._records();
                        Assert.equal(2, records.length, "only the initially enabled client exports");
                        arrForEach(records, (record) => {
                            Assert.equal("00000000-0000-4000-8000-000000000001", record.iKey, "original destination retained");
                        });
                    });
                }).finally(() => disabled.unload().then(() => undefined));
            }
        });

        this.testCase({
            name: "Direct Error and string exceptions and wrapped strings retain legacy messages",
            test: () => {
                const client = this._client().loadAppInsights();
                const error = new Error("Wrapped String Exception");
                client.trackException(error, { origin: "direct" });
                client.trackException("Direct String Exception");
                client.trackException({ exception: "String Exception" as any, severityLevel: 3 });
                client.trackException("connection string failed");
                return this._finish(client, () => {
                    const records = this._records();
                    Assert.equal(4, records.length, "all exception forms export");
                    Assert.equal("ExceptionData", records[0].data.baseType, "direct Error is an exception");
                    Assert.equal("Wrapped String Exception", records[0].data.baseData.exceptions[0].message, "direct Error message");
                    Assert.equal(error.stack, records[0].data.baseData.exceptions[0].stack, "original Error stack");
                    Assert.equal("direct", records[0].data.baseData.properties.origin, "custom property on direct Error");
                    Assert.equal("ExceptionData", records[1].data.baseType, "direct string is an exception");
                    Assert.equal("string: Direct String Exception", records[1].data.baseData.exceptions[0].message, "legacy string prefix");
                    Assert.equal("String Exception", records[2].data.baseData.exceptions[0].message, "wrapped string has no prefix");
                    Assert.equal(3, records[2].data.baseData.severityLevel, "wrapped string retains severity");
                    Assert.equal("connection string failed", records[3].data.baseData.exceptions[0].message,
                        "legacy formatting skips the prefix when the message contains the type name");
                });
            }
        });

        this.testCase({
            name: "Auto-exception type, stack and id survive translation through the real exporter",
            test: () => {
                const client = this._client().loadAppInsights();
                client.trackException({
                    id: "legacy-id",
                    exception: {
                        message: "auto exception", typeName: "CustomError", stackDetails: { src: "raw", obj: ["first", "second"] },
                        url: "", lineNumber: 1, columnNumber: 2, error: null
                    }
                });
                return this._finish(client, () => {
                    const data = this._records()[0].data.baseData;
                    Assert.equal("CustomError", data.exceptions[0].typeName, "auto-exception type");
                    Assert.equal("first\nsecond", data.exceptions[0].stack, "auto-exception stack");
                    Assert.equal("legacy-id", data.properties.id, "exception id retained as a custom property");
                });
            }
        });

        this.testCase({
            name: "Buffered telemetry keeps its call-site context instead of the startup completion context",
            test: () => {
                const runtime = this._mockRuntime();
                const client = this._client().loadAppInsights();
                const parent = trace.setSpanContext(ROOT_CONTEXT, {
                    traceId: "12345678901234567890123456789012", spanId: "1234567890123456", traceFlags: TraceFlags.SAMPLED
                });
                const active = this.sandbox.stub(context, "active").returns(parent);
                client.trackEvent({ name: "buffered" });
                active.returns(ROOT_CONTEXT);
                return runtime.started.then(() => {
                    runtime.resolve(runtime.handle);
                    return this._finish(client, () => {
                        Assert.strictEqual(parent, runtime.logger.emit.args[0][0].context, "call-site context retained");
                    });
                });
            }
        });

        this.testCase({
            name: "Startup rejection drops queued telemetry and lifecycle operations still complete",
            test: () => {
                const runtime = this._mockRuntime();
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                return runtime.started.then(() => {
                    runtime.reject(new Error("private startup details"));
                    return this._finish(client, () => {
                        Assert.equal(0, runtime.logger.emit.callCount, "failed startup never drains");
                        Assert.ok((console.warn as any).args.join(" ").indexOf("Could not start telemetry") !== -1, "actionable warning");
                        Assert.equal(-1, (console.warn as any).args.join(" ").indexOf("private startup details"), "error not echoed");
                    });
                });
            }
        });

        this.testCase({
            name: "Unload during startup waits for late shutdown and discards the queue",
            useFakeTimers: true,
            test: () => {
                const runtime = this._mockRuntime();
                let finishShutdown: () => void;
                const shutdown = createAsyncPromise<void>((resolve) => {
                    finishShutdown = resolve;
                });
                runtime.handle.shutdown.returns(shutdown);
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                let unloaded = false;
                this.clock.tick(50);
                const pending = client.unload();
                pending.then(() => {
                    unloaded = true;
                });
                Assert.strictEqual(pending, client.unload(), "unload shares the same promise");
                this.clock.tick(50);
                Assert.equal(false, unloaded, "waits for the in-flight handle");
                runtime.resolve(runtime.handle);
                this.clock.tick(50);
                Assert.equal(1, runtime.handle.shutdown.callCount, "late pipeline shutdown starts once");
                Assert.equal(false, unloaded, "waits for shutdown to finish");
                finishShutdown();
                this.clock.tick(50);
                Assert.equal(true, unloaded, "unload finishes after shutdown");
                Assert.equal(0, runtime.logger.emit.callCount, "cancelled queue never drains");
                Assert.equal(1, runtime.handle.shutdown.callCount, "late pipeline is disposed only once");
            }
        });

        this.testCase({
            name: "A delayed startup timer cannot extend the queue deadline and a late pipeline is cleaned up",
            test: () => {
                const runtime = this._mockRuntime();
                let now = Date.now();
                this.sandbox.stub(Date, "now").callsFake(() => now);
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                return runtime.started.then(() => {
                    now += 50001;
                    client.trackEvent({ name: "too late" });
                    runtime.resolve(runtime.handle);
                    return runtime.closed.then(() => this._finish(client, () => {
                        Assert.equal(0, runtime.logger.emit.callCount, "expired queue never drains");
                        Assert.equal(1, runtime.handle.shutdown.callCount, "late pipeline disposed");
                    }));
                });
            }
        });

        this.testCase({
            name: "A backwards clock cannot prevent the startup timer from dropping queued telemetry and releasing flush",
            useFakeTimers: true,
            test: () => {
                const runtime = this._mockRuntime();
                let now = Date.now();
                this.sandbox.stub(Date, "now").callsFake(() => now);
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                let flushed = false;
                client.flush(true, () => {
                    flushed = true;
                });
                this.clock.tick(50);
                now -= 60000;
                this.clock.tick(50000);
                Assert.equal(true, flushed, "elapsed timer releases flush even when the wall clock moved backwards");
                client.trackEvent({ name: "after timeout" });
                runtime.resolve(runtime.handle);
                this.clock.tick(50);
                Assert.equal(0, runtime.logger.emit.callCount, "timed-out records remain dropped");
                Assert.equal(1, runtime.handle.shutdown.callCount, "late pipeline disposed once");
                let unloaded = false;
                client.unload(true, (state) => {
                    unloaded = true;
                    Assert.equal(false, state.flushComplete, "no active pipeline to flush");
                });
                this.clock.tick(50);
                Assert.equal(true, unloaded, "unload completes after the expired startup");
                Assert.equal(1, runtime.handle.shutdown.callCount, "unload does not shut down the late pipeline twice");
            }
        });

        this.testCase({
            name: "Never-settling startup releases flush and unload callbacks at its deadline and still disposes a late handle",
            useFakeTimers: true,
            test: () => {
                const runtime = this._mockRuntime();
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                let flushed = false;
                client.flush(true, () => {
                    flushed = true;
                });
                this.clock.tick(50);
                let unloaded = false;
                client.unload(true, (state) => {
                    unloaded = true;
                    Assert.equal(false, state.flushComplete, "no active pipeline to flush");
                });
                this.clock.tick(49900);
                Assert.equal(false, unloaded, "unload waits until the original startup deadline");
                this.clock.tick(100);
                Assert.equal(true, flushed, "deadline releases flush without waiting for distro startup");
                Assert.equal(true, unloaded, "deadline releases unload callback");
                Assert.equal(0, runtime.handle.shutdown.callCount, "no handle arrived yet");
                runtime.resolve(runtime.handle);
                this.clock.tick(50);
                Assert.equal(1, runtime.handle.shutdown.callCount, "late handle cleaned up despite settled readiness");
                Assert.equal(0, runtime.logger.emit.callCount, "timed-out records remain dropped");
            }
        });

        this.testCase({
            name: "Late shutdown cannot extend the startup deadline for unload",
            useFakeTimers: true,
            test: () => {
                const runtime = this._mockRuntime();
                runtime.handle.shutdown.returns(createAsyncPromise<void>(() => {}));
                const client = this._client().loadAppInsights();
                this.clock.tick(50);
                let unloaded = false;
                client.unload(true, (state) => {
                    unloaded = true;
                    Assert.equal(false, state.flushComplete, "unfinished cleanup is not reported as flushed");
                });
                runtime.resolve(runtime.handle);
                this.clock.tick(49900);
                Assert.equal(1, runtime.handle.shutdown.callCount, "shutdown started");
                Assert.equal(false, unloaded, "unload still waits before the deadline");
                this.clock.tick(100);
                Assert.equal(true, unloaded, "unload stops waiting at the original deadline");
            }
        });

        this.testCase({
            name: "Flush and shutdown rejections complete callbacks and do not leak callback failures",
            test: () => {
                const runtime = this._mockRuntime();
                runtime.handle.forceFlush.callsFake(() => createAsyncPromise((resolve, reject) => reject(new Error("private flush"))));
                runtime.handle.shutdown.callsFake(() => createAsyncPromise((resolve, reject) => reject(new Error("private shutdown"))));
                const client = this._client().loadAppInsights();
                return runtime.started.then(() => {
                    runtime.resolve(runtime.handle);
                    return createAsyncPromise<void>((resolve) => {
                        client.flush(true, () => {
                            resolve();
                            throw new Error("private callback");
                        });
                    });
                }).then(() => {
                    return createAsyncPromise<void>((resolve) => {
                        client.unload(false, (state) => {
                            Assert.equal(false, state.flushComplete, "shutdown rejection reported");
                            resolve();
                        }, 10);
                    });
                }).then(() => {
                    const warnings = (console.warn as any).args.join(" ");
                    Assert.ok(warnings.indexOf("Flush failed") !== -1, "flush rejection diagnosed");
                    Assert.ok(warnings.indexOf("Unload failed") !== -1, "shutdown rejection diagnosed");
                    Assert.ok(warnings.indexOf("Completion callback failed") !== -1, "callback rejection observed");
                    Assert.equal(-1, warnings.indexOf("private"), "errors never echoed");
                });
            }
        });

        this.testCase({
            name: "Startup buffering is bounded to 100 items with one overflow warning",
            test: () => {
                const client = this._client().loadAppInsights();
                for (let idx = 0; idx < 102; idx++) {
                    client.trackEvent({ name: "event " + idx });
                }
                return this._finish(client, () => {
                    Assert.equal(100, this._records().length, "queue is bounded");
                    Assert.equal("event 99", this._records()[99].data.baseData.name, "arrival order is retained");
                    let overflow = 0;
                    arrForEach((console.warn as any).args, (args) => {
                        overflow += args[0].indexOf("queue full") !== -1 ? 1 : 0;
                    });
                    Assert.equal(1, overflow, "overflow warns once");
                });
            }
        });

        this.testCase({
            name: "Synchronous requests warn and callbacks remain asynchronous; unloading is idempotent",
            test: () => {
                const client = this._client().loadAppInsights();
                client.trackTrace({ message: "flush me" });
                let called = false;
                Assert.equal(undefined, client.flush(false, () => {
                    called = true;
                }), "callback flush returns void");
                Assert.equal(false, called, "flush callback is not synchronous");
                return this._finish(client, () => {
                    Assert.equal(true, called, "flush callback completed");
                }).then(() => {
                    Assert.strictEqual(client.unload(), client.unload(), "shutdown promise is shared");
                    return client.unload();
                }).then((state) => {
                    Assert.deepEqual({ reason: 50, isAsync: true, flushComplete: true }, state, "legacy unload state");
                    client.trackEvent({ name: "after unload" });
                    client.loadAppInsights();
                    Assert.equal(1, this._records().length, "unloaded client cannot restart or export");
                });
            }
        });

        this.testCase({
            name: "Unload immediately after load cancels startup and discards buffered records",
            test: () => {
                const client = this._client().loadAppInsights();
                client.trackEvent({ name: "queued" });
                const pending = client.unload();
                Assert.strictEqual(pending, client.unload(), "unload is idempotent during startup");
                return pending.then((state) => {
                    Assert.equal(false, state.flushComplete, "no pipeline was started");
                    return client.flush();
                }).then(() => Assert.equal(0, this._records().length, "queued records discarded"));
            }
        });

        this.testCase({
            name: "A native distro instance and shim keep independent destinations and lifecycle ownership",
            test: () => {
                let logger: any;
                const config = translateConfig({ connectionString: CONNECTION.replace("000000000001", "000000000003") }, () => {});
                config.instrumentations = [{
                    getConfig: () => ({ enabled: true }),
                    setTracerProvider: () => {},
                    setLoggerProvider: (provider) => {
                        logger = provider.getLogger("native-test");
                    },
                    enable: () => {},
                    disable: () => {}
                }];
                return doAwait(browser.useMicrosoftOpenTelemetry(config), (native) => {
                    const client = this._client().loadAppInsights();
                    client.trackEvent({ name: "shim event" });
                    return this._finish(client, () => {
                        Assert.equal(1, this._records().length, "shim exports only to its own pipeline");
                    }).then(() => {
                        logger.emit({ eventName: "native event" });
                        return native.forceFlush();
                    }).then(() => {
                        const records = this._records();
                        Assert.equal(2, records.length, "native pipeline remains active after shim unload");
                        Assert.equal("00000000-0000-4000-8000-000000000001", records[0].iKey, "shim destination");
                        Assert.equal("00000000-0000-4000-8000-000000000003", records[1].iKey, "native destination");
                    }).finally(() => native.shutdown());
                });
            }
        });

        this.testCase({
            name: "Two shim clients route independently and unloading one leaves the other active",
            test: () => {
                const first = this._client().loadAppInsights();
                const second = this._client({
                    connectionString: CONNECTION.replace("000000000001", "000000000002")
                }).loadAppInsights();
                first.trackEvent({ name: "first" });
                second.trackEvent({ name: "second" });
                return createAsyncAllPromise([first.flush(), second.flush()]).then(() => {
                    const records = this._records();
                    Assert.equal(2, records.length, "one record per instance");
                    Assert.ok(records[0].iKey !== records[1].iKey, "destinations stay independent");
                    return first.unload();
                }).then(() => {
                    second.trackEvent({ name: "still active" });
                    return this._finish(second, () => Assert.equal(3, this._records().length, "second instance still exports"));
                });
            }
        });
    }
}