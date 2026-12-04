// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrIndexOf } from "@microsoft/applicationinsights-core-js";

function _isActivationKey(evt: KeyboardEvent) {
    return evt.keyCode === 13 || evt.keyCode === 32;
}

export class FilterList {

    private el: HTMLElement;
    private filterList: string[];
    private children: HTMLElement[] = [];

    constructor(
        parent: HTMLElement,
        trackers: string[],
        toggleCb: () => void
    ) {
        const _self = this;
        let active = false;

        trackers = trackers.concat("other");
        _self.filterList = [];

        _self.el = document.createElement("div");
        _self.el.className = "filterlist";

        const inputEl = document.createElement("div");
        inputEl.className = "filterlist-input";
        inputEl.innerText = "filter nodes...";
        inputEl.setAttribute("tabindex", "0");
        inputEl.setAttribute("role", "button");
        inputEl.setAttribute("aria-expanded", "false");
        _self.el.appendChild(inputEl);

        const dropdownMenuEl = document.createElement("div");
        dropdownMenuEl.className = "filterlist-dropdown";
        dropdownMenuEl.setAttribute("role", "group");
        _self.el.appendChild(dropdownMenuEl)

        inputEl.onkeydown = (evt) => {
            if (_isActivationKey(evt)) {
                evt.preventDefault();
                evt.stopPropagation();
                if (!evt.repeat) {
                    if (!active) {
                        _showDropdown();
                    } else {
                        _hideDropdown();
                    }
                }
            }
        }

        dropdownMenuEl.onkeyup = (evt) => {
            if (active && evt.keyCode === 27) {
                evt.stopPropagation();
                _hideDropdown();
            }
        }

        function _setChecked(chEl: HTMLElement, checked: boolean) {
            (chEl.childNodes[0] as HTMLElement).className = checked ? "checkbox on" : "checkbox off";
            chEl.setAttribute("aria-checked", checked ? "true" : "false");
        }

        for (const t of trackers) {
            const chEl = document.createElement("div");
            chEl.setAttribute("tabindex", "0");
            chEl.setAttribute("filter-type", t);
            chEl.setAttribute("role", "checkbox");
            chEl.className = "filterlist-toggle";

            const checkbox = document.createElement("div");
            checkbox.className = "checkbox on"

            const label = document.createElement("span");
            label.className = "label";
            label.innerText = t;

            chEl.appendChild(checkbox);
            chEl.appendChild(label);
            _setChecked(chEl, true);

            const _toggle = (shiftKey: boolean) => {
                if (checkbox.className === "checkbox off") {
                    if (shiftKey) {
                        _self.filterList = trackers.concat();
                        for (const ch of _self.children) {
                            _setChecked(ch, false);
                        }
                    }
                    _self.filterList.splice(arrIndexOf(_self.filterList, t), 1);
                    _setChecked(chEl, true);
                } else {
                    if (shiftKey) {
                        _self.filterList = [];
                        for (const ch of _self.children) {
                            _setChecked(ch, true);
                        }
                    }
                    _self.filterList.push(t);
                    _setChecked(chEl, false);
                }
                toggleCb();
            }

            chEl.onkeyup = (evt) => {
                if (active && evt.keyCode === 27) {
                    evt.stopPropagation();
                    _hideDropdown();
                }
            }

            chEl.onkeydown = (evt) => {
                if (_isActivationKey(evt)) {
                    evt.preventDefault();
                    evt.stopPropagation();
                    if (!evt.repeat) {
                        _toggle(evt.shiftKey);
                    }
                }
            }

            chEl.onclick = (evt) => {
                evt.stopPropagation();
                chEl.focus();
                _toggle(evt.shiftKey);
            }
            _self.children.push(chEl);
        }

        function _hideDropdown() {
            active = false;
            inputEl.setAttribute("aria-expanded", "false");
            for (const ch of _self.children) {
                dropdownMenuEl.removeChild(ch);
            }
            inputEl.focus();
        }

        function _showDropdown() {
            active = true;
            inputEl.setAttribute("aria-expanded", "true");
            for (const ch of _self.children) {
                dropdownMenuEl.appendChild(ch);
            }
            if (_self.children.length) {
                _self.children[0].focus();
            }
        }

        _self.el.onkeyup = (evt) => {
            if (active && evt.keyCode === 27) {
                evt.stopPropagation();
                _hideDropdown();
            }
        }

        _self.el.onclick = () => {
            if (!active) {
                _showDropdown();
            } else {
                _hideDropdown();
            }
        }

        parent.appendChild(_self.el);
    }

    getCurrentFilter = () => {
        return this.filterList;
    }
}
