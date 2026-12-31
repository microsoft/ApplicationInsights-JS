// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/* #__NO_SIDE_EFFECTS__# */
function _AddPrefix(name: string) {
    return "Microsoft.ApplicationInsights.{0}." + name;
}

/** Envelope name template for a custom event. The sender substitutes the instrumentation key for `{0}`. */
export const EventEnvelopeType = (/*#__PURE__*/ _AddPrefix("Event"));
/** Envelope name template for an exception. The sender substitutes the instrumentation key for `{0}`. */
export const ExceptionEnvelopeType = (/*#__PURE__*/ _AddPrefix("Exception"));
/** Envelope name template for a metric. The sender substitutes the instrumentation key for `{0}`. */
export const MetricEnvelopeType = (/*#__PURE__*/ _AddPrefix("Metric"));
/** Envelope name template for a page view. The sender substitutes the instrumentation key for `{0}`. */
export const PageViewEnvelopeType = (/*#__PURE__*/ _AddPrefix("Pageview"));
/** Envelope name template for a page load timing breakdown. The sender substitutes the instrumentation key for `{0}`. */
export const PageViewPerformanceEnvelopeType = (/*#__PURE__*/ _AddPrefix("PageviewPerformance"));
/** Envelope name template for an outgoing dependency call. The sender substitutes the instrumentation key for `{0}`. */
export const RemoteDependencyEnvelopeType = (/*#__PURE__*/ _AddPrefix("RemoteDependency"));
/** Envelope name template for an incoming request. The sender substitutes the instrumentation key for `{0}`. */
export const RequestEnvelopeType = (/*#__PURE__*/ _AddPrefix("Request"));
/** Envelope name template for a diagnostic message. The sender substitutes the instrumentation key for `{0}`. */
export const TraceEnvelopeType = (/*#__PURE__*/ _AddPrefix("Message"));