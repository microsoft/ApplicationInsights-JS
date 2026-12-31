// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { ICookieMgr } from "./ICookieMgr";
import { IEventTelemetry } from "./IEventTelemetry";
import { IAutoExceptionTelemetry, IExceptionTelemetry } from "./IExceptionTelemetry";
import { IMetricTelemetry } from "./IMetricTelemetry";
import { IPageViewPerformanceTelemetry } from "./IPageViewPerformanceTelemetry";
import { IPageViewTelemetry } from "./IPageViewTelemetry";
import { ITelemetryItem } from "./ITelemetryItem";
import { ITraceTelemetry } from "./ITraceTelemetry";

/** Analytics operations for reporting browser activity, measurements and errors. */
export interface IAppInsights {

    /**
     * Get the current cookie manager for this instance
     */
    getCookieMgr(): ICookieMgr;

    /**
     * Records a named user action or application event.
     * @param event - Event name and optional properties and measurements.
     * @param customProperties - Additional dimensions for this occurrence.
     */
    trackEvent(event: IEventTelemetry, customProperties?: {[key: string]: any}): void;
    /**
     * Records a page navigation or virtual page view in a single-page application.
     * @param pageView - Page name, URL and optional timing information.
     * @param customProperties - Additional dimensions for the page view.
     */
    trackPageView(pageView: IPageViewTelemetry, customProperties?: { [key: string]: any }): void;
    /**
     * Reports an exception with its available stack and severity.
     * @param exception - Error object and optional grouping or severity information.
     * @param customProperties - Additional dimensions for investigating this failure.
     */
    trackException(exception: IExceptionTelemetry, customProperties?: {[key: string]: any}): void;
    /**
     * Reports an uncaught browser error using the details captured by the global error handler.
     * @param exception - Error message, source location and available error object.
     */
    _onerror(exception: IAutoExceptionTelemetry): void;
    /**
     * Records a diagnostic message at the specified severity.
     * @param trace - Message and optional severity level.
     * @param customProperties - Additional dimensions for filtering the trace.
     */
    trackTrace(trace: ITraceTelemetry, customProperties?: {[key: string]: any}): void;
    /**
     * Records one numeric sample or an aggregate of several samples.
     * @param metric - Metric name, average and optional sample count, range and standard deviation.
     * @param customProperties - Additional dimensions used to group the metric.
     */
    trackMetric(metric: IMetricTelemetry, customProperties?: {[key: string]: any}): void;
    /**
     * Starts timing a page view. Finish it with `stopTrackPage` using the same name.
     * @param name - Page name identifying the timer. Defaults to the document title.
     */
    startTrackPage(name?: string): void;
    /**
     * Stops a matching page timer and records a page view with the elapsed duration.
     * @param name - Name supplied to `startTrackPage`, or the document title.
     * @param url - URL to associate with the view, defaulting to the current location.
     * @param properties - String dimensions describing the view.
     * @param measurements - Numeric values associated with this view.
     */
    stopTrackPage(name?: string, url?: string, properties?: {[key: string]: string}, measurements?: {[key: string]: number}): void;
    /**
     * Starts timing a custom event. Call `stopTrackEvent` with the same name to record its duration.
     * @param name - Event name that identifies this timer. Use distinct names for overlapping timers.
     */
    startTrackEvent(name: string): void;
    /**
     * Stops the matching timer and records a custom event with its duration in milliseconds.
     * @param name - Event name supplied to `startTrackEvent`.
     * @param properties - Additional string dimensions for this event.
     * @param measurements - Additional numeric measurements for this event.
     */
    stopTrackEvent(name: string, properties?: {[key: string]: string}, measurements?: {[key: string]: number}): void;
    /**
     * Registers a callback to enrich or filter outgoing telemetry.
     * @param telemetryInitializer - Modify the item in place or return `false` to discard it.
     */
    addTelemetryInitializer(telemetryInitializer: (item: ITelemetryItem) => boolean | void): void;
    /**
     * Reports a page load timing breakdown separately from the page view itself.
     * @param pageViewPerformance - Page identity and available browser timing values.
     * @param customProperties - Additional dimensions for this timing sample.
     */
    trackPageViewPerformance(pageViewPerformance: IPageViewPerformanceTelemetry, customProperties?: { [key: string]: any }): void;
}
