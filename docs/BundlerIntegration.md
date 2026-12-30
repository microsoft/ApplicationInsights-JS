# Bundling the Application Insights JavaScript SDK

Import the Web SDK from its npm package and call `loadAppInsights()` in your browser entry point before the requests you want to track.
Keep tree shaking enabled. You don't need a bundler alias or a separate import for the dependencies plugin.

```sh
npm install @microsoft/applicationinsights-web
```

```javascript
import { ApplicationInsights } from "@microsoft/applicationinsights-web";

const appInsights = new ApplicationInsights({
    config: { connectionString: "YOUR_CONNECTION_STRING" }
});
appInsights.loadAppInsights();
appInsights.trackPageView();
```

## Keep initialization in the bundle

- Let the bundler resolve the package root. The `module` entry points to ES modules in `dist-es5`, while `main` points to
  the bundled UMD build in `dist/es5`. Avoid importing either path directly.
- The package declares `"sideEffects": false`. A bare `import "@microsoft/applicationinsights-web"` doesn't start tracking
  and the bundler can remove it. If your own package also declares `"sideEffects": false`, a file imported only for its
  startup code (`import "./telemetry"`) can disappear too. Export an initialization function and call it from your entry point,
  or list the startup file in your package's `sideEffects` array.
- If you use server-side rendering, initialize in the browser, not on the server. If you use a dynamic import, wait for it
  and call `loadAppInsights()` before starting requests. The SDK can't retroactively instrument earlier requests.
- Use one initialization path. Loading both the npm SDK and the CDN snippet for the same resource can duplicate telemetry.

## Verify the production bundle

Test the optimized build, not just the development server. For example, with Vite, run `npx vite build` followed by
`npx vite preview`. A registered `AjaxDependencyPlugin` or a working `fetch` call doesn't prove XHR tracking works.

Before building, add this code just after `loadAppInsights()` on an isolated test page. Replace `/index.html` with a
same-origin path that returns a successful response and isn't excluded from tracking.

```javascript
appInsights.addTelemetryInitializer(function (item) {
    if (item.baseType === "RemoteDependencyData") {
        console.log("Dependency:", item.baseData.type);
        return false; // Test only: don't send these dependencies.
    }
});

const xhr = new XMLHttpRequest();
xhr.open("GET", "/index.html");
xhr.send();
fetch("/index.html");
```

With default settings and native browser APIs, expect one `Dependency: Ajax` and one `Dependency: Fetch` in the console,
in either order. In the Network tab, check both requests for `traceparent` and `Request-Id`. Remove the test code before
deploying. Returning `false` here drops dependency telemetry, not the HTTP requests.

## Troubleshoot bundler-specific failures

Check the versions your app actually bundles, including transitive dependencies. For npm, run
`npm ls @microsoft/applicationinsights-web @microsoft/applicationinsights-core-js @microsoft/applicationinsights-dependencies-js`.

- **Fetch works but XHR produces no dependency or trace headers.** Check `disableAjaxTracking` and
  `excludeRequestFromAutoTrackingPatterns`. If only the optimized Vite/Rollup build fails, check for the
  [ESM regression](https://github.com/microsoft/ApplicationInsights-JS/issues/2760) fixed in 3.4.4. Upgrade and rebuild
  rather than disabling tree shaking for the entire app.
- **Dependencies appear but trace headers don't.** Check `disableCorrelationHeaders`, `distributedTracingMode` and domain
  exclusions. Cross-host correlation is off by default. See [Distributed tracing](./Dependency.md#distributed-tracing).
- **Vite 8 or Rolldown reports `INVALID_ANNOTATION` on SDK literals.** Upgrade to 3.4.4 or later rather than suppressing
  all annotation warnings. The [build fix](https://github.com/microsoft/ApplicationInsights-JS/pull/2766) removes invalid
  PURE markers from generated output while preserving valid ones.
- **esbuild throws `Cannot redefine property: name` while loading the SDK.** If `keepNames: true` is enabled, try building
  without it to confirm the cause. See the [fix for frozen configuration callbacks](https://github.com/microsoft/ApplicationInsights-JS/pull/2831).

## When changing SDK annotations

Package `sideEffects` metadata describes module evaluation, not whether individual calls can be discarded.
`/*#__PURE__*/` applies to a call or `new` expression. `/*#__NO_SIDE_EFFECTS__*/` applies to a function declaration.
Don't mark SDK initialization or hook installation as pure.

In particular, keep `isXhrSupported()` unannotated. Rollup could discard the capability check guarding XHR hook installation
even though the SDK initialized and fetch tracking still worked. The [3.4.4 fix](https://github.com/microsoft/ApplicationInsights-JS/pull/2768)
removed the function annotation, not the package's `sideEffects` flag. After changing annotations, repeat the production
check above against the built packages.
