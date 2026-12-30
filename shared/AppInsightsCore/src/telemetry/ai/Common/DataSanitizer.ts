// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { asString, isObject, isString, objForEachKey, objHasOwn, strSubstr, strSubstring, strTrim } from "@nevware21/ts-utils";
import { _throwInternal } from "../../../diagnostics/DiagnosticLogger";
import { _eInternalMessageId, eLoggingSeverity } from "../../../enums/ai/LoggingEnums";
import { IConfiguration } from "../../../interfaces/ai/IConfiguration";
import { IDiagnosticLogger } from "../../../interfaces/ai/IDiagnosticLogger";
import { fieldRedaction, getJSON, hasJSON } from "../../../utils/EnvUtils";

/** Character limits applied to telemetry fields before serialization. */
export const enum DataSanitizerValues {
    /**
     * Max length allowed for custom names.
     */
    MAX_NAME_LENGTH = 150,

     /**
      * Max length allowed for Id field in page views.
      */
    MAX_ID_LENGTH = 128,
 
     /**
      * Max length allowed for custom values.
      */
    MAX_PROPERTY_LENGTH = 8192,
 
     /**
      * Max length allowed for names
      */
    MAX_STRING_LENGTH = 1024,
 
     /**
      * Max length allowed for url.
      */
    MAX_URL_LENGTH = 2048,
 
     /**
      * Max length allowed for messages.
      */
    MAX_MESSAGE_LENGTH = 32768,
 
     /**
      * Max length allowed for exceptions.
      */
    // eslint-disable-next-line @typescript-eslint/no-duplicate-enum-values
    MAX_EXCEPTION_LENGTH = 32768
}

/**
 * Truncates the value to at most maxLength UTF-16 code units without splitting a surrogate pair,
 * so a truncated non-BMP character (e.g. emoji or supplementary CJK) is dropped rather than left as a lone high surrogate.
 */
function _dsTruncate(value: string, maxLength: number): string {
    let result = strSubstring(value, 0, maxLength);
    let len = result.length;
    if (len > 0 && len < value.length) {
        let lastCode = result.charCodeAt(len - 1);
        let nextCode = value.charCodeAt(len);
        if (lastCode >= 0xD800 && lastCode <= 0xDBFF && nextCode >= 0xDC00 && nextCode <= 0xDFFF) {
            result = strSubstring(result, 0, len - 1);
        }
    }

    return result;
}

/**
 * Sanitizes a field name and appends a numeric suffix if the resulting name is already in use.
 * @param logger - Receives a warning on truncation.
 * @param key - Original field name.
 * @param map - Destination object whose own keys must be avoided.
 * @returns An available key within the name length limit. The map is not modified.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeKeyAndAddUniqueness(logger: IDiagnosticLogger, key: any, map: any) {
    const field = dataSanitizeKey(logger, key);
    let i = 0;
    let uniqueField = field;
    while (objHasOwn(map, uniqueField)) {
        i++;
        const suffix = i < 1000 ? dsPadNumber(i) : asString(i);
        uniqueField = _dsTruncate(field, DataSanitizerValues.MAX_NAME_LENGTH - suffix.length) + suffix;
    }
    return uniqueField;
}

/**
 * Normalizes a telemetry property or measurement name and limits it to 150 characters.
 * @param logger - Receives a warning on truncation.
 * @param name - Original field name.
 * @returns The sanitized name, which may collide with another truncated name.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeKey(logger: IDiagnosticLogger, name: any) {
    let nameTrunc: String;
    if (name) {
        // Remove any leading or trailing whitespace
        name = strTrim(asString(name));

        // truncate the string to 150 chars
        if (name.length > DataSanitizerValues.MAX_NAME_LENGTH) {
            nameTrunc = _dsTruncate(name, DataSanitizerValues.MAX_NAME_LENGTH);
            _throwInternal(logger,
                eLoggingSeverity.WARNING,
                _eInternalMessageId.NameTooLong,
                "name is too long.  It has been truncated to " + DataSanitizerValues.MAX_NAME_LENGTH + " characters.",
                { name }, true);
        }
    }

    return nameTrunc || name;
}

/**
 * Converts a nonempty value to trimmed text and applies the specified length limit.
 * @param logger - Receives a warning on truncation.
 * @param value - Telemetry value to normalize.
 * @param maxLength - Maximum length, defaulting to 1,024 characters.
 * @returns The normalized text, or the original value for falsy input.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeString(logger: IDiagnosticLogger, value: any, maxLength: number = DataSanitizerValues.MAX_STRING_LENGTH) {
    let valueTrunc : String;
    if (value) {
        maxLength = maxLength ? maxLength : DataSanitizerValues.MAX_STRING_LENGTH; // in case default parameters dont work
        value = strTrim(asString(value));
        if (value.length > maxLength) {
            valueTrunc = _dsTruncate(value, maxLength);
            _throwInternal(logger,
                eLoggingSeverity.WARNING,
                _eInternalMessageId.StringValueTooLong,
                "string value is too long. It has been truncated to " + maxLength + " characters.",
                { value }, true);
        }
    }

    return valueTrunc !== undefined ? valueTrunc : value;
}

/**
 * Applies configured URL redaction before limiting the value to 2,048 characters.
 * @param logger - Receives a warning on truncation.
 * @param url - URL to prepare for telemetry.
 * @param config - SDK settings controlling which URL components to redact.
 * @returns The URL after redaction and length checks.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeUrl(logger: IDiagnosticLogger, url: any, config?: IConfiguration) {
    if (isString(url)) {
        url = fieldRedaction(url, config);
    }
    return dataSanitizeInput(logger, url, DataSanitizerValues.MAX_URL_LENGTH, _eInternalMessageId.UrlTooLong);
}

/**
 * Limits a diagnostic message to 32,768 characters.
 * @param logger - Receives a warning on truncation.
 * @param message - Message to include in telemetry.
 * @returns The original or shortened message.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeMessage(logger: IDiagnosticLogger, message: any) {
    let messageTrunc : String;
    if (message) {
        if (message.length > DataSanitizerValues.MAX_MESSAGE_LENGTH) {
            messageTrunc = _dsTruncate(message, DataSanitizerValues.MAX_MESSAGE_LENGTH);
            _throwInternal(logger,
                eLoggingSeverity.WARNING, _eInternalMessageId.MessageTruncated,
                "message is too long, it has been truncated to " + DataSanitizerValues.MAX_MESSAGE_LENGTH + " characters.",
                { message },
                true);
        }
    }

    return messageTrunc || message;
}

/**
 * Checks the string representation of an exception against the telemetry length limit.
 * @param logger - Receives a warning on truncation.
 * @param exception - Exception value to check.
 * @returns The original value or its text truncated to 32,768 characters.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeException(logger: IDiagnosticLogger, exception: any) {
    let exceptionTrunc : String;
    if (exception) {
        // Make surte its a string
        let value:string = "" + exception;
        if (value.length > DataSanitizerValues.MAX_EXCEPTION_LENGTH) {
            exceptionTrunc = _dsTruncate(value, DataSanitizerValues.MAX_EXCEPTION_LENGTH);
            _throwInternal(logger,
                eLoggingSeverity.WARNING, _eInternalMessageId.ExceptionTruncated, "exception is too long, it has been truncated to " + DataSanitizerValues.MAX_EXCEPTION_LENGTH + " characters.",
                { exception }, true);
        }
    }

    return exceptionTrunc || exception;
}

/**
 * Sanitizes custom property names and values, serializing object values as JSON where possible.
 * @param logger - Receives serialization and truncation diagnostics.
 * @param properties - Custom properties to prepare for ingestion.
 * @returns Properties with unique keys and values limited to 8,192 characters.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeProperties(logger: IDiagnosticLogger, properties: any) {
    if (properties) {
        const tempProps: any = {};
        objForEachKey(properties, (prop, value) => {
            if (isObject(value) && hasJSON()) {
                // Stringify any part C properties
                try {
                    value = getJSON().stringify(value);
                } catch (e) {
                    _throwInternal(logger,eLoggingSeverity.WARNING, _eInternalMessageId.CannotSerializeObjectNonSerializable, "custom property is not valid", { exception: e}, true);
                }
            }
            value = dataSanitizeString(logger, value, DataSanitizerValues.MAX_PROPERTY_LENGTH);
            prop = dataSanitizeKeyAndAddUniqueness(logger, prop, tempProps);
            tempProps[prop] = value;
        });
        properties = tempProps;
    }

    return properties;
}

/**
 * Normalizes measurement names without changing their numeric values.
 * @param logger - Receives diagnostics for invalid or truncated names.
 * @param measurements - Measurements indexed by their original names.
 * @returns Measurements with unique, length-limited keys.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeMeasurements(logger: IDiagnosticLogger, measurements: any) {
    if (measurements) {
        const tempMeasurements: any = {};
        objForEachKey(measurements, (measure, value) => {
            measure = dataSanitizeKeyAndAddUniqueness(logger, measure, tempMeasurements);
            tempMeasurements[measure] = value;
        });

        measurements = tempMeasurements;
    }

    return measurements;
}

/**
 * Limits a telemetry identifier to 128 characters.
 * @param logger - Receives a warning on truncation.
 * @param id - Identifier to include in telemetry.
 * @returns The identifier after applying the length limit.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeId(logger: IDiagnosticLogger, id: string): string {
    return id ? dataSanitizeInput(logger, id, DataSanitizerValues.MAX_ID_LENGTH, _eInternalMessageId.IdTooLong).toString() : id;
}

/**
 * Applies a field-specific length limit to telemetry input.
 * @param logger - Receives diagnostics on truncation.
 * @param input - Value to check.
 * @param maxLength - Maximum permitted length.
 * @param _msgId - Diagnostic identifier to use when the limit is exceeded.
 * @returns The bounded input value.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dataSanitizeInput(logger: IDiagnosticLogger, input: any, maxLength: number, _msgId: _eInternalMessageId) {
    let inputTrunc : String;
    if (input) {
        input = strTrim(asString(input));
        if (input.length > maxLength) {
            inputTrunc = _dsTruncate(input, maxLength);
            _throwInternal(logger,
                eLoggingSeverity.WARNING,
                _msgId,
                "input is too long, it has been truncated to " + maxLength + " characters.",
                { data: input },
                true);
        }
    }

    return inputTrunc !== undefined ? inputTrunc : input;
}

/**
 * Formats a numeric suffix for disambiguating truncated property names.
 * @param num - Nonnegative suffix number.
 * @returns The last three characters after padding the number with leading zeroes.
 */
/*#__NO_SIDE_EFFECTS__*/
export function dsPadNumber(num: number) {
    const s = "00" + num;
    return strSubstr(s, s.length - 3);
}
