// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import dynamicProto from "@microsoft/dynamicproto-js";
import {
    IEventTelemetry, IExceptionTelemetry, IPageViewTelemetry, ITelemetryUnloadState, ITraceTelemetry, getConsole
} from "@microsoft/applicationinsights-core-js";
import { BrowserInstrumentation, MicrosoftOpenTelemetryBrowser, useMicrosoftOpenTelemetry } from "@microsoft/opentelemetry-browser";
import { IPromise, createAsyncPromise, doAwait, doAwaitResponse } from "@nevware21/ts-async";
import { arrForEach, isString, objCreate, scheduleTimeout, strTrim, utcNow } from "@nevware21/ts-utils";
import { context } from "@opentelemetry/api";
import { LogRecord, Logger } from "@opentelemetry/api-logs";
import { ICompatibilityConfig, ICompatibilityConfigUpdate, translateConfig, translateConfigUpdate } from "./configuration";
import { eventRecord, exceptionRecord, pageViewName, pageViewRecord, traceRecord } from "./logRecords";

function _warn(message: string): void {
    try {
        const console = getConsole();
        if (console && console.warn) {
            console.warn("[Application Insights browser shim] " + message);
        }
    } catch (e) {
        // Diagnostics must not interrupt host code or expose telemetry/configuration values.
    }
}

function _notify<T>(operation: IPromise<T>, callback: (value: T) => void): void {
    if (callback) {
        doAwaitResponse(doAwait(operation, callback), (response) => {
            if (response.rejected) {
                _warn("Completion callback failed.");
            }
        });
    }
}

/**
 * Internal, opt-in browser facade over the OpenTelemetry browser distro.
 * Not exported by the existing SDK entry points. Requires a modern browser supported by the distro;
 * ES5 compilation of this facade does not extend the runtime's browser support.
 * Startup settings are captured by loadAppInsights(); use updateCfg() to change sampling or unload beacon policy.
 * The pinned distro participates in global OpenTelemetry log routing. If the shim starts first,
 * it can receive unrelated global logs; do not use it alongside another global logging pipeline.
 */
export class ApplicationInsights {
    constructor(options: { config: ICompatibilityConfig }) {
        dynamicProto(ApplicationInsights, this, (_self) => {
            let _startup: IPromise<MicrosoftOpenTelemetryBrowser>;
            let _resolveStartup: (handle?: MicrosoftOpenTelemetryBrowser) => void;
            let _unloading: IPromise<ITelemetryUnloadState>;
            let _queue: LogRecord[] = [];
            let _eventStarts: { [name: string]: number } = objCreate(null);
            let _eventStartCount = 0;
            let _pageStarts: { [name: string]: number } = objCreate(null);
            let _pageStartCount = 0;
            let _logger: Logger;
            let _pending = false;
            let _starting = false;
            let _active = false;
            let _fullReported = false;
            let _deadline = 0;
            let _timer: ReturnType<typeof scheduleTimeout>;

            function _completeStartup(handle?: MicrosoftOpenTelemetryBrowser) {
                if (_resolveStartup) {
                    const resolve = _resolveStartup;
                    _resolveStartup = null;
                    resolve(handle);
                }
            }

            function _stop(waitForCleanup = false) {
                _pending = _active = false;
                _queue = [];
                _eventStarts = objCreate(null);
                _eventStartCount = 0;
                _pageStarts = objCreate(null);
                _pageStartCount = 0;
                _logger = null;
                if (!waitForCleanup) {
                    _completeStartup();
                    if (_timer) {
                        _timer.cancel();
                        _timer = null;
                    }
                }
            }

            function _expireStartup() {
                if (_timer) {
                    _stop();
                    _warn(_unloading ? "Unload reached the startup deadline before cleanup completed." :
                        "Telemetry startup failed or timed out; buffered items dropped.");
                }
            }

            function _checkDeadline() {
                if (utcNow() >= _deadline) {
                    _expireStartup();
                }
            }

            function _emit(record: LogRecord) {
                try {
                    if (_logger) {
                        _logger.emit(record);
                    }
                } catch (e) {
                    _warn("Telemetry delivery failed; item dropped.");
                }
            }

            function _ready(): IPromise<MicrosoftOpenTelemetryBrowser> {
                return _startup || createAsyncPromise<MicrosoftOpenTelemetryBrowser>((resolve) => resolve(undefined));
            }

            function _track(method: string, create: () => LogRecord) {
                if (_unloading) {
                    return;
                }
                if (!_startup) {
                    _warn(method + " called before loadAppInsights(); item dropped.");
                    return;
                }
                _checkDeadline();
                if (!_pending && !_active) {
                    return;
                }
                try {
                    const timestamp = utcNow();
                    const activeContext = context.active();
                    const record = create();
                    if (record) {
                        if (record.timestamp === undefined) {
                            record.timestamp = timestamp;
                        }
                        record.context = activeContext;
                        if (_active) {
                            _emit(record);
                        } else if (_queue.length < 100) {
                            _queue.push(record);
                        } else if (!_fullReported) {
                            _fullReported = true;
                            _warn("Telemetry startup queue full; dropping new items.");
                        }
                    }
                } catch (e) {
                    _warn(method + " received invalid telemetry; item dropped.");
                }
            }

            _self.loadAppInsights = (legacyMode?: boolean, legacyLogger?: any, notificationManager?: any) => {
                if (_unloading) {
                    _warn("This client has been unloaded. Create a new client to restart telemetry.");
                    return _self;
                }
                if (_startup) {
                    return _self;
                }
                let config: ReturnType<typeof translateConfig>;
                try {
                    if (legacyMode || legacyLogger !== undefined || notificationManager !== undefined) {
                        _warn("loadAppInsights options are unsupported. Call loadAppInsights() without arguments.");
                    } else {
                        // Snapshot destination and collection policy before accepting buffered telemetry.
                        config = translateConfig(options && options.config, _warn);
                    }
                } catch (e) {
                    _warn("Could not read configuration; telemetry is off.");
                }
                _pending = !!config;
                if (_pending) {
                    _deadline = utcNow() + 50000;
                    _timer = scheduleTimeout(_expireStartup, 50000);
                }
                // Defer startup so immediate tracking calls can be buffered. The async helper also
                // observes native distro promises without requiring native async/await in the facade.
                // Readiness can settle at the deadline even if startup or its cleanup never completes.
                _startup = createAsyncPromise<MicrosoftOpenTelemetryBrowser>((resolve) => {
                    _resolveStartup = resolve;
                });
                const initialization = createAsyncPromise<void>((resolve) => resolve()).then(() => {
                    _checkDeadline();
                    if (!_pending) {
                        return;
                    }
                    // This manual source installs no patches. Its provider belongs to this instance,
                    // so another distro's global logger cannot receive, flush or unload our records.
                    const source: BrowserInstrumentation = {
                        getConfig: () => ({ enabled: true }),
                        setTracerProvider: () => {},
                        setLoggerProvider: (provider) => {
                            if (_pending) {
                                _logger = provider.getLogger("applicationinsights-browser-shim");
                            }
                        },
                        enable: () => {},
                        disable: () => {}
                    };
                    config.instrumentations = [source];
                    _starting = true;
                    return doAwait(useMicrosoftOpenTelemetry(config), (handle) => {
                        _checkDeadline();
                        if (_unloading || !_pending || !_logger) {
                            _stop(true);
                            return doAwait(handle.shutdown(), () => undefined);
                        }
                        _pending = false;
                        _active = true;
                        _completeStartup(handle);
                        _timer.cancel();
                        _timer = null;
                        const buffered = _queue;
                        _queue = [];
                        arrForEach(buffered, _emit);
                        return handle;
                    });
                });
                doAwaitResponse(initialization, (response) => {
                    _starting = false;
                    if (response.rejected) {
                        _stop();
                        _warn(_unloading ? "Unload failed while waiting for browser distro startup or cleanup." :
                            "Could not start telemetry. Check the connection string and browser distro initialization.");
                    } else if (!response.value) {
                        _stop();
                    }
                });
                return _self;
            };

            _self.trackEvent = (event, customProperties) => {
                _track("trackEvent", () => eventRecord(event, customProperties, _warn));
            };
            _self.startTrackEvent = (name) => {
                if (_unloading) {
                    return;
                }
                if (!_startup) {
                    _warn("startTrackEvent called before loadAppInsights(); timer dropped.");
                    return;
                }
                _checkDeadline();
                if (!_pending && !_active) {
                    return;
                }
                if (!isString(name) || !strTrim(name)) {
                    _warn("startTrackEvent requires a non-empty event name.");
                    return;
                }
                if (_eventStarts[name] !== undefined) {
                    _warn("startTrackEvent was called twice for the same event; restarting its timer.");
                } else if (_eventStartCount >= 100) {
                    _warn("Too many pending event timers; new timer dropped.");
                    return;
                } else {
                    _eventStartCount++;
                }
                _eventStarts[name] = utcNow();
            };
            _self.stopTrackEvent = (name, properties, measurements) => {
                _track("stopTrackEvent", () => {
                    const started = isString(name) ? _eventStarts[name] : undefined;
                    if (started === undefined) {
                        _warn("stopTrackEvent was called without a matching start; item dropped.");
                        return;
                    }
                    delete _eventStarts[name];
                    _eventStartCount--;
                    const record = eventRecord({ name, properties, measurements }, undefined, _warn);
                    if (record) {
                        record.attributes.duration = String(Math.max(0, utcNow() - started));
                    }
                    return record;
                });
            };
            _self.trackTrace = (trace, customProperties) => {
                _track("trackTrace", () => traceRecord(trace, customProperties, _warn));
            };
            _self.trackException = (exception, customProperties) => {
                _track("trackException", () => exceptionRecord(exception, customProperties, _warn));
            };
            _self.trackPageView = (page, customProperties) => {
                _track("trackPageView", () => pageViewRecord(page || {}, customProperties, _warn));
            };
            _self.startTrackPage = (name) => {
                _track("startTrackPage", () => {
                    const key = pageViewName(name);
                    if (_pageStarts[key] !== undefined) {
                        _warn("startTrackPage was called twice for the same page; restarting its timer.");
                    } else if (_pageStartCount >= 100) {
                        _warn("Too many pending page timers; new timer dropped.");
                        return;
                    } else {
                        _pageStartCount++;
                    }
                    _pageStarts[key] = utcNow();
                    return undefined;
                });
            };
            _self.stopTrackPage = (name, url, properties, measurements) => {
                _track("stopTrackPage", () => {
                    const key = pageViewName(name);
                    const started = _pageStarts[key];
                    if (started === undefined) {
                        _warn("stopTrackPage was called without a matching start; item dropped.");
                        return;
                    }
                    delete _pageStarts[key];
                    _pageStartCount--;
                    return pageViewRecord({ name, uri: url, properties, measurements, startTime: new Date(started) }, undefined, _warn,
                        Math.max(0, utcNow() - started));
                });
            };
            _self.trackDependencyData = () => {
                _warn("trackDependencyData is unsupported. Use fetch/XHR instrumentation or a CLIENT span in the native browser distro.");
            };
            _self.trackMetric = () => {
                _warn("trackMetric is unsupported. The browser distro has no general metrics pipeline.");
            };

            _self.updateCfg = (patch) => {
                try {
                    const update = translateConfigUpdate(patch);
                    return _ready().then((handle) => {
                        if (!handle || _unloading) {
                            throw new Error("Configuration updates require a running compatibility shim.");
                        }
                        return handle.updateCfg(update).then(() => undefined);
                    });
                } catch (e) {
                    // Property access can throw application errors that contain sensitive values.
                    return createAsyncPromise<void>((resolve, reject) => {
                        reject(new TypeError("Invalid compatibility configuration update. Only sampling and unload beacon policy can change."));
                    });
                }
            };

            _self.flush = (isAsync = true, callback?: () => void): any => {
                const operation = doAwaitResponse(doAwait(_ready(), (handle) => {
                    if (_unloading) {
                        return doAwait(_unloading, () => undefined);
                    }
                    return handle && handle.forceFlush();
                }), (response) => {
                    if (response.rejected) {
                        _warn("Flush failed. Check the Azure Monitor destination and network availability.");
                    }
                });
                if (!isAsync) {
                    _warn("Synchronous flush is unsupported; flushing asynchronously instead.");
                }
                if (callback || !isAsync) {
                    _notify(operation, callback);
                } else {
                    return operation;
                }
            };

            _self.unload = (isAsync = true, callback?: (state: ITelemetryUnloadState) => void, timeout?: number): any => {
                if (!_unloading) {
                    // Cancel queued telemetry now, but let in-flight initialization dispose its handle before readiness settles.
                    _stop(_starting);
                    _unloading = _ready().then((handle) => {
                        return handle ? handle.shutdown().then(() => true) : false;
                    }).then((complete): ITelemetryUnloadState => {
                        return { reason: 50, isAsync: true, flushComplete: complete };
                    }, (): ITelemetryUnloadState => {
                        _warn("Unload failed. Check the Azure Monitor destination and network availability.");
                        return { reason: 50, isAsync: true, flushComplete: false };
                    });
                }
                if (!isAsync) {
                    _warn("Synchronous unload is unsupported; unloading asynchronously instead.");
                }
                if (timeout !== undefined) {
                    _warn("The unload timeout is unsupported; the distro controls shutdown deadlines.");
                }
                if (callback || !isAsync) {
                    _notify(_unloading, callback);
                } else {
                    return _unloading;
                }
            };
        });
    }

    /** Starts the configured pipeline once and returns immediately while manual calls are buffered. */
    public loadAppInsights(legacyMode?: boolean, logger?: any, notificationManager?: any): ApplicationInsights {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Merges sampling and unload beacon policy into a loaded client. Await before relying on the new policy.
     * Omitted values are unchanged; explicit undefined resets a setting. Sampling is not retroactive.
     * Rejects invalid or startup-only settings, or if the client is not running.
     */
    public updateCfg(patch: ICompatibilityConfigUpdate): IPromise<void> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
        return null;
    }
    /** Queues or emits a custom event, snapshotting its fields at the call site. */
    public trackEvent(event: IEventTelemetry, customProperties?: { [key: string]: any }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Starts or restarts an instance-local timer after loading. Omitted or empty names are ignored. */
    public startTrackEvent(name?: string): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Emits a custom event with the elapsed milliseconds in its legacy duration property. */
    public stopTrackEvent(name: string, properties?: { [key: string]: string }, measurements?: { [key: string]: number }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Queues or emits a trace with Application Insights severity mapping. */
    public trackTrace(trace: ITraceTelemetry, customProperties?: { [key: string]: any }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Queues or emits the exception's type, message and stack. */
    public trackException(exception: IExceptionTelemetry | Error | string, customProperties?: { [key: string]: any }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Records a manual page view independently of automatic route tracking. */
    public trackPageView(telemetry?: IPageViewTelemetry, customProperties?: { [key: string]: any }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Starts an instance-local page timer. Omit the name to use the current document title. */
    public startTrackPage(name?: string): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Completes a matching page timer and records the elapsed time. */
    public stopTrackPage(name?: string, url?: string, properties?: { [key: string]: string },
        measurements?: { [key: string]: number }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Unsupported; reports a diagnostic without emitting telemetry. */
    public trackDependencyData(telemetry: any): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Unsupported; reports a diagnostic without emitting telemetry. */
    public trackMetric(telemetry: any, customProperties?: { [key: string]: any }): void {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Flushes asynchronously. A synchronous request warns and still completes asynchronously. */
    public flush(isAsync?: true): IPromise<void>;
    public flush(isAsync: boolean, callback: () => void): void;
    public flush(isAsync: boolean): void | IPromise<void>;
    public flush(isAsync?: boolean, callback?: () => void): void | IPromise<void> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
    /** Stops this client, dropping pending records and waiting for startup cleanup up to the startup deadline. */
    public unload(isAsync?: true): IPromise<ITelemetryUnloadState>;
    public unload(isAsync: boolean, callback: (state: ITelemetryUnloadState) => void, timeout?: number): void;
    public unload(isAsync: boolean, callback?: (state: ITelemetryUnloadState) => void, timeout?: number):
        void | IPromise<ITelemetryUnloadState>;
    public unload(isAsync?: boolean, callback?: (state: ITelemetryUnloadState) => void, timeout?: number):
        void | IPromise<ITelemetryUnloadState> {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
}
