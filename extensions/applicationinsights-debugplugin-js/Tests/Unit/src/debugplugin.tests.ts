// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { AITestClass, Assert } from "@microsoft/ai-test-framework";
import { AppInsightsCore, IChannelControls, IConfiguration } from "@microsoft/applicationinsights-core-js";
import DebugPlugin from "../../../src/DebugPlugin";
import { Dashboard } from "../../../src/components/Dashboard";
import { LogEntry } from "../../../src/components/LogEntry";
import { formatLogElements, traverseAndReplace } from "../../../src/components/helpers";
import {
    defaultDebugPluginStrings, formatDebugPluginMessage, IDebugPluginStrings, resolveDebugPluginStrings
} from "../../../src/localization/Strings";

class LocalizationTests extends AITestClass {
    constructor() {
        super("DebugPlugin localization");
    }

    public registerTests() {
        for (const initialOverrides of [false, true]) {
            this.testCase({
                name: "Plugin UI supports runtime overrides with initial overrides: " + initialOverrides,
                useFakeTimers: true,
                test: () => {
                    const config: IConfiguration = {
                        instrumentationKey: "test",
                        extensionConfig: {
                            DebugPlugin: {
                                trackers: [], disableNotifications: true, cssPrefix: "localization-test",
                                strings: initialOverrides ? {
                                    dashboard: "Initial dashboard", showDashboard: "Initial show",
                                    filterText: "Initial filter", appInsights: "Initial name"
                                } : undefined
                            }
                        }
                    };
                    const core = new AppInsightsCore();
                    const plugin = new DebugPlugin();
                    let style: Node;
                    let container: HTMLElement;
                    this.onDone(() => {
                        const close = document.getElementById("close-dashboard");
                        close && close.click();
                        plugin.teardown();
                        core.unload(false);
                        container && container.parentNode && container.parentNode.removeChild(container);
                        style && style.parentNode && style.parentNode.removeChild(style);
                    });
                    const channel: IChannelControls = {
                        identifier: "TestChannel",
                        priority: 1001,
                        initialize: () => {},
                        processTelemetry: () => {}
                    };
                    core.initialize(config, [channel]);
                    plugin.initialize(core.config, core, []);
                    style = document.head.lastChild;
                    container = document.querySelector(".localization-test-debug-bin-container") as HTMLElement;
                    (container.firstChild as HTMLElement).click();
                    const show = container.querySelector("button");
                    Assert.equal(initialOverrides ? "Initial show" : "show dashboard", show.innerText);
                    Assert.equal(initialOverrides ? "Initial name" : "AppInsights", container.querySelector("span").getAttribute("data-name"));
                    show.click();
                    const dashboard = document.querySelector(".localization-test-dbg-lgr-dashboard");
                    Assert.equal(initialOverrides ? "Initial dashboard" : "dashboard", dashboard.querySelector("h1").textContent);
                    Assert.equal(initialOverrides ? "Initial filter" : "filter text", dashboard.querySelector("input").placeholder);
                    Assert.equal("copy current node", (dashboard.querySelector("button") as HTMLElement).innerText);
                    Assert.equal("clear events", (dashboard.querySelectorAll("button")[1] as HTMLElement).innerText);
                    Assert.equal("close dashboard", (dashboard.querySelectorAll("button")[2] as HTMLElement).innerText);

                    core.config.extensionConfig.DebugPlugin.strings = {
                        dashboard: "Tableau",
                        showDashboard: "Ouvrir",
                        filterText: "Rechercher",
                        filterNodes: "Types",
                        other: "Autres",
                        appInsights: "Diagnostic",
                        config: "Options"
                    };
                    this.clock.tick(1);
                    Assert.equal("Tableau", dashboard.querySelector("h1").textContent);
                    Assert.equal("Rechercher", dashboard.querySelector("input").placeholder);
                    Assert.equal("Types", (dashboard.querySelector(".filterlist-input") as HTMLElement).innerText);
                    Assert.equal("Ouvrir", show.innerText);
                    Assert.equal("Diagnostic", container.querySelector("span").getAttribute("data-name"));
                    Assert.ok((dashboard.querySelector(".tree-root") as HTMLElement).innerText.indexOf("Options:") !== -1);
                    const filter = dashboard.querySelector(".filterlist") as HTMLElement;
                    filter.click();
                    Assert.equal("Autres", (filter.querySelector("[filter-type=other] .label") as HTMLElement).innerText);
                    const other = filter.querySelector("[filter-type=other]") as HTMLElement;
                    other.click();
                    Assert.equal(0, dashboard.querySelectorAll(".tree-root").length, "The localized filter retains its identity");
                    other.click();
                    Assert.equal(1, dashboard.querySelectorAll(".tree-root").length);
                    Assert.equal("copy current node", (dashboard.querySelector("button") as HTMLElement).innerText);

                    core.config.extensionConfig.DebugPlugin.strings.dashboard = "";
                    core.config.extensionConfig.DebugPlugin.strings.filterText = 42;
                    this.clock.tick(1);
                    Assert.equal("", dashboard.querySelector("h1").textContent, "Empty translations are allowed");
                    Assert.equal("filter text", dashboard.querySelector("input").placeholder, "Invalid values use English");

                    core.config.extensionConfig.DebugPlugin.strings = null;
                    this.clock.tick(1);
                    Assert.equal("dashboard", dashboard.querySelector("h1").textContent);
                    Assert.equal("show dashboard", show.innerText);
                }
            });
        }

        this.testCase({
            name: "Initial overrides are instance-local and refresh cached tree messages",
            test: () => {
                const strings = resolveDebugPluginStrings({
                    dashboard: "Localized dashboard",
                    empty: "No properties",
                    timestamp: "Time {time}",
                    seconds: "{seconds} sec",
                    namedObjectNode: "{count} properties in {key}"
                });
                const createDashboard = (resources?: IDebugPluginStrings) => new Dashboard({
                    prefix: "localization-tree", trackers: [], excludeKeys: [], maxMessages: 10,
                    includeFunctions: false, strings: resources
                });
                const localized = createDashboard(strings);
                const english = createDashboard();
                this.onDone(() => {
                    localized.hide();
                    english.hide();
                });
                localized.newLogEntry({}, 1234);
                localized.show();
                english.show();
                Assert.equal("Localized dashboard", localized.getElm().querySelector("h1").textContent);
                Assert.equal("dashboard", english.getElm().querySelector("h1").textContent);
                let root = localized.getElm().querySelector(".tree-root") as HTMLElement;
                Assert.ok(root.innerText.indexOf("Time") !== -1);
                Assert.ok(root.innerText.indexOf("1.234 sec") !== -1);
                Assert.ok(root.innerText.indexOf("0 properties in obj") !== -1);
                root.focus();
                root.click();
                Assert.ok(root.innerText.indexOf("No properties") !== -1);
                localized.setStrings(resolveDebugPluginStrings({ empty: "Empty again" }));
                root = localized.getElm().querySelector(".tree-root") as HTMLElement;
                root.focus();
                root.click();
                Assert.ok(root.innerText.indexOf("Empty again") !== -1, "Cached entries use the replacement resources");
            }
        });

        this.testCase({
            name: "Control-only translations preserve expanded trees and keyboard focus",
            test: () => {
                const dashboard = new Dashboard({
                    prefix: "localization-focus", trackers: [], excludeKeys: [], maxMessages: 10,
                    includeFunctions: false
                });
                this.onDone(() => dashboard.hide());
                dashboard.newLogEntry({ child: "value" }, 1234);
                dashboard.show();
                const root = dashboard.getElm().querySelector(".tree-root") as HTMLElement;
                root.focus();
                root.click();
                const expandedText = root.innerText;
                Assert.ok(expandedText.indexOf("value") !== -1, "The log entry is expanded");
                const strings = resolveDebugPluginStrings();
                const controlKeys: (keyof IDebugPluginStrings)[] = [
                    "dashboard", "showDashboard", "closeDashboard", "clearEvents", "copyCurrentNode",
                    "filterText", "filterNodes", "other", "appInsights", "complete"
                ];
                for (const key of controlKeys) {
                    strings[key] = "Localized " + key;
                    dashboard.setStrings(resolveDebugPluginStrings(strings));
                    Assert.equal(root, dashboard.getElm().querySelector(".tree-root"), key + " preserves the node");
                    Assert.equal(expandedText, root.innerText, key + " preserves expansion");
                    Assert.equal(root, document.activeElement, key + " preserves focus");
                }
                Assert.equal("Localized dashboard", dashboard.getElm().querySelector("h1").textContent);
                dashboard.setStrings(resolveDebugPluginStrings(strings));
                Assert.equal(root, document.activeElement, "Unchanged resources preserve focus");
            }
        });

        this.testCase({
            name: "Elapsed-time templates receive the entire seconds value",
            test: () => {
                const cases = [
                    { tm: 0, seconds: "0.000" },
                    { tm: 1234, seconds: "1.234" },
                    { tm: 12345, seconds: "12.345" },
                    { tm: 1234567, seconds: "1234.567" }
                ];
                for (const value of cases) {
                    for (const template of ["{seconds}s", "elapsed {seconds} sec", ""]) {
                        const entry = new LogEntry({}, value.tm, "entry", 0, "other", false,
                            resolveDebugPluginStrings({ seconds: template }));
                        const time = entry.render("", [], false).querySelector(".obj-time").textContent;
                        let expected = template.replace("{seconds}", value.seconds);
                        while (expected.length <= 9) {
                            expected = " " + expected;
                        }
                        Assert.equal("[" + expected + "]", time, value.tm + " ms with template " + template);
                    }
                }
            }
        });

        this.testCase({
            name: "Whole-message templates reorder values without interpreting them as markup or placeholders",
            test: () => {
                const value: any = { child: {} };
                value.child.back = value;
                const strings = resolveDebugPluginStrings({
                    circularValue: "{name}: reference {key}",
                    circularNode: "{name}: node {key}",
                    maxDepth: "Depth limit",
                    namedObjectNode: "{key} <img src=x>"
                });
                Assert.equal("<circular (back - \"Object\")>",
                    traverseAndReplace(value, 16, 0, [], [], false)["child"].back);
                Assert.equal("Object: reference back",
                    traverseAndReplace(value, 16, 0, [], [], false, strings)["child"].back);
                Assert.equal("Depth limit", traverseAndReplace(value, 0, 0, [], [], false, strings)["child"]);
                Assert.equal("{name} / $& / {name}",
                    formatDebugPluginMessage("{key} / {name} / {key}", { key: "{name}", name: "$&" }));
                const result = formatLogElements({}, null, "value", 0, "value", [], [], false, strings);
                Assert.equal("value <img src=x>", result.root.textContent);
                Assert.equal(null, result.root.querySelector("img"), "Translations remain text when a filter matches");
                const circular = formatLogElements({ back: value }, null, "tree", 0, "", [], [value], false, strings).root as HTMLElement;
                document.getElementById("qunit-fixture").appendChild(circular);
                circular.focus();
                circular.click();
                Assert.ok(circular.innerText.indexOf("Object: node back") !== -1, "Rendered circular markers use the template");
                Assert.equal("dashboard", defaultDebugPluginStrings.dashboard, "Overrides never mutate shared defaults");
            }
        });
    }
}

export function runTests() {
    new LocalizationTests().registerTests();
}
