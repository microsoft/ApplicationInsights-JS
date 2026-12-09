import { objKeys, strRepeat } from "@nevware21/ts-utils";
import { Assert, AITestClass } from "@microsoft/ai-test-framework";
import { DiagnosticLogger } from "../../../../src/diagnostics/DiagnosticLogger";
import { IConfiguration } from "../../../../src/interfaces/ai/IConfiguration";
import { dataSanitizeInput, dataSanitizeKey, dataSanitizeKeyAndAddUniqueness, dataSanitizeMeasurements, dataSanitizeMessage, dataSanitizeProperties, DataSanitizerValues, dataSanitizeString, dataSanitizeUrl } from "../../../../src/telemetry/ai/Common/DataSanitizer";
import { UrlRedactionOptions } from "../../../../src/enums/ai/UrlRedactionOptions"

export class ApplicationInsightsTests extends AITestClass {
    logger = new DiagnosticLogger();


    public testInitialize() {
   
    }

    public testCleanup() {
    }

    public registerTests() {
        // test cases for sanitizeMessage function
        this.testCase({
            name: 'DataSanitizerTests: messages are well processed.',
            test: () => {
                // const define
                const MAX_MESSAGE_LENGTH = DataSanitizerValues.MAX_MESSAGE_LENGTH;
               
                // use cases
                const messageShort: String = "hi";
                const messageLong = strRepeat("abc", MAX_MESSAGE_LENGTH + 1);
                
                // Assert
                Assert.equal(messageShort.length, dataSanitizeMessage(this.logger, messageShort).length);
                Assert.notEqual(messageLong.length, dataSanitizeMessage(this.logger, messageLong).length);
                Assert.equal(MAX_MESSAGE_LENGTH, dataSanitizeMessage(this.logger, messageLong).length);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: throwInternal function is called correctly in sanitizeMessage function',
            test: () => {
                // const define
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");
                const MAX_MESSAGE_LENGTH = DataSanitizerValues.MAX_MESSAGE_LENGTH;
                
                // use cases
                const messageShort: String = "hi";
                const messageLong = strRepeat("a", MAX_MESSAGE_LENGTH + 2);

                // Act
                dataSanitizeMessage(this.logger, messageShort);
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                dataSanitizeMessage(this.logger, messageLong);
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                dataSanitizeMessage(this.logger, messageLong);
                Assert.ok(loggerStub.calledTwice);
                Assert.equal(2, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: messages are fully logged through console',
            test: () => {
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");

                // const define
                const MAX_MESSAGE_LENGTH = DataSanitizerValues.MAX_MESSAGE_LENGTH;
               
                // use cases
                const messageShort: String = "hi";
                const messageLong = strRepeat("a", MAX_MESSAGE_LENGTH + 1);

                Assert.equal(messageShort, dataSanitizeMessage(this.logger, messageShort));
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                Assert.equal(messageLong.substring(0, MAX_MESSAGE_LENGTH), dataSanitizeMessage(this.logger, messageLong));
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        // test cases for sanitizeString function
        this.testCase({
            name: 'DataSanitizerTest: strings are well processed',
            test: () => {
                // const define
                const MAX_STRING_LENGTH = DataSanitizerValues.MAX_STRING_LENGTH;
               
                // use cases
                const strShort: String = "hi";
                const strLong = strRepeat("a", MAX_STRING_LENGTH + 2);
                
                // Assert
                Assert.equal(strShort.length, dataSanitizeString(this.logger, strShort).length);
                Assert.notEqual(strLong.length, dataSanitizeString(this.logger, strLong).length);
                Assert.equal(MAX_STRING_LENGTH, dataSanitizeString(this.logger, strLong).length);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: throrwInternal function is called correctly in sanitizeString function',
            test: () => {
                // const define
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");
                const MAX_STRING_LENGTH = DataSanitizerValues.MAX_STRING_LENGTH;
                
                // use cases
                const strShort: String = "hi";
                const strLong = strRepeat("a", MAX_STRING_LENGTH + 2);

                // Act
                dataSanitizeString(this.logger, strShort);
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                dataSanitizeString(this.logger, strLong);
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                dataSanitizeString(this.logger, strLong);
                Assert.ok(loggerStub.calledTwice);
                Assert.equal(2, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: strings are fully logged through console',
            test: () => {
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");

                // const define
                const MAX_STRING_LENGTH = DataSanitizerValues.MAX_STRING_LENGTH;
               
                // use cases
                const strShort: String = "hi";
                const strLong = strRepeat("a", MAX_STRING_LENGTH + 2);

                Assert.equal(strShort, dataSanitizeString(this.logger, strShort));
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                Assert.equal(strLong.substring(0, MAX_STRING_LENGTH), dataSanitizeString(this.logger, strLong));
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        // test cases for sanitizeKey function
        this.testCase({
            name: 'DataSanitizerTest: names are well processed',
            test: () => {
                // const define
                const MAX_NAME_LENGTH = DataSanitizerValues.MAX_NAME_LENGTH;
               
                // use cases
                const nameShort: String = "hi";
                const nameLong = strRepeat("a", MAX_NAME_LENGTH + 2);
                
                // Assert
                Assert.equal(nameShort.length, dataSanitizeKey(this.logger, nameShort).length);
                Assert.notEqual(nameLong.length, dataSanitizeKey(this.logger, nameLong).length);
                Assert.equal(MAX_NAME_LENGTH, dataSanitizeKey(this.logger, nameLong).length);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: throrwInternal function is called correctly in sanitizeKey function',
            test: () => {
                // const define
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");
                const MAX_NAME_LENGTH = DataSanitizerValues.MAX_NAME_LENGTH;
                
                // use cases
                const nameShort: String = "hi";
                const nameLong = strRepeat("a", MAX_NAME_LENGTH + 2);

                // Act
                dataSanitizeKey(this.logger, nameShort);
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                dataSanitizeKey(this.logger, nameLong);
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                dataSanitizeKey(this.logger, nameLong);
                Assert.ok(loggerStub.calledTwice);
                Assert.equal(2, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: names are fully logged through console',
            test: () => {
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");

                // const define
                const MAX_NAME_LENGTH = DataSanitizerValues.MAX_NAME_LENGTH;
               
                // use cases
                const nameShort: String = "hi";
                const nameLong = strRepeat("a", MAX_NAME_LENGTH + 2);

                Assert.equal(nameShort, dataSanitizeKey(this.logger, nameShort));
                Assert.ok(loggerStub.notCalled);

                Assert.equal(nameLong.substring(0, MAX_NAME_LENGTH), dataSanitizeKey(this.logger, nameLong));
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: truncation does not split surrogate pairs',
            test: () => {
                const MAX_NAME_LENGTH = DataSanitizerValues.MAX_NAME_LENGTH;
                const MAX_STRING_LENGTH = DataSanitizerValues.MAX_STRING_LENGTH;
                const MAX_MESSAGE_LENGTH = DataSanitizerValues.MAX_MESSAGE_LENGTH;
                const emoji = "\uD83D\uDE00";
                const hasLoneSurrogate = (value: string) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);

                // The pair straddles the limit, so it must be dropped entirely
                const name = strRepeat("a", MAX_NAME_LENGTH - 1) + emoji + "b";
                const nameResult = dataSanitizeKey(this.logger, name);
                Assert.equal(strRepeat("a", MAX_NAME_LENGTH - 1), nameResult);
                Assert.ok(!hasLoneSurrogate(nameResult));

                // The pair ends exactly at the limit, so it is kept
                const str = strRepeat("a", MAX_STRING_LENGTH - 2) + emoji + "b";
                Assert.equal(strRepeat("a", MAX_STRING_LENGTH - 2) + emoji, dataSanitizeString(this.logger, str));

                const message = strRepeat("a", MAX_MESSAGE_LENGTH - 1) + emoji;
                Assert.ok(!hasLoneSurrogate(dataSanitizeMessage(this.logger, message)));

                const input = strRepeat("a", 9) + emoji;
                Assert.equal(strRepeat("a", 9), dataSanitizeInput(this.logger, input, 10, 0));

                // Uniqueness shortening of a truncated key must also respect pairs
                const longKey = strRepeat("a", MAX_NAME_LENGTH - 4) + emoji + strRepeat("b", 10);
                const map: any = {};
                map[dataSanitizeKeyAndAddUniqueness(this.logger, longKey, map)] = 1;
                const uniqueKey = dataSanitizeKeyAndAddUniqueness(this.logger, longKey, map);
                Assert.equal(strRepeat("a", MAX_NAME_LENGTH - 4) + "001", uniqueKey);
                Assert.ok(!hasLoneSurrogate(uniqueKey));
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: preserve empty surrogate-safe truncation results',
            test: () => {
                const emoji = "\uD83D\uDE00";
                Assert.equal("", dataSanitizeString(this.logger, emoji, 1));
                Assert.equal("", dataSanitizeInput(this.logger, emoji, 1, 0));
                Assert.equal(emoji, dataSanitizeString(this.logger, emoji, 2));
                Assert.equal(emoji, dataSanitizeInput(this.logger, emoji, 2, 0));
            }
        });

        this.testCase({
            name: "DataSanitizerTests: inherited property names remain unchanged unless an own key collides",
            test: () => {
                const properties = {
                    toString: "string value",
                    constructor: "constructor value",
                    hasOwnProperty: "own property value"
                };
                const measurements = {
                    toString: 0,
                    constructor: 1,
                    hasOwnProperty: 2
                };

                Assert.deepEqual(properties, dataSanitizeProperties(this.logger, properties));
                Assert.deepEqual(measurements, dataSanitizeMeasurements(this.logger, measurements));
                Assert.equal("toString001", dataSanitizeKeyAndAddUniqueness(this.logger, "toString", { toString: undefined }));
            }
        });

        this.testCase({
            name: "DataSanitizerTests: uniqueness suffixes grow beyond three digits without splitting surrogate pairs",
            test: () => {
                const prefix = strRepeat("a", DataSanitizerValues.MAX_NAME_LENGTH - 5);
                const emoji = "\uD83D\uDE00";
                const key = prefix + emoji + "bbb";
                const asciiKey = strRepeat("b", DataSanitizerValues.MAX_NAME_LENGTH);
                const map: { [key: string]: number } = {};
                map[key] = 0;
                map[asciiKey] = 0;
                for (let i = 0; i < 1000; i++) {
                    const suffix = ("00" + i).slice(-3);
                    map[prefix + emoji + suffix] = i;
                    map[asciiKey.slice(0, -3) + suffix] = i;
                }

                const uniqueKey = dataSanitizeKeyAndAddUniqueness(this.logger, key, map);
                Assert.equal(prefix + "1000", uniqueKey);
                Assert.ok(uniqueKey.length <= DataSanitizerValues.MAX_NAME_LENGTH);
                map[uniqueKey] = 1000;
                Assert.equal(prefix + "1001", dataSanitizeKeyAndAddUniqueness(this.logger, key, map));
                const asciiUniqueKey = dataSanitizeKeyAndAddUniqueness(this.logger, asciiKey, map);
                Assert.equal(asciiKey.slice(0, -4) + "1000", asciiUniqueKey);
                Assert.equal(DataSanitizerValues.MAX_NAME_LENGTH, asciiUniqueKey.length);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: unchanged property keys do not overwrite earlier truncated keys',
            test: () => {
                const prefix = strRepeat("a", DataSanitizerValues.MAX_NAME_LENGTH - 1);
                const properties: { [key: string]: string } = {};
                properties[prefix + "\uD83D\uDE00"] = "longer key";
                properties[prefix] = "prefix key";

                const result = dataSanitizeProperties(this.logger, properties);
                Assert.equal(2, objKeys(result).length);
                Assert.equal("longer key", result[prefix]);
                Assert.equal("prefix key", result[strRepeat("a", DataSanitizerValues.MAX_NAME_LENGTH - 3) + "001"]);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: unchanged measurement keys do not overwrite earlier truncated keys',
            test: () => {
                const prefix = strRepeat("a", DataSanitizerValues.MAX_NAME_LENGTH - 1);
                const measurements: { [key: string]: number } = {};
                measurements[prefix + "\uD83D\uDE00"] = 0;
                measurements[prefix] = 2;

                const result = dataSanitizeMeasurements(this.logger, measurements);
                Assert.equal(2, objKeys(result).length);
                Assert.equal(0, result[prefix]);
                Assert.equal(2, result[strRepeat("a", DataSanitizerValues.MAX_NAME_LENGTH - 3) + "001"]);
            }
        });

        // test cases for sanitizeInput function
        this.testCase({
            name: 'DataSanitizerTest: inputs are well processed',
            test: () => {
                const MAX_INPUT_LENGTH = 1024;

                // use cases
                const inputShort: String = "hi";
                const inputLong = strRepeat("a", MAX_INPUT_LENGTH + 2);
                
                // Assert
                Assert.equal(inputShort.length, dataSanitizeInput(this.logger, inputShort, MAX_INPUT_LENGTH, 0).length);
                Assert.notEqual(inputLong.length, dataSanitizeInput(this.logger, inputLong, MAX_INPUT_LENGTH, 0).length);
                Assert.equal(MAX_INPUT_LENGTH, dataSanitizeInput(this.logger, inputLong, MAX_INPUT_LENGTH, 0).length);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: throwInternal function is called correctly in sanitizeInput function',
            test: () => {
                // const define
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");
                const MAX_INPUT_LENGTH = 1024;
                
                // use cases
                const inputShort: String = "hi";
                const inputLong = strRepeat("a", MAX_INPUT_LENGTH + 2);

                // Act
                dataSanitizeInput(this.logger, inputShort, MAX_INPUT_LENGTH, 0);
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                dataSanitizeInput(this.logger, inputLong, MAX_INPUT_LENGTH, 0);
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                dataSanitizeInput(this.logger, inputLong, MAX_INPUT_LENGTH, 0);
                Assert.ok(loggerStub.calledTwice);
                Assert.equal(2, loggerStub.callCount);

                loggerStub.restore();
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: inputs are fully logged through console',
            test: () => {
                const loggerStub = this.sandbox.stub(this.logger , "throwInternal");

                // const define
                const MAX_INPUT_LENGTH = 1024;
               
                // use cases
                const inputShort: String = "hi";
                const inputLong = strRepeat("a", MAX_INPUT_LENGTH + 2);

                Assert.equal(inputShort, dataSanitizeInput(this.logger, inputShort, MAX_INPUT_LENGTH, 0));
                Assert.ok(loggerStub.notCalled);
                Assert.equal(0, loggerStub.callCount);

                Assert.equal(inputLong.substring(0, MAX_INPUT_LENGTH), dataSanitizeInput(this.logger, inputLong, MAX_INPUT_LENGTH, 0));
                Assert.ok(loggerStub.calledOnce);
                Assert.equal(1, loggerStub.callCount);

                loggerStub.restore();
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl properly redacts credentials in URLs with config enabled',
            test: () => {
                // URLs with credentials
                let config = {} as IConfiguration;
                const urlWithCredentials = "https://username:password@example.com/path";
                const expectedRedactedUrl = "https://REDACTED:REDACTED@example.com/path";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, urlWithCredentials, config);
                Assert.equal(expectedRedactedUrl, result);
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl properly redacts credentials in URLs with config disabled',
            test: () => {
                // URLs with credentials
                let config = {redactUrls: false} as IConfiguration;
                const urlWithCredentials = "https://username:password@example.com/path";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, urlWithCredentials, config);
                Assert.equal(urlWithCredentials, result);
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl handles invalid URLs',
            test: () => {
                // Invalid URL that will cause URL constructor to throw
                const invalidUrl = 123545;

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, invalidUrl);
                Assert.equal(invalidUrl, result, "Invalid URLs should be returned unchanged");
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl still enforces maximum length after redaction',
            test: () => {
                // Setup
                let config = {} as IConfiguration;
                const loggerStub = this.sandbox.stub(this.logger, "throwInternal");
                const MAX_URL_LENGTH = DataSanitizerValues.MAX_URL_LENGTH;

                // Create a very long URL with sensitive information
                const longBaseUrl = "https://username:password@example.com/";
                const longPathPart = strRepeat("a", MAX_URL_LENGTH);
                const longUrl = longBaseUrl + longPathPart;

                // Act
                const result = dataSanitizeUrl(this.logger, longUrl, config);

                // Assert
                Assert.equal(MAX_URL_LENGTH, result.length, "URL should be truncated to maximum length");
                Assert.equal(true, result.indexOf("REDACTED") > -1, "Redaction should happen before truncation");
                Assert.ok(loggerStub.calledOnce, "Logger should be called once for oversized URL");

                const spacedValueUrl = "GET https://example.com/api?sig=" + strRepeat("secret ", MAX_URL_LENGTH);
                Assert.equal("GET https://example.com/api?sig=REDACTED", dataSanitizeUrl(this.logger, spacedValueUrl, config),
                    "The complete spaced query value is redacted before checking the maximum length");
                Assert.ok(loggerStub.calledOnce, "A short redacted dependency name does not produce a truncation warning");

                const longCredentialsUrl = "GET http://" + strRepeat("u", MAX_URL_LENGTH) + ":" + strRepeat("p", MAX_URL_LENGTH)
                    + "@127.0.0.1:59368/api/longpw?sig=secret";
                Assert.equal("GET http://REDACTED:REDACTED@127.0.0.1:59368/api/longpw?sig=REDACTED",
                    dataSanitizeUrl(this.logger, longCredentialsUrl, config), "Credentials are fully redacted before URL truncation");
                Assert.ok(loggerStub.calledOnce, "Long credentials do not trigger truncation after being redacted");

                loggerStub.restore();
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl handles null and undefined inputs',
            test: () => {
                // Act & Assert
                const nullResult = dataSanitizeUrl(this.logger, null);
                Assert.equal(null, nullResult, "Null input should return null");

                const undefinedResult = dataSanitizeUrl(this.logger, undefined);
                Assert.equal(undefined, undefinedResult, "Undefined input should return undefined");
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl preserves URLs with no sensitive information',
            test: () => {
                // URL with no sensitive information
                let config = {} as IConfiguration;
                const safeUrl = "https://example.com/api?param1=value1&param2=value2";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, safeUrl, config);
                Assert.equal(safeUrl, result, "URL with no sensitive info should remain unchanged");
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl properly redacts sensitive query parameters',
            test: () => {
                // URLs with sensitive query parameters
                let config = {} as IConfiguration;
                const urlWithSensitiveParams = "https://example.com/api?Signature=secret&normal=value"
                    + "&X-Amz-Signature=signature&X-Amz-Credential=key%2Fregion%2Fs3&X-Amz-Security-Token=token%2Bvalue#section";
                const expectedRedactedUrl = "https://example.com/api?Signature=REDACTED&normal=value"
                    + "&X-Amz-Signature=REDACTED&X-Amz-Credential=REDACTED&X-Amz-Security-Token=REDACTED#section";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, urlWithSensitiveParams, config);
                Assert.equal(expectedRedactedUrl, result);

                config.redactUrls = false;
                Assert.equal(urlWithSensitiveParams, dataSanitizeUrl(this.logger, urlWithSensitiveParams, config));

                config.redactUrls = true;
                Assert.equal(expectedRedactedUrl, dataSanitizeUrl(this.logger, urlWithSensitiveParams, config));
            }
        });
        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl properly redacts sensitive query parameters (default + custom)',
            test: () => {
                // URLs with sensitive query parameters
                let config = {
                    redactUrls: UrlRedactionOptions.appendToDefault,
                    redactQueryParams: ["authorize", "api_key", "password"]
                } as IConfiguration;
                const urlWithSensitiveParams = "https://example.com/api?Signature=secret&authorize=value"
                    + "&X-Amz-Signature=signature&X-Amz-Credential=credential&X-Amz-Security-Token=token";
                const expectedRedactedUrl = "https://example.com/api?Signature=REDACTED&authorize=REDACTED"
                    + "&X-Amz-Signature=REDACTED&X-Amz-Credential=REDACTED&X-Amz-Security-Token=REDACTED";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, urlWithSensitiveParams, config);
                Assert.equal(expectedRedactedUrl, result);
            }
        });

        this.testCase({
            name: 'DataSanitizerTests: dataSanitizeUrl properly redacts sensitive query parameters (only custom)',
            test: () => {
                // URLs with sensitive query parameters
                let config = {
                    redactUrls: UrlRedactionOptions.replaceDefault,
                    redactQueryParams: ["authorize", "api_key", "password"]
                } as IConfiguration;
                const urlWithSensitiveParams = "https://example.com/api?Signature=secret&authorize=value"
                    + "&X-Amz-Signature=signature&X-Amz-Credential=credential&X-Amz-Security-Token=token";
                const expectedRedactedUrl = "https://example.com/api?Signature=secret&authorize=REDACTED"
                    + "&X-Amz-Signature=signature&X-Amz-Credential=credential&X-Amz-Security-Token=token";

                // Act & Assert
                const result = dataSanitizeUrl(this.logger, urlWithSensitiveParams, config);
                Assert.equal(expectedRedactedUrl, result);
            }
        });
    }
}
