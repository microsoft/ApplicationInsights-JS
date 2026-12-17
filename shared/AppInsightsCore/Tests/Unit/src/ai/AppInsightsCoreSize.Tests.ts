import { Assert, AITestClass } from "@microsoft/ai-test-framework";
import { dumpObj } from '@nevware21/ts-utils';
import { createPromise, doAwait, IPromise } from '@nevware21/ts-async';
import * as pako from "pako";

const PACKAGE_JSON = "../package.json";

function removeTrailingComma(text) {
    return text.replace(/,(\s*[}\],])/g, "$1");
}

function _loadPackageJson(cb:(isNightly: boolean, packageJson: any) => IPromise<void>): IPromise<void> {
    return createPromise<void>((testCompleted, testFailed) => {
        function _handleCallback(packageJson: any) {
            let version = packageJson.version || "unknown";
            let isNightly = version.includes("nightly") || version.includes("dev");
            doAwait(cb(isNightly, packageJson), () => {
                testCompleted();
            }, (error) => {
                Assert.ok(false, `checkIsNightlyBuild error: ${error}`);
                testFailed(error);
            });
        }

        fetch(PACKAGE_JSON).then((response) => {
            if (!response.ok) {
                Assert.ok(false, `fetch package.json error: ${dumpObj(response)}`);
                _handleCallback(false);
            } else {
                return response.text().then((content) => {
                    let json = JSON.parse(removeTrailingComma(content));
                    _handleCallback(json);
                }, (error) => {
                    Assert.ok(false, `fetch package.json error: ${error}`);
                    _handleCallback({});
                });
            }
        }, (error) => {
            Assert.ok(false, `fetch package.json error: ${error}`);
            _handleCallback({});
        });
    });
}

function _checkSize(checkType: string, maxSize: number, size: number, isNightly: boolean): void {
    if (isNightly) {
        maxSize += .5;
    }

    Assert.ok(size <= maxSize, `exceed ${maxSize} KB, current ${checkType} size is: ${size} KB`);
}

export class AppInsightsCoreSizeCheck extends AITestClass {
    private readonly MAX_RAW_SIZE = 141;
    private readonly MAX_BUNDLE_SIZE = 141.5;
    private readonly MAX_RAW_DEFLATE_SIZE = 57;
    private readonly MAX_BUNDLE_DEFLATE_SIZE = 57.25;
    private readonly rawFilePath = "../dist/es5/index.min.js";
    private readonly prodFilePath = "../browser/es5/applicationinsights-core-js.min.js";

    public testInitialize() {
    }

    public testCleanup() {
    }

    public registerTests() {
        this.addRawFileSizeCheck();
        this.addProdFileSizeCheck();
        this.addRolldownPureAnnotationCheck();
    }

    constructor() {
        super("AppInsightsCoreSizeCheck");
    }

    private addRawFileSizeCheck(): void {
        this._fileSizeCheck(false);
    }

    private addProdFileSizeCheck(): void {
        this._fileSizeCheck(true);
    }

    private addRolldownPureAnnotationCheck(): void {
        // The rollup-bundled dist (the package "main" entry)
        this._checkPureAnnotations(this.rawFilePath, "AppInsightsCore dist");
        // The per-module dist-es5 tsc output (the package "module" entry that
        // modern bundlers such as Rolldown / Vite 8 import). See issue #2736.
        this._checkPureAnnotations("../dist-es5/ext/extUtils.js", "AppInsightsCore dist-es5 (module)");
    }

    private _checkPureAnnotations(filePath: string, label: string): void {
        this.testCase({
            name: `Test ${label} contains valid PURE annotations`,
            test: () => {
                let request = new Request(filePath, { method: "GET" });
                return fetch(request).then((response) => {
                    if (!response.ok) {
                        Assert.ok(false, `fetch ${label} for PURE annotation check error: ${response.statusText}`);
                        return;
                    }

                    return response.text().then((text) => {
                        // Validate the output no longer contains spaced PURE comment forms.
                        let nonCanonicalPurePattern = /\(\s+\/\*\s*[#@]__PURE__\s*\*\/|\(\s*\/\*\s*[#@]__PURE__\s*\*\/\s+/g;
                        let matches = text.match(nonCanonicalPurePattern) || [];
                        Assert.equal(0, matches.length, `Found ${matches.length} non-canonical PURE annotations in ${label}`);

                        let pureLiteralPattern = /\/\*\s*[#@]__PURE__\s*\*\/\s*(?:null|true|false|["']|[-+]?\d)/g;
                        matches = text.match(pureLiteralPattern) || [];
                        Assert.equal(0, matches.length, `Found ${matches.length} PURE annotations on literals in ${label}`);
                    }, (error) => {
                        Assert.ok(false, `${label} PURE annotation check response error: ${error}`);
                    });
                }).catch((error: Error) => {
                    Assert.ok(false, `${label} PURE annotation check error: ${error}`);
                });
            }
        });
    }
    
    private _fileSizeCheck(isProd: boolean): void {
        let _filePath = isProd? this.prodFilePath : this.rawFilePath;
        let _maxFullSize = isProd ? this.MAX_BUNDLE_SIZE : this.MAX_RAW_SIZE;
        let _maxDeflateSize = isProd ? this.MAX_BUNDLE_DEFLATE_SIZE : this.MAX_RAW_DEFLATE_SIZE;
        let postfix = isProd ? "" : "-raw";
        let fileName = _filePath.split("..")[1];
        this.testCase({
            name: `Test applicationinsights-core${postfix} deflate size`,
            test: () => {
                Assert.ok(true, `test file: ${fileName}`);
                return _loadPackageJson((isNightly, packageJson) => {
                    Assert.ok(true, `  checking : ${packageJson.name || "??"} v${packageJson.version || "unknown"}`);
                    let request = new Request(_filePath, {method:"GET"});
                    return fetch(request).then((response) => {
                        if (!response.ok) {
                            Assert.ok(false, `applicationinsights-core${postfix} deflate size error: ${response.statusText}`);
                            return;
                        } else {
                            return response.text().then(text => {
                                let size = Math.ceil((text.length/1024) * 100) / 100.0;
                                _checkSize("bundle", _maxFullSize, size, isNightly);

                                let deflateSize = Math.ceil((pako.deflate(text).length/1024) * 100) / 100.0;
                                _checkSize("deflate", _maxDeflateSize, deflateSize, isNightly);
                                Assert.ok(deflateSize <= _maxDeflateSize ,`max ${_maxDeflateSize} KB, current deflate size is: ${deflateSize} KB`);
                            }).catch((error) => {
                                Assert.ok(false, `applicationinsights-core${postfix} response error: ${error}`);
                            });
                        }
                    }).catch((error: Error) => {
                        Assert.ok(false, `applicationinsights-core${postfix} deflate size error: ${error}`);
                    });
                });
            }
        });
    }
}