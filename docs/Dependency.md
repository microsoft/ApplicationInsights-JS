# Microsoft Application Insights JavaScript SDK - Dependencies Plugin

Dependencies Plugin for the Application Insights Javascript SDK

## Configuration

[`ICorrelationConfig`](https://github.com/microsoft/ApplicationInsights-JS/blob/main/shared/AppInsightsCore/src/interfaces/ai/ICorrelationConfig.ts)

## Distributed tracing

By default, the JavaScript SDK adds W3C `traceparent` and legacy `Request-Id` headers to eligible `fetch` and `XMLHttpRequest` calls to the page's host. Each request shares the current trace ID but gets its own span ID. Instrument the receiving service to read `traceparent` and continue the trace.

### Send trace headers to another host

Cross-host correlation is off by default. For a page at `app.example.com` that calls `api.example.com`, enable it and restrict it to trusted hosts. The `^` and `$` anchors match the entire host. If the API uses a non-default port, include it in the pattern, for example `^api.example.com:8443$`. Include the page's own host to keep tracing same-host requests.

```javascript
import { ApplicationInsights } from "@microsoft/applicationinsights-web";

const appInsights = new ApplicationInsights({
    config: {
        connectionString: "YOUR_CONNECTION_STRING",
        enableCorsCorrelation: true,
        correlationHeaderDomains: ["^app.example.com$", "^api.example.com$"]
    }
});
appInsights.loadAppInsights();
appInsights.trackPageView();
```

Configure the API's CORS policy to allow the page's origin. For the default mode, include `traceparent`, `Request-Id` and `Request-Context` in `Access-Control-Allow-Headers` from the start. Even if you don't configure an `appId`, the SDK can learn it from an ingestion response and start sending `Request-Context` on later requests. Also allow `tracestate` if you enable it. Check the outgoing request in your browser's Network tab.

- `distributedTracingMode` defaults to `DistributedTracingModes.AI_AND_W3C`. Import `DistributedTracingModes` from `@microsoft/applicationinsights-web`. Use `W3C` for `traceparent` without `Request-Id`, or `AI` for `Request-Id` without `traceparent`. `W3C_TRACE` and `AI_AND_W3C_TRACE` also send `tracestate` when available.
- `disableCorrelationHeaders: true` stops header injection without disabling dependency tracking. `correlationHeaderExcludedDomains` and `correlationHeaderExcludePatterns` exclude specific hosts or URLs.
- Requests excluded from automatic tracking by `disableAjaxTracking`, `disableFetchTracking` or `excludeRequestFromAutoTrackingPatterns` don't get automatic trace headers. You don't need `enableRequestHeaderTracking` to send headers.

### Start a new trace on SPA navigation

Set `enableAutoRouteTracking: true` to generate a new trace ID on `pushState`, `replaceState` or `popstate`. Changing the trace ID doesn't clear an inherited server parent or trace flags. The SDK delays automatic page views by 500 ms by default, so rapid redirects can cause multiple page views to use the last route's URL and trace ID.

If your router tracks page views, leave `enableAutoRouteTracking` off (the default). Calling `trackPageView()` alone doesn't change the trace ID. To start an independent trace, call `onRouteChange` before starting requests for the new route. Use the same 3.4.x version of `@microsoft/applicationinsights-core-js` and `@microsoft/applicationinsights-web`.

```javascript
import { createDistributedTraceContext } from "@microsoft/applicationinsights-core-js";

function onRouteChange(routeName) {
    const context = createDistributedTraceContext();
    context.pageName = routeName;
    appInsights.setTraceCtx(context);
    appInsights.trackPageView({ name: routeName, properties: { duration: 0 } });
}
```

Setting `duration: 0` records the page view immediately, before another route can change the trace context. It reports zero duration rather than measuring the route's load time.

### Continue the server request that rendered the page

Have the server generate a `traceparent` value from the active request's trace ID, server span ID and trace flags for **each HTML response**. Put it in the document head before the SDK loads, or send it as a `Server-Timing` metric. These examples show the same request. Don't reuse the value across requests or cache it in shared HTML.

```html
<meta name="traceparent" content="00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01">
```

```http
Server-Timing: traceparent;desc="00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
```

SDK 3.4.x automatically looks for a valid `traceparent` in the meta tag first, then in navigation timing. Without one, it generates a trace ID. `traceHdrMode` controls initial discovery, not outgoing headers: `3` (default) reads both `traceparent` and `tracestate`, `1` reads only `traceparent`, `2` reads only `tracestate` and `0` disables discovery.

To opt in to `traceparent` manually instead, set `traceHdrMode: 0` in `config`. Run this code after `loadAppInsights()` but before the first `trackPageView()` or request. The W3C parent ID is the server's `spanId`. Copy the flags even when they're `0` (not sampled).

```javascript
import { findW3cTraceParent } from "@microsoft/applicationinsights-core-js";

const parent = findW3cTraceParent();
const context = appInsights.getTraceCtx();
if (parent && context) {
    context.traceId = parent.traceId;
    context.spanId = parent.spanId;
    context.traceFlags = parent.traceFlags;
}
```

## Functions

### Dependency Listeners

`addDependencyListener(dependencyListener: DependencyListenerFunction): IDependencyListenerHandler`

A [dependency listener](https://microsoft.github.io/ApplicationInsights-JS/API-reference#adddependencylistener) is a callback function that **allows you to perform additional manipulation of the request details before the request is performed**.

This includes :-

- Complete access to either the XMLHttpRequest instance or the fetch API `input` and `init` arguments.
- Ability to get/set the properties used to generate the W3C `traceparent` header (`traceId`, `spanId,`traceFlags)
- Set values in the object context container for other listeners called after the current one, as well as this context object is also made available to all dependency initializers.

```javascript
public addDependencyListener(dependencyListener: (dependencyDetails: IDependencyListenerDetails) => void): IDependencyListenerHandler;

// Example Usage
let handler = appInsights.addDependencyListener((details) => {
    // You have complete access to the xhr instance
    // details.xhr: XMLHttpRequest;

    // Or if a fetch request you have complete access to the input and init objects
    // details.input: Request | string;
    // details.init: RequestInit;

    // Access or change the W3C traceId that will be added to the outbound request
    details.traceId = "";

    // Access or change the W3C spanId that will be added to the outbound request
    details.spanId = "";

    // Access or change the W3C traceflags that will be added to the outbound request
    details.traceFlags = 1;

    // Add additional context values (any) that can be used by other listeners and is
    // also passed to any dependency initializers
    details.context.someValue = 1234;
});

// [Optional] Remove the dependency initializer
handler.remove();
```

### Dependency Initializers

`addDependencyInitializer(dependencyInitializer: DependencyInitializerFunction): IDependencyInitializerHandler`

A [Dependency Initializer](https://microsoft.github.io/ApplicationInsights-JS/API-reference#adddependencyinitializer)  is very similar to a [Telemetry Initializer](https://github.com/Microsoft/ApplicationInsights-JS#telemetry-initializers) in that it **allows you modify the contents of collected telemetry before being sent from the user's browser**. And you can also returning `false` to cause the event to not be emitted.

The differences between a telemetry initializer and a dependency initializer are :-

- A Dependency Initializer is called "before" the event is processed by the pipeline, as such it will NOT (yet) contain the automatically populated properties that are applied later;
- When a dependency initializer returns `false` to drop the event the event does NOT count against the `maxAjaxCallsPerView` as this blocks the event call from being tracked, and while returning `false` from a [Telemetry Initializer](https://github.com/Microsoft/ApplicationInsights-JS#telemetry-initializers) will also stop the event from being reported because this is further down the processing pipeline the dependency event IS counted against the `maxAjaxCallsPerView` limit.
- It has access to an optional "context" `{ [key: string]: any }` object that is also available to the Dependency Listeners. This allows a listener to add additional details to the context (before the XHR/fetch request is sent), and the initializer will be called after the request has completed.

```javascript
public addDependencyInitializer(dependencyInitializer: (item: IDependencyInitializerDetails) => boolean | void): IDependencyInitializerHandler

// Example Usage
let handler = appInsights.addDependencyInitializer((details) => {
    details.item.xxxx = "";   // item is the telemetry event "before" it's been processed

    // [Optional] To stop any event from being reported you can
    // return false;
});


// [Optional] Remove the dependency initializer
handler.remove();
```

### Track Dependency

`trackDependencyData(dependency:` `IDependencyTelemetry``, properties?: { [key: string]: any }): void`

[TrackDependencyData](https://microsoft.github.io/ApplicationInsights-JS/API-reference#trackdependencydata) function allows you to manually log a dependency call.

```javascript
appInsights.trackDependencyData({absoluteUrl: 'some url', responseCode: 200, method: 'GET', id: 'some id'});
```

## Sample

A [sample](https://github.com/Microsoft/ApplicationInsights-JS/blob/main/examples/dependency/README.md) is provided to show how to filter, modify, block and disable dependency data.
