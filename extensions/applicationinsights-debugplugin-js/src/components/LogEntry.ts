import {
    isArray, isBoolean, isError, isFunction, isNumber, isObject, isString, objToString
} from "@microsoft/applicationinsights-core-js";
import { IDebugPluginStrings, defaultDebugPluginStrings, formatDebugPluginMessage } from "../localization/Strings";
import { MAX_DEPTH, formatLogElements, getTargetKeys, getTargetName, makeRegex, toggleClassName, traverseAndReplace } from "./helpers";

export class LogEntry {
    isKeep: () => boolean;
    isMatch: (textFilter: string, excludedKeys: string[], includeFunctions: boolean) => boolean;
    render: (searchText: string, excludeKeys: string[], includeFunctions: boolean) => HTMLElement;
    getEl: () => HTMLElement;
    getKind: () => string;
    setStrings: (strings: IDebugPluginStrings) => void;

    constructor(target: Object, tm: number, key?: string | (() => string), level?: number, kind?: string, keep?: boolean,
        strings: IDebugPluginStrings = defaultDebugPluginStrings) {
        let _self = this;
        let searchContent: any = null;
        let lastTextFilter: string;
        let theEl: HTMLElement = null;

        _self.setStrings = (value) => {
            strings = value;
            searchContent = null;
            theEl = null;
        };

        _self.isKeep = () => {
            return !!keep;
        }

        function _testValue(rg: RegExp, value: string) {
            if (rg && value) {
                return rg.exec(value) !== null;
            }

            return false;
        }

        function _testObj(rg: RegExp, value: any, excludedKeys: string[], includeFunctions: boolean): boolean {
            if (value !== null && value !== undefined && value !== "") {
                if (isArray(value)) {
                    for (let lp = 0; lp < value.length; lp++) {
                        if (_testObj(rg, value[lp], excludedKeys, includeFunctions)) {
                            return true;
                        }
                    }
                } else if (isObject(value) || isError(value)) {
                    let keys = getTargetKeys(value, excludedKeys, includeFunctions);
                    for (let lp = 0; lp < keys.length; lp++) {
                        let key = keys[lp];
                        if (_testValue(rg, key) || _testObj(rg, value[key], excludedKeys, includeFunctions)) {
                            return true;
                        }
                    }
                } else if (isString(value) || isNumber(value) || isBoolean(value)) {
                    return _testValue(rg, objToString(value));
                }
            }

            return false;
        }

        _self.isMatch = (textFilter: string, excludedKeys: string[], includeFunctions: boolean) => {
            let rg = makeRegex(textFilter);
            if (rg) {
                if (_testValue(rg, isFunction(key) ? key() : key)) {
                    return true;
                }

                if (_testValue(rg, getTargetName(_self))) {
                    return true;
                }

                if (!searchContent) {
                    // Delaying creating the search optimization until needed -- for performance
                    searchContent = traverseAndReplace(target, MAX_DEPTH, level, [], excludedKeys, includeFunctions, strings);
                }
                
                return _testObj(rg, searchContent, excludedKeys, includeFunctions);
            }

            return true;
        }

        _self.render = (textFilter: string, excludeKeys: string[], includeFunctions: boolean): HTMLElement => {
            if (!theEl || lastTextFilter !== textFilter) {
                lastTextFilter = textFilter;
                let ms: string = "" + tm;
                while (ms.length < 4) {
                    ms = "0" + ms;
                }

                ms = ms.replace(/^(\d+)(\d{3})$/, (match, seconds: string, fraction: string) => {
                    return formatDebugPluginMessage(strings.seconds, { seconds: seconds + "." + fraction });
                });
                while (ms.length <= 9) {
                    ms = " " + ms;
                }
                theEl = formatLogElements(target, formatDebugPluginMessage(strings.timestamp, { time: ms }),
                    isFunction(key) ? key() : key, level, textFilter, excludeKeys, [], includeFunctions, strings).root;
                toggleClassName(theEl, " tree-root");
            }

            return theEl;
        }

        _self.getEl = () => {
            return theEl;
        }

        _self.getKind = () => {
            return kind;
        }
    }
}
