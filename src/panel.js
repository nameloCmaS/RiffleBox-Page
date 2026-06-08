(function() {
    var panelId = "rifflebox-page-panel";
    var appId = "rifflebox-page-app";
    var positionKey = "rifflebox-page-panel-position";
    var highlightClass = "rifflebox-page-highlight";
    var hoverClass = "rifflebox-page-hover";
    var siblingClass = "rifflebox-page-sibling";
    var styleId = "rifflebox-page-style";
    var state = window.__riffleBoxPageState || {
        view: "profiles",
        weaves: {},
        activeProfileId: "",
        editingSelectorId: "",
        editingParentId: "",
        status: "",
        pickerPrompt: "",
        highlightSignature: "",
        lastData: null,
        sourceQuery: "",
        sourceResults: null,
        compatibilityResult: null,
        selectorDraft: null,
        loaded: false
    };
    var picker = {
        active: false,
        hovered: null,
        childPath: []
    };

    window.__riffleBoxPageState = state;

    function getRuntime() {
        return typeof chrome !== "undefined"
            ? chrome
            : (typeof browser !== "undefined" ? browser : null);
    }

    function id() {
        return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function cssEscape(value) {
        if (window.CSS && typeof window.CSS.escape === "function") {
            return window.CSS.escape(value);
        }
        return String(value).replace(/[^a-zA-Z0-9_-]/g, function(char) {
            return "\\" + char;
        });
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function sendRuntime(message) {
        var runtime = getRuntime();
        return new Promise(function(resolve) {
            if (!runtime || !runtime.runtime || !runtime.runtime.sendMessage) {
                resolve({ ok: false, error: "Extension runtime unavailable." });
                return;
            }

            var settled = false;
            var timeout = setTimeout(function() {
                if (!settled) {
                    settled = true;
                    resolve({ ok: false, error: "Extension runtime timeout." });
                }
            }, 1000);

            try {
                var returned = runtime.runtime.sendMessage(message, function(response) {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    clearTimeout(timeout);
                    resolve(response || { ok: false });
                });

                if (returned && typeof returned.then === "function") {
                    returned.then(function(response) {
                        if (settled) {
                            return;
                        }
                        settled = true;
                        clearTimeout(timeout);
                        resolve(response || { ok: false });
                    }).catch(function(error) {
                        if (settled) {
                            return;
                        }
                        settled = true;
                        clearTimeout(timeout);
                        resolve({ ok: false, error: error.message });
                    });
                }
            } catch (error) {
                settled = true;
                clearTimeout(timeout);
                resolve({ ok: false, error: error.message });
            }
        });
    }

    function parseLockrWeaves(value) {
        if (!value) {
            return {};
        }
        try {
            var parsed = JSON.parse(value);
            return parsed && parsed.data && typeof parsed.data === "object" ? parsed.data : {};
        } catch {
            return {};
        }
    }

    function normalizeSelectors(selectors) {
        var normalized = {};
        var source = selectors && typeof selectors === "object" && !Array.isArray(selectors) ? selectors : {};
        Object.keys(source).forEach(function(key) {
            var selector = source[key] && typeof source[key] === "object" && !Array.isArray(source[key])
                ? Object.assign({}, source[key])
                : {};
            selector.name = selector.name || key;
            selector.css = typeof selector.css === "string" ? selector.css : "";
            selector.xpath = typeof selector.xpath === "string" ? selector.xpath : "";
            selector.type = selector.type || "Text";
            selector.attribute = typeof selector.attribute === "string" ? selector.attribute : "";
            selector.sourceType = selector.sourceType || "dom";
            selector.sourceCss = typeof selector.sourceCss === "string" ? selector.sourceCss : "";
            selector.jsonPath = typeof selector.jsonPath === "string" ? selector.jsonPath : "";
            selector.multiple = selector.multiple === true;
            if (selector.children) {
                selector.children = normalizeSelectors(selector.children);
            }
            normalized[key] = selector;
        });
        return normalized;
    }

    function normalizeWeaves(weaves) {
        var normalized = {};
        var source = weaves && typeof weaves === "object" && !Array.isArray(weaves) ? weaves : {};
        Object.keys(source).forEach(function(key) {
            var weave = source[key] && typeof source[key] === "object" && !Array.isArray(source[key])
                ? Object.assign({}, source[key])
                : {};
            weave.name = weave.name || weave.title || key || "Template";
            weave.selectors = normalizeSelectors(weave.selectors);
            normalized[key] = weave;
        });
        return normalized;
    }

    function saveWeaves() {
        state.weaves = normalizeWeaves(state.weaves);
        return sendRuntime({
            type: "RIFFLEBOX_PAGE_STORAGE_SET",
            key: "weaves",
            value: JSON.stringify({ data: state.weaves })
        });
    }

    function loadWeaves() {
        return sendRuntime({ type: "RIFFLEBOX_PAGE_STORAGE_GET_ALL" }).then(function(response) {
            state.weaves = normalizeWeaves(response && response.ok && response.data
                ? parseLockrWeaves(response.data.weaves)
                : {});
            state.loaded = true;
        });
    }

    function createHeaderButton(label) {
        var button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.style.cssText = [
            "appearance:none",
            "-webkit-appearance:none",
            "border:0",
            "background:transparent",
            "color:#f8fafc",
            "cursor:pointer",
            "font:16px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif",
            "height:28px",
            "line-height:28px",
            "margin:0",
            "padding:0 8px"
        ].join(";");
        return button;
    }

    function getSavedPosition() {
        try {
            return JSON.parse(sessionStorage.getItem(positionKey) || "null");
        } catch {
            return null;
        }
    }

    function savePosition(left, top) {
        try {
            sessionStorage.setItem(positionKey, JSON.stringify({ left: left, top: top }));
        } catch {
            return;
        }
    }

    function getClampedPosition(panel, left, top) {
        var margin = 8;
        var rect = panel.getBoundingClientRect();
        var panelWidth = rect.width || 420;
        var panelHeight = rect.height || 36;
        var maxLeft = Math.max(margin, window.innerWidth - panelWidth - margin);
        var maxTop = Math.max(margin, window.innerHeight - panelHeight - margin);

        return {
            left: Math.min(Math.max(margin, left), maxLeft),
            top: Math.min(Math.max(margin, top), maxTop)
        };
    }

    function setPanelPosition(panel, left, top) {
        var position = getClampedPosition(panel, left, top);
        panel.style.left = position.left + "px";
        panel.style.top = position.top + "px";
        panel.style.right = "auto";
        savePosition(position.left, position.top);
    }

    function clampPanelPosition(panel) {
        var rect = panel.getBoundingClientRect();
        setPanelPosition(panel, rect.left, rect.top);
    }

    function clampPanelPositionSoon(panel) {
        clampPanelPosition(panel);
        setTimeout(function() {
            if (panel.parentNode) {
                clampPanelPosition(panel);
            }
        }, 0);
        setTimeout(function() {
            if (panel.parentNode) {
                clampPanelPosition(panel);
            }
        }, 150);
    }

    function restorePanelPosition(panel) {
        var position = getSavedPosition();
        if (position && typeof position.left === "number" && typeof position.top === "number") {
            setPanelPosition(panel, position.left, position.top);
            return;
        }
        clampPanelPositionSoon(panel);
    }

    function addDragBehavior(panel, header) {
        var dragState = null;

        function startDrag(event) {
            if (event.button !== undefined && event.button !== 0) {
                return;
            }
            if (event.target && event.target.closest && event.target.closest("button")) {
                return;
            }
            var rect = panel.getBoundingClientRect();
            dragState = {
                pointerId: event.pointerId,
                offsetX: event.clientX - rect.left,
                offsetY: event.clientY - rect.top
            };
            event.preventDefault();
            event.stopPropagation();
            panel.style.transition = "none";
            header.style.cursor = "grabbing";
            if (header.setPointerCapture && event.pointerId !== undefined) {
                header.setPointerCapture(event.pointerId);
            }
        }

        function moveDrag(event) {
            if (!dragState) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            setPanelPosition(panel, event.clientX - dragState.offsetX, event.clientY - dragState.offsetY);
        }

        function endDrag() {
            if (!dragState) {
                return;
            }
            dragState = null;
            header.style.cursor = "grab";
        }

        header.addEventListener("pointerdown", startDrag);
        header.addEventListener("pointermove", moveDrag);
        header.addEventListener("pointerup", endDrag);
        header.addEventListener("pointercancel", endDrag);
        window.addEventListener("resize", function() {
            clampPanelPositionSoon(panel);
        });
    }

    function ensurePageStyles() {
        if (document.getElementById(styleId)) {
            return;
        }
        var style = document.createElement("style");
        style.id = styleId;
        style.textContent = [
            "." + highlightClass + "{outline:3px solid #dc2626!important;outline-offset:2px!important;background-color:rgba(220,38,38,0.12)!important;}",
            "." + hoverClass + "{outline:3px solid #16a34a!important;outline-offset:2px!important;background-color:rgba(22,163,74,0.12)!important;}",
            "." + siblingClass + "{outline:2px dashed #2563eb!important;outline-offset:2px!important;background-color:rgba(37,99,235,0.08)!important;}"
        ].join("");
        (document.head || document.documentElement).appendChild(style);
    }

    function panelCss() {
        return [
            "#" + panelId + " *{box-sizing:border-box;letter-spacing:0;}",
            "#" + panelId + " button,#" + panelId + " input,#" + panelId + " select,#" + panelId + " textarea{font:inherit;}",
            "#" + appId + "{background:#f6f7f8;color:#1f2933;flex:1 1 auto;font:14px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;min-height:0;overflow:auto;}",
            "#" + appId + " .rbp-app{display:flex;flex-direction:column;gap:10px;padding:10px;}",
            "#" + appId + " .rbp-topbar,#" + appId + " .rbp-row,#" + appId + " .rbp-actions,#" + appId + " .rbp-field-row{align-items:center;display:flex;gap:8px;}",
            "#" + appId + " .rbp-topbar{justify-content:space-between;}",
            "#" + appId + " .rbp-actions{flex-wrap:wrap;justify-content:flex-end;}",
            "#" + appId + " .rbp-title{font-size:16px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
            "#" + appId + " .rbp-list{display:flex;flex-direction:column;gap:8px;}",
            "#" + appId + " .rbp-card,#" + appId + " .rbp-panel{background:#fff;border:1px solid #d7dce2;border-radius:6px;}",
            "#" + appId + " .rbp-card{align-items:center;display:flex;gap:8px;justify-content:space-between;min-height:42px;padding:8px 10px;}",
            "#" + appId + " .rbp-card-main{cursor:pointer;flex:1 1 auto;min-width:0;}",
            "#" + appId + " .rbp-card-title{font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
            "#" + appId + " .rbp-card-meta,#" + appId + " .rbp-empty,#" + appId + " .rbp-help{color:#667085;font-size:12px;}",
            "#" + appId + " .rbp-panel{padding:10px;}",
            "#" + appId + " .rbp-form{display:flex;flex-direction:column;gap:10px;}",
            "#" + appId + " .rbp-field{display:flex;flex-direction:column;gap:4px;}",
            "#" + appId + " .rbp-field label{color:#344054;font-size:12px;font-weight:650;}",
            "#" + appId + " .rbp-field input,#" + appId + " .rbp-field select,#" + appId + " .rbp-field textarea{background:#fff;border:1px solid #cbd3dc;border-radius:4px;color:#1f2933;min-height:34px;padding:6px 8px;width:100%;}",
            "#" + appId + " .rbp-field textarea{min-height:120px;resize:vertical;}",
            "#" + appId + " .rbp-button{appearance:none;-webkit-appearance:none;background:#fff;border:1px solid #b8c2cc;border-radius:4px;color:#1f2933;cursor:pointer;min-height:34px;padding:6px 10px;}",
            "#" + appId + " .rbp-button:hover{background:#eef2f6;}",
            "#" + appId + " .rbp-button.primary{background:#1668dc;border-color:#1668dc;color:#fff;}",
            "#" + appId + " .rbp-button.danger{border-color:#d92d20;color:#b42318;}",
            "#" + appId + " .rbp-button.icon{flex:0 0 auto;min-width:34px;padding:6px;}",
            "#" + appId + " .rbp-tree{display:flex;flex-direction:column;gap:6px;}",
            "#" + appId + " .rbp-tree-node{border-left:2px solid #d7dce2;display:flex;flex-direction:column;gap:6px;padding-left:8px;}",
            "#" + appId + " .rbp-node-row{align-items:center;background:#fff;border:1px solid #d7dce2;border-radius:6px;display:flex;gap:8px;justify-content:space-between;min-height:40px;padding:7px 8px;}",
            "#" + appId + " .rbp-node-name{font-weight:650;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
            "#" + appId + " .rbp-node-sub{color:#667085;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
            "#" + appId + " .rbp-status{color:#475467;font-size:12px;min-height:16px;}",
            "#" + appId + " .rbp-spacer{flex:1 1 auto;min-width:0;}",
            "#" + appId + " pre{background:#111827;border-radius:6px;color:#f8fafc;font:12px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;max-height:180px;overflow:auto;padding:10px;white-space:pre-wrap;}"
        ].join("\n");
    }

    function buildPanel() {
        var panel = document.createElement("div");
        panel.id = panelId;
        panel.style.cssText = [
            "all:initial",
            "background:#ffffff",
            "border:1px solid rgba(15,23,42,0.22)",
            "box-shadow:0 18px 48px rgba(15,23,42,0.28)",
            "box-sizing:border-box",
            "display:flex",
            "flex-direction:column",
            "font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif",
            "height:min(740px,calc(100vh - 28px))",
            "max-height:calc(100vh - 28px)",
            "position:fixed",
            "right:14px",
            "top:14px",
            "width:420px",
            "z-index:2147483646"
        ].join(";");

        var localStyle = document.createElement("style");
        localStyle.textContent = panelCss();

        var header = document.createElement("div");
        header.style.cssText = [
            "align-items:center",
            "background:#111827",
            "box-sizing:border-box",
            "color:#f8fafc",
            "display:flex",
            "flex:0 0 36px",
            "height:36px",
            "justify-content:space-between",
            "padding:0 6px 0 12px",
            "cursor:grab",
            "touch-action:none",
            "user-select:none"
        ].join(";");

        var title = document.createElement("div");
        title.textContent = "RiffleBox Page";
        title.style.cssText = [
            "font:600 13px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif",
            "letter-spacing:0",
            "overflow:hidden",
            "text-overflow:ellipsis",
            "white-space:nowrap"
        ].join(";");

        var actions = document.createElement("div");
        actions.style.cssText = "display:flex;gap:2px;align-items:center";

        var collapseButton = createHeaderButton("-");
        var closeButton = createHeaderButton("x");
        var app = document.createElement("div");
        app.id = appId;

        collapseButton.addEventListener("click", function(event) {
            event.preventDefault();
            event.stopPropagation();
            var collapsed = panel.getAttribute("data-collapsed") === "true";
            panel.setAttribute("data-collapsed", collapsed ? "false" : "true");
            app.style.display = collapsed ? "block" : "none";
            panel.style.height = collapsed ? "min(740px,calc(100vh - 28px))" : "36px";
            collapseButton.textContent = collapsed ? "-" : "+";
            clampPanelPositionSoon(panel);
        });

        closeButton.addEventListener("click", function(event) {
            event.preventDefault();
            event.stopPropagation();
            stopPicker();
            clearHighlights();
            panel.remove();
        });

        actions.appendChild(collapseButton);
        actions.appendChild(closeButton);
        header.appendChild(title);
        header.appendChild(actions);
        panel.appendChild(localStyle);
        panel.appendChild(header);
        panel.appendChild(app);
        addDragBehavior(panel, header);
        bindAppEvents(app);
        return panel;
    }

    function setStatus(message) {
        state.status = message || "";
        updateStatusDisplay();
    }

    function clearDataPreview() {
        state.lastData = null;
    }

    function setPickerPrompt(message) {
        state.pickerPrompt = message || "";
        updateStatusDisplay();
    }

    function currentStatusText() {
        return picker.active && state.view === "selectorForm" && state.pickerPrompt ? state.pickerPrompt : state.status;
    }

    function updateStatusDisplay() {
        var status = document.querySelector("#" + appId + " .rbp-status");
        if (status) {
            status.textContent = currentStatusText();
        }
    }

    function selectorSummary(selector) {
        return selector.css || selector.xpath || "No selector";
    }

    function activeProfile() {
        return state.weaves[state.activeProfileId] || null;
    }

    function findSelector(selectors, selectorId) {
        var found = null;
        Object.keys(selectors || {}).some(function(key) {
            if (key === selectorId) {
                found = selectors[key];
                return true;
            }
            if (selectors[key] && selectors[key].children) {
                found = findSelector(selectors[key].children, selectorId);
            }
            return !!found;
        });
        return found;
    }

    function selectorContainerFor(parentId) {
        var profile = activeProfile();
        if (!profile) {
            return {};
        }
        if (!parentId) {
            return profile.selectors;
        }
        var parent = findSelector(profile.selectors, parentId);
        if (!parent) {
            return profile.selectors;
        }
        if (!parent.children) {
            parent.children = {};
        }
        return parent.children;
    }

    function deleteSelector(selectors, selectorId) {
        Object.keys(selectors || {}).forEach(function(key) {
            if (key === selectorId) {
                delete selectors[key];
                return;
            }
            if (selectors[key] && selectors[key].children) {
                deleteSelector(selectors[key].children, selectorId);
            }
        });
    }

    function render() {
        var app = document.getElementById(appId);
        if (!app) {
            return;
        }
        if (!state.loaded) {
            renderShell("RiffleBox Page", '<div class="rbp-panel rbp-empty">Loading saved profiles...</div>', "");
            return;
        }
        if (state.view === "profile") {
            renderProfile();
        } else if (state.view === "selectorForm") {
            renderSelectorForm();
        } else if (state.view === "sourceSearch") {
            renderSourceSearch();
        } else if (state.view === "profileForm") {
            renderProfileForm();
        } else if (state.view === "import") {
            renderImport();
        } else {
            renderProfiles();
        }
    }

    function renderShell(title, bodyHtml, actionsHtml) {
        var app = document.getElementById(appId);
        app.innerHTML = '<div class="rbp-app">' +
            '<div class="rbp-topbar"><div class="rbp-title">' + escapeHtml(title) + '</div><div class="rbp-actions">' + (actionsHtml || "") + '</div></div>' +
            bodyHtml +
            '<div class="rbp-status">' + escapeHtml(currentStatusText()) + '</div>' +
            '</div>';
    }

    function renderProfiles() {
        var keys = Object.keys(state.weaves);
        var list = keys.length
            ? '<div class="rbp-list">' + keys.map(function(key) {
                var weave = state.weaves[key];
                return '<div class="rbp-card" data-profile="' + escapeHtml(key) + '">' +
                    '<div class="rbp-card-main" data-action="open-profile"><div class="rbp-card-title">' + escapeHtml(weave.name) + '</div>' +
                    '<div class="rbp-card-meta">' + Object.keys(weave.selectors || {}).length + ' selectors</div></div>' +
                    '<button class="rbp-button icon" data-action="edit-profile">Edit</button>' +
                    '<button class="rbp-button icon danger" data-action="delete-profile">Delete</button>' +
                    '</div>';
            }).join("") + '</div>'
            : '<div class="rbp-panel rbp-empty">No saved profiles found.</div>';
        renderShell("RiffleBox Page", list, '<button class="rbp-button primary" data-action="new-profile">Create</button><button class="rbp-button" data-action="import-profile">Import</button>');
    }

    function renderProfile() {
        var profile = activeProfile();
        if (!profile) {
            state.view = "profiles";
            render();
            return;
        }
        renderShell(
            profile.name,
            '<div class="rbp-tree">' + renderSelectorTree(profile.selectors) + '</div>' + renderDataPreview() + renderCompatibilityPreview(),
            '<button class="rbp-button" data-action="back-profiles">Back</button><button class="rbp-button primary" data-action="add-selector">Add</button><button class="rbp-button" data-action="source-search">Search Source</button><button class="rbp-button" data-action="check-static">Check Static</button><button class="rbp-button" data-action="clear-highlight">Clear Highlight</button><button class="rbp-button" data-action="get-data">Get Data</button><button class="rbp-button" data-action="export-profile">Export</button>'
        );
    }

    function renderDataPreview() {
        if (!state.lastData) {
            return "";
        }
        return '<div class="rbp-panel">' +
            '<div class="rbp-topbar"><div class="rbp-title">Data Preview</div><button class="rbp-button" type="button" data-action="close-data-preview">Close</button></div>' +
            '<pre>' + escapeHtml(JSON.stringify(state.lastData, null, 2)) + '</pre>' +
            '</div>';
    }

    function renderCompatibilityPreview() {
        if (!state.compatibilityResult) {
            return "";
        }
        return '<div class="rbp-panel">' +
            '<div class="rbp-topbar"><div class="rbp-title">Static Compatibility</div><button class="rbp-button" type="button" data-action="close-compatibility">Close</button></div>' +
            '<pre>' + escapeHtml(JSON.stringify(state.compatibilityResult, null, 2)) + '</pre>' +
            '</div>';
    }

    function renderSourceSearch() {
        var results = state.sourceResults || [];
        var resultHtml = results.length
            ? '<div class="rbp-list">' + results.map(function(result, index) {
                return '<div class="rbp-card" data-source-result="' + index + '">' +
                    '<div class="rbp-card-main"><div class="rbp-card-title">' + escapeHtml(result.type + " - " + result.label) + '</div>' +
                    '<div class="rbp-node-sub">' + escapeHtml(result.snippet) + '</div></div>' +
                    '<button class="rbp-button icon" data-action="use-source-result">Use</button>' +
                    '</div>';
            }).join("") + '</div>'
            : '<div class="rbp-panel rbp-empty">No source matches.</div>';
        renderShell(
            "Search Source",
            '<div class="rbp-panel"><form class="rbp-form" data-form="source-search">' +
            '<div class="rbp-field"><label>Search Text</label><input name="query" value="' + escapeHtml(state.sourceQuery || "") + '"></div>' +
            '<div class="rbp-field-row"><button class="rbp-button primary" type="submit">Search</button><button class="rbp-button" type="button" data-action="use-selected-text">Use Highlighted Text</button><button class="rbp-button" type="button" data-action="back-profile">Back</button></div>' +
            '</form></div>' + resultHtml,
            ""
        );
    }

    function renderSelectorTree(selectors) {
        var keys = Object.keys(selectors || {});
        if (!keys.length) {
            return '<div class="rbp-panel rbp-empty">No selectors in this profile.</div>';
        }
        return keys.map(function(key) {
            var selector = selectors[key];
            return '<div class="rbp-tree-node" data-selector="' + escapeHtml(key) + '">' +
                '<div class="rbp-node-row">' +
                '<div class="rbp-spacer"><div class="rbp-node-name">' + escapeHtml(selector.name) + '</div><div class="rbp-node-sub">' + escapeHtml(selectorSummary(selector)) + '</div></div>' +
                '<button class="rbp-button icon" data-action="highlight-selector">Highlight</button>' +
                '<button class="rbp-button icon" data-action="add-child">Add</button>' +
                '<button class="rbp-button icon" data-action="edit-selector">Edit</button>' +
                '<button class="rbp-button icon danger" data-action="delete-selector">Delete</button>' +
                '</div>' +
                (selector.children ? renderSelectorTree(selector.children) : "") +
                '</div>';
        }).join("");
    }

    function renderProfileForm() {
        var profile = activeProfile();
        renderShell(
            profile ? "Edit Profile" : "Create Profile",
            '<div class="rbp-panel"><form class="rbp-form" data-form="profile">' +
            '<div class="rbp-field"><label>Name</label><input name="name" value="' + escapeHtml(profile ? profile.name : "") + '" required></div>' +
            '<div class="rbp-field-row"><button class="rbp-button primary" type="submit">Save</button><button class="rbp-button" type="button" data-action="cancel-profile-form">Cancel</button></div>' +
            '</form></div>',
            ""
        );
    }

    function renderImport() {
        renderShell(
            "Import Profile",
            '<div class="rbp-panel"><form class="rbp-form" data-form="import">' +
            '<div class="rbp-field"><label>Name</label><input name="name" value="Imported Template"></div>' +
            '<div class="rbp-field"><label>JSON selectors or full profile</label><textarea name="data"></textarea></div>' +
            '<div class="rbp-help">Paste a JSON selector map or an object with name/selectors.</div>' +
            '<div class="rbp-field-row"><button class="rbp-button primary" type="submit">Import</button><button class="rbp-button" type="button" data-action="cancel-import">Cancel</button></div>' +
            '</form></div>',
            ""
        );
    }

    function renderSelectorForm() {
        var profile = activeProfile();
        var selector = profile && state.editingSelectorId ? findSelector(profile.selectors, state.editingSelectorId) : null;
        selector = state.selectorDraft || selector || {};
        renderShell(
            state.editingSelectorId ? "Edit Selector" : "Add Selector",
            '<div class="rbp-panel"><form class="rbp-form" data-form="selector">' +
            '<div class="rbp-field"><label>Name</label><input name="name" value="' + escapeHtml(selector.name || "") + '" required></div>' +
            '<div class="rbp-field"><label>Type</label><select name="type">' + ["Text", "Link", "Image", "HTML", "Attribute"].map(function(type) {
                return '<option value="' + type + '"' + ((selector.type || "Text") === type ? " selected" : "") + '>' + type + '</option>';
            }).join("") + '</select></div>' +
            '<div class="rbp-field"><label>Source Type</label><select name="sourceType">' + ["dom", "json", "jsonld"].map(function(type) {
                var label = type === "dom" ? "DOM" : (type === "jsonld" ? "JSON-LD" : "JSON");
                return '<option value="' + type + '"' + ((selector.sourceType || "dom") === type ? " selected" : "") + '>' + label + '</option>';
            }).join("") + '</select></div>' +
            '<div class="rbp-field"><label>Selector Options</label><select name="selectorOptions" data-action="choose-selector-option"><option value="">Select an element to generate options</option></select></div>' +
            '<div class="rbp-field"><label>CSS Selector</label><input name="css" value="' + escapeHtml(selector.css || "") + '"></div>' +
            '<div class="rbp-field"><label>Source CSS Selector</label><input name="sourceCss" value="' + escapeHtml(selector.sourceCss || "") + '"></div>' +
            '<div class="rbp-field"><label>JSON Path</label><input name="jsonPath" value="' + escapeHtml(selector.jsonPath || "") + '"></div>' +
            '<div class="rbp-field"><label>XPath</label><input name="xpath" value="' + escapeHtml(selector.xpath || "") + '"></div>' +
            '<div class="rbp-field"><label>Attribute</label><input name="attribute" value="' + escapeHtml(selector.attribute || "") + '"></div>' +
            '<label class="rbp-field-row"><input type="checkbox" name="multiple"' + (selector.multiple ? " checked" : "") + '> Multiple</label>' +
            '<div class="rbp-field-row"><button class="rbp-button" type="button" data-action="select-element">Select Element</button><button class="rbp-button" type="button" data-action="highlight-form">Highlight</button><button class="rbp-button" type="button" data-action="preview-form-data">Data Preview</button><button class="rbp-button" type="button" data-action="clear-highlight">Clear</button></div>' +
            '<div class="rbp-field-row"><button class="rbp-button primary" type="submit">Save</button><button class="rbp-button" type="button" data-action="cancel-selector-form">Cancel</button></div>' +
            '</form></div>' + renderDataPreview(),
            ""
        );
    }

    function collectSelectorForm(form) {
        return {
            name: form.elements.name.value.trim() || "selector",
            type: form.elements.type.value || "Text",
            css: form.elements.css.value.trim(),
            xpath: form.elements.xpath.value.trim(),
            attribute: form.elements.attribute.value.trim(),
            sourceType: form.elements.sourceType.value || "dom",
            sourceCss: form.elements.sourceCss.value.trim(),
            jsonPath: form.elements.jsonPath.value.trim(),
            multiple: form.elements.multiple.checked
        };
    }

    function saveSelector(form) {
        var profile = activeProfile();
        var selector = collectSelectorForm(form);
        var selectorId = state.editingSelectorId || id();
        var container = state.editingSelectorId ? null : selectorContainerFor(state.editingParentId);

        if (!profile) {
            setStatus("No active profile.");
            return;
        }
        if (!validateSelectorForUse(selector)) {
            return;
        }

        if (state.editingSelectorId) {
            var existing = findSelector(profile.selectors, state.editingSelectorId);
            if (!existing) {
                profile.selectors[selectorId] = selector;
            } else {
                var oldChildren = existing.children || null;
                Object.keys(existing).forEach(function(key) {
                    delete existing[key];
                });
                Object.assign(existing, selector);
                if (oldChildren) {
                    existing.children = oldChildren;
                }
            }
        } else {
            container[selectorId] = selector;
        }

        stopPicker();
        clearDataPreview();
        state.selectorDraft = null;
        state.view = "profile";
        state.editingSelectorId = "";
        state.editingParentId = "";
        saveWeaves().then(render);
    }

    function hasUsableSelector(selector) {
        return !!(selector && (selector.css || selector.xpath || selector.sourceType === "json" || selector.sourceType === "jsonld"));
    }

    function validateCssSelectorSyntax(selector, fieldName) {
        if (!selector) {
            return true;
        }
        try {
            document.createDocumentFragment().querySelector(selector);
            return true;
        } catch (error) {
            setStatus("Invalid " + fieldName + ": " + error.message);
            return false;
        }
    }

    function validateXPathSyntax(xpath) {
        if (!xpath) {
            return true;
        }
        try {
            document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
            return true;
        } catch (error) {
            setStatus("Invalid XPath: " + error.message);
            return false;
        }
    }

    function validateSelectorForUse(selector) {
        if (!selector) {
            return false;
        }
        if (!validateCssSelectorSyntax(selector.css, "CSS selector")) {
            return false;
        }
        if (!validateCssSelectorSyntax(selector.sourceCss, "source CSS selector")) {
            return false;
        }
        if (!validateXPathSyntax(selector.xpath)) {
            return false;
        }
        return true;
    }

    function findElements(selector, root) {
        root = root || document;
        var elements = [];
        if (!selector) {
            return elements;
        }
        if (selector.css) {
            try {
                elements = Array.prototype.slice.call(root.querySelectorAll(selector.css));
            } catch (error) {
                setStatus("Invalid CSS selector: " + error.message);
                return [];
            }
        } else if (selector.xpath) {
            try {
                var xpathDocument = root.evaluate ? root : (root.ownerDocument || document);
                var result = xpathDocument.evaluate(selector.xpath, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
                for (var i = 0; i < result.snapshotLength; i += 1) {
                    elements.push(result.snapshotItem(i));
                }
            } catch (error) {
                setStatus("Invalid XPath: " + error.message);
                return [];
            }
        }
        return elements.filter(function(element) {
            return element && element.nodeType === Node.ELEMENT_NODE && !isInsidePanel(element);
        });
    }

    function clearHighlights() {
        Array.prototype.slice.call(document.querySelectorAll("." + highlightClass + ",." + hoverClass + ",." + siblingClass)).forEach(function(element) {
            element.classList.remove(highlightClass);
            element.classList.remove(hoverClass);
            element.classList.remove(siblingClass);
        });
        state.highlightSignature = "";
    }

    function clearActiveHighlights() {
        clearHighlights();
        setStatus("Highlight cleared.");
    }

    function highlightSelector(selector, signature) {
        if (!hasUsableSelector(selector)) {
            setStatus("Add a CSS selector or XPath first.");
            return 0;
        }
        if (!validateSelectorForUse(selector)) {
            return 0;
        }
        signature = signature || JSON.stringify({
            css: selector.css || "",
            xpath: selector.xpath || ""
        });
        if (state.highlightSignature === signature) {
            clearActiveHighlights();
            return 0;
        }
        ensurePageStyles();
        clearHighlights();
        var elements = findElements(selector);
        elements.forEach(function(element) {
            element.classList.add(highlightClass);
        });
        state.highlightSignature = signature;
        setStatus(elements.length + " element(s) highlighted.");
        return elements.length;
    }

    function isInsidePanel(target) {
        var panel = document.getElementById(panelId);
        return !!(panel && target && (target === panel || panel.contains(target)));
    }

    function getCssSelectorForElement(element, options) {
        if (!element || element.nodeType !== Node.ELEMENT_NODE) {
            return "";
        }
        options = options || {};
        return bestCssSelector(element, options) || fallbackCssSelector(element);
    }

    function elementTag(element) {
        return element && element.tagName ? element.tagName.toLowerCase() : "";
    }

    function isCustomElementTag(tag) {
        return tag.indexOf("-") !== -1 && !isInternalName(tag);
    }

    function isInternalName(value) {
        value = String(value || "").toLowerCase();
        return value.indexOf("rifflebox-page-") === 0 || value.indexOf("rbp-") === 0;
    }

    function isStableId(value) {
        value = String(value || "");
        if (!value || isInternalName(value)) {
            return false;
        }
        if (/^\d+$/.test(value) || /^[a-f0-9]{10,}$/i.test(value)) {
            return false;
        }
        return /[a-z]/i.test(value);
    }

    // TODO: Interrogate this function more
    function isStableClass(value) {
        value = String(value || "");
        if (!value || isInternalName(value)) {
            return false;
        }
        if (value.length > 48 || value.indexOf(":") !== -1 || value.indexOf("[") !== -1) {
            return false;
        }
        if (/^(active|checked|current|disabled|enabled|focus|focused|hidden|hover|open|selected|show|visible)$/i.test(value) || /^(is|js)-/i.test(value)) {
            return false;
        }
        if (/^(-)?(m|mt|mr|mb|ml|mx|my|p|pt|pr|pb|pl|px|py|w|h|min-w|min-h|max-w|max-h|text|font|bg|border|rounded|grid|flex|items|justify|gap|space|shadow|opacity|z|top|right|bottom|left|inset|translate|scale|rotate)-/i.test(value)) {
            return false;
        }
        if (/^[a-z0-9_-]{10,}$/i.test(value) && !/[aeiou]/i.test(value)) {
            return false;
        }
        var digits = (value.match(/\d/g) || []).length;
        // TODO: Determine what 0.35 is
        if (digits > 0 && digits / value.length > 0.35) {
            return false;
        }
        // TODO: Hyphen may be ok also, maybe 2-3 max
        return /[a-z]/i.test(value);
    }

    function stableAttributeSelectors(element) {
        var selectors = [];
        var exactNames = [
            // intentional test markers
            "data-cy",
            "data-test",
            "data-testid",
            "data-test-id",
            "data-qa",
            // forms
            "name",
            "type",
            // accessibility markers
            "aria-label",
            "aria-labelledby",
            "role",
            // TODO: Make startswith data-* a semi-stable attribute
            // presence of data-* can be a reasonable marker
            "data-name",
            "data-product",
            "data-product-id",
            "data-section",
            "data-swatch",
        ];

        exactNames.forEach(function(name) {
            if (element.hasAttribute(name)) {
                selectors.push("[" + name + "]");
            }
        });

        return selectors;
    }

    function uniqueStrings(values) {
        var seen = {};
        return values.filter(function(value) {
            if (!value || seen[value]) {
                return false;
            }
            seen[value] = true;
            return true;
        });
    }

    function querySelectorList(selector) {
        try {
            return Array.prototype.slice.call(document.querySelectorAll(selector));
        } catch {
            return [];
        }
    }

    function isGenericTagSelector(selector) {
        return /^[a-z][a-z0-9]*$/i.test(selector) && !isCustomElementTag(selector);
    }

    function nthOfTypeSegment(element) {
        var tag = elementTag(element);
        var parent = element.parentElement;
        if (!parent) {
            return tag;
        }
        var sameTag = Array.prototype.filter.call(parent.children, function(child) {
            return child.tagName === element.tagName;
        });
        if (sameTag.length > 1) {
            return tag + ":nth-of-type(" + (sameTag.indexOf(element) + 1) + ")";
        }
        return tag;
    }

    function isContentLikeClass(className) {
        return /^[a-z]+(?:-[a-z]+)+$/i.test(className) &&
            !/^(product|variant|swatch|option|button|btn|card|grid|media|image|price|form|section|container|wrapper|content|title|label|item|list|row|col|column|slider|drawer|modal|menu|nav|header|footer)(?:-|$)/i.test(className);
    }

    function tokenOptionsForElement(element) {
        var tag = elementTag(element);
        var tokens = [];

        if (element.id && isStableId(element.id)) {
            tokens.push({ selector: "#" + cssEscape(element.id), specificity: [1, 0, 0], kind: "id", risky: false });
        }

        stableAttributeSelectors(element).forEach(function(attr) {
            tokens.push({ selector: attr, specificity: [0, 1, 0], kind: "attribute", risky: false });
        });

        Array.prototype.slice.call(element.classList || []).filter(isStableClass).slice(0, 5).forEach(function(className) {
            tokens.push({
                selector: "." + cssEscape(className),
                specificity: [0, 1, 0],
                kind: "class",
                risky: isContentLikeClass(className)
            });
        });

        if (isCustomElementTag(tag)) {
            tokens.push({ selector: tag, specificity: [0, 0, 1], kind: "custom-type", risky: false });
        }

        tokens.push({ selector: tag, specificity: [0, 0, 1], kind: "type", risky: isGenericTagSelector(tag) });
        return tokens;
    }

    function addSpecificity(left, right) {
        return [
            left[0] + right[0],
            left[1] + right[1],
            left[2] + right[2]
        ];
    }

    function compareSpecificity(left, right) {
        for (var i = 0; i < 3; i += 1) {
            if (left[i] !== right[i]) {
                return left[i] - right[i];
            }
        }
        return 0;
    }

    function specificityLabel(specificity) {
        return specificity.join("-");
    }

    function selectorFamily(candidate) {
        if (candidate.preferred) {
            return -1;
        }
        if (candidate.usesNth) {
            return 4;
        }
        if (candidate.group) {
            return 1;
        }
        if (candidate.specificity[0] > 0) {
            return 0;
        }
        if (candidate.risky) {
            return 5;
        }
        if (candidate.specificity[1] > 0) {
            return 1;
        }
        if (candidate.selector.indexOf("-") !== -1) {
            return 2;
        }
        return 3;
    }

    function candidateSort(left, right) {
        var familyDiff = selectorFamily(left) - selectorFamily(right);
        if (familyDiff) {
            return familyDiff;
        }
        var specificityDiff = compareSpecificity(left.specificity, right.specificity);
        if (specificityDiff) {
            return specificityDiff;
        }
        if (left.depth !== right.depth) {
            return left.depth - right.depth;
        }
        if (left.count !== right.count) {
            return left.count - right.count;
        }
        return left.selector.length - right.selector.length;
    }

    function validMatchesForSelector(selector, element, options) {
        var matches = querySelectorList(selector).filter(function(match) {
            return !isInsidePanel(match);
        });
        if (matches.indexOf(element) === -1) {
            return null;
        }
        if (options.multiple) {
            if (matches.length < 2 || matches.length > 100 || isGenericTagSelector(selector) || !matchesStayInBranch(matches, element)) {
                return null;
            }
            return matches;
        }
        return matches.length === 1 ? matches : null;
    }

    function matchesStayInBranch(matches, element) {
        var parent = element && element.parentElement;
        return !!parent && matches.every(function(match) {
            return match.parentElement === parent;
        });
    }

    function candidateFromSelector(selector, element, options, specificity, depth, usesNth, risky) {
        if (/\[[^\]]+=/.test(selector)) {
            return null;
        }
        var matches = validMatchesForSelector(selector, element, options);
        if (!matches) {
            return null;
        }
        return {
            selector: selector,
            specificity: specificity,
            depth: depth,
            usesNth: usesNth,
            risky: !!risky,
            count: matches.length,
            group: !!options.groupCandidate
        };
    }

    function groupCandidateFromSelector(selector, element, specificity, depth) {
        if (/\[[^\]]+=/.test(selector) || isGenericTagSelector(selector)) {
            return null;
        }
        var matches = querySelectorList(selector).filter(function(match) {
            return !isInsidePanel(match);
        });
        if (matches.indexOf(element) === -1 || matches.length < 2 || matches.length > 100 || !matchesStayInBranch(matches, element)) {
            return null;
        }
        return {
            selector: selector,
            specificity: specificity,
            depth: depth,
            usesNth: false,
            risky: false,
            count: matches.length,
            group: true
        };
    }

    function pathTokenForElement(element, allowNth) {
        var tokens = tokenOptionsForElement(element).filter(function(token) {
            return token.kind !== "id" && !token.risky && token.kind !== "type";
        });
        if (tokens.length) {
            return tokens[0];
        }
        var custom = tokenOptionsForElement(element).filter(function(token) {
            return token.kind === "custom-type";
        })[0];
        if (custom) {
            return custom;
        }
        if (allowNth) {
            return { selector: nthOfTypeSegment(element), specificity: [0, 1, 1], kind: "nth", risky: false, usesNth: true };
        }
        return { selector: elementTag(element), specificity: [0, 0, 1], kind: "type", risky: true };
    }

    function pathFromAnchor(anchor, element, allowNth) {
        var parts = [];
        var specificity = [0, 0, 0];
        var current = element;
        var usesNth = false;
        while (current && current !== anchor) {
            var token = pathTokenForElement(current, allowNth);
            parts.unshift(token.selector);
            specificity = addSpecificity(specificity, token.specificity);
            usesNth = usesNth || !!token.usesNth;
            current = current.parentElement;
        }
        if (current !== anchor || !parts.length) {
            return null;
        }
        return {
            selector: parts.join(" > "),
            specificity: specificity,
            usesNth: usesNth,
            depth: parts.length
        };
    }

    function parentGroupTokens(element) {
        var tag = elementTag(element);
        var tokens = [];
        stableAttributeSelectors(element).forEach(function(attr) {
            tokens.push({ selector: attr, specificity: [0, 1, 0] });
            tokens.push({ selector: tag + attr, specificity: [0, 1, 1] });
        });
        Array.prototype.slice.call(element.classList || []).filter(isStableClass).forEach(function(className) {
            if (isContentLikeClass(className)) {
                return;
            }
            tokens.push({ selector: "." + cssEscape(className), specificity: [0, 1, 0] });
            tokens.push({ selector: tag + "." + cssEscape(className), specificity: [0, 1, 1] });
        });
        if (isCustomElementTag(tag)) {
            tokens.push({ selector: tag, specificity: [0, 0, 1] });
        }
        return uniqueTokenOptions(tokens);
    }

    function uniqueTokenOptions(tokens) {
        var seen = {};
        return tokens.filter(function(token) {
            if (!token.selector || seen[token.selector]) {
                return false;
            }
            seen[token.selector] = true;
            return true;
        });
    }

    function groupCandidates(element) {
        var candidates = [];
        var parent = element.parentElement;
        if (!parent) {
            return candidates;
        }
        var childToken = {
            selector: elementTag(element),
            specificity: [0, 0, 1]
        };
        parentGroupTokens(parent).forEach(function(parentToken) {
            var selector = parentToken.selector + " > " + childToken.selector;
            var specificity = addSpecificity(parentToken.specificity, childToken.specificity);
            var candidate = groupCandidateFromSelector(selector, element, specificity, 1);
            if (candidate) {
                candidates.push(candidate);
            }
        });
        return candidates;
    }

    function ancestorChain(element) {
        var chain = [];
        var current = element.parentElement;
        while (current && current !== document.documentElement && current !== document.body) {
            chain.push(current);
            current = current.parentElement;
        }
        if (document.body) {
            chain.push(document.body);
        }
        return chain;
    }

    function selectorCandidates(element, options) {
        var candidates = [];
        options = options || {};

        tokenOptionsForElement(element).forEach(function(token) {
            var direct = candidateFromSelector(token.selector, element, options, token.specificity, 0, false, token.risky);
            if (direct) {
                candidates.push(direct);
            }
        });

        candidates = candidates.concat(groupCandidates(element));

        ancestorChain(element).forEach(function(anchor) {
            if (anchor === element) {
                return;
            }
            var anchorTokens = tokenOptionsForElement(anchor).filter(function(token) {
                var matches = querySelectorList(token.selector);
                return matches.length === 1 && matches[0] === anchor;
            });
            [false, true].forEach(function(allowNth) {
                var path = pathFromAnchor(anchor, element, allowNth);
                if (!path) {
                    return;
                }
                anchorTokens.forEach(function(anchorToken) {
                    var selector = anchorToken.selector + " > " + path.selector;
                    var specificity = addSpecificity(anchorToken.specificity, path.specificity);
                    var candidate = candidateFromSelector(selector, element, options, specificity, path.depth + 1, path.usesNth, anchorToken.risky);
                    if (candidate) {
                        candidates.push(candidate);
                    }
                });
            });
        });

        var fallback = fallbackCssSelector(element);
        // TODO: Make a usesNth helper; or fallbackCssSelector function return signature to match pathFromAnchor
        var fallbackCandidate = candidateFromSelector(fallback, element, { multiple: false }, specificityOfSelector(fallback), fallback.split(">").length, fallback.indexOf("nth-of-type") !== -1, false);
        if (fallbackCandidate) {
            candidates.push(fallbackCandidate);
        }
        return candidates;
    }

    function specificityOfSelector(selector) {
        var cleaned = String(selector || "");
        var idCount = (cleaned.match(/#[\w-]+/g) || []).length;
        var classCount = (cleaned.match(/\.[\w-]+/g) || []).length +
            (cleaned.match(/\[[^\]]+\]/g) || []).length +
            (cleaned.match(/:nth-of-type/g) || []).length;
        var typeCount = 0;
        cleaned.replace(/(^|[\s>+~])([a-z][\w-]*)/gi, function(match, prefix, tag) {
            if (tag && tag.toLowerCase() !== "nth-of-type") {
                typeCount += 1;
            }
            return match;
        });
        return [idCount, classCount, typeCount];
    }

    function bestCssSelector(element, options) {
        var selectors = cssSelectorOptionDetails(element, options, 1);
        return selectors.length ? selectors[0].selector : "";
    }

    function cssSelectorOptionDetails(element, options, limit) {
        options = options || {};
        limit = limit || 5;
        var groupCandidatesForElement = selectorCandidates(element, { multiple: true });
        var singleCandidatesForElement = selectorCandidates(element, { multiple: false });
        var candidates = options.multiple
            ? groupCandidatesForElement.concat(singleCandidatesForElement)
            : singleCandidatesForElement.concat(groupCandidatesForElement);
        return markPreferredSelector(diverseSpecificitySelectors(uniqueRankedSelectors(candidates), limit), !!options.multiple);
    }

    function markPreferredSelector(candidates, preferGroup) {
        var preferred = null;
        candidates.some(function(candidate) {
            if (!!candidate.group === preferGroup) {
                preferred = candidate;
                return true;
            }
            return false;
        });
        if (!preferred && candidates.length) {
            preferred = candidates[0];
        }
        if (preferred) {
            preferred.preferred = true;
        }
        return candidates.sort(function(left, right) {
            if (left.preferred !== right.preferred) {
                return left.preferred ? -1 : 1;
            }
            return candidateSort(left, right);
        });
    }

    function uniqueRankedSelectors(ranked) {
        var seen = {};
        return ranked.filter(function(candidate) {
            if (!candidate.selector || seen[candidate.selector]) {
                return false;
            }
            seen[candidate.selector] = true;
            return true;
        }).sort(function(a, b) {
            return candidateSort(a, b);
        });
    }

    function diverseSpecificitySelectors(ranked, limit) {
        var selected = [];
        var usedFamilies = {};
        ranked.forEach(function(candidate) {
            if (selected.length >= limit) {
                return;
            }
            var family = selectorFamily(candidate);
            if (usedFamilies[family]) {
                return;
            }
            if (selected.some(function(existing) { return existing.selector === candidate.selector; })) {
                return;
            }
            selected.push(candidate);
            usedFamilies[family] = true;
        });

        ranked.forEach(function(candidate) {
            if (selected.length >= limit) {
                return;
            }
            if (selected.some(function(existing) { return existing.selector === candidate.selector; })) {
                return;
            }
            selected.push(candidate);
        });

        return selected;
    }

    function fallbackCssSelector(element) {
        var parts = [];
        var current = element;
        while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.documentElement) {
            var part = elementTag(current);
            if (current.id) {
                parts.unshift(part + "#" + cssEscape(current.id));
                break;
            }
            var parent = current.parentElement;
            if (parent) {
                var sameTag = Array.prototype.filter.call(parent.children, function(child) {
                    return child.tagName === current.tagName;
                });
                if (sameTag.length > 1) {
                    part += ":nth-of-type(" + (sameTag.indexOf(current) + 1) + ")";
                }
            }
            parts.unshift(part);
            current = parent;
        }
        return parts.join(" > ");
    }

    function startPicker() {
        ensurePageStyles();
        stopPicker();
        picker.active = true;
        picker.childPath = [];
        setPickerPrompt("Click an element on the page. Press Esc to cancel. Fine tune: 9 parent, 0 child, 1 previous sibling, 2 next sibling. Press S to save, M to toggle multiple.");
        document.addEventListener("mouseover", onPickerOver, true);
        document.addEventListener("mouseout", onPickerOut, true);
        document.addEventListener("click", onPickerClick, true);
        document.addEventListener("keydown", onPickerKey, true);
    }

    function stopPicker() {
        if (picker.hovered) {
            picker.hovered.classList.remove(hoverClass);
            picker.hovered = null;
        }
        clearPickerSiblingHighlights();
        picker.childPath = [];
        if (!picker.active) {
            return;
        }
        picker.active = false;
        setPickerPrompt("");
        document.removeEventListener("mouseover", onPickerOver, true);
        document.removeEventListener("mouseout", onPickerOut, true);
        document.removeEventListener("click", onPickerClick, true);
        document.removeEventListener("keydown", onPickerKey, true);
    }

    function clearPickerSiblingHighlights() {
        Array.prototype.slice.call(document.querySelectorAll("." + siblingClass)).forEach(function(element) {
            element.classList.remove(siblingClass);
        });
    }

    function selectableSiblings(element) {
        var parent = element && element.parentElement;
        if (!parent) {
            return [];
        }
        return Array.prototype.filter.call(parent.children, function(child) {
            return child !== element && !isInsidePanel(child);
        });
    }

    function updatePickerSiblingHighlights(element) {
        clearPickerSiblingHighlights();
        selectableSiblings(element).forEach(function(sibling) {
            sibling.classList.add(siblingClass);
        });
    }

    function setPickerHovered(element, keepPath) {
        if (!element || element.nodeType !== Node.ELEMENT_NODE || isInsidePanel(element)) {
            return false;
        }
        if (picker.hovered && picker.hovered !== element) {
            picker.hovered.classList.remove(hoverClass);
        }
        if (!keepPath && picker.hovered !== element) {
            picker.childPath = [];
        }
        picker.hovered = element;
        picker.hovered.classList.add(hoverClass);
        updatePickerSiblingHighlights(picker.hovered);
        return true;
    }

    function onPickerOver(event) {
        if (isInsidePanel(event.target)) {
            return;
        }
        setPickerHovered(event.target);
    }

    function onPickerOut(event) {
        if (event.target === picker.hovered) {
            picker.hovered.classList.remove(hoverClass);
            clearPickerSiblingHighlights();
            picker.hovered = null;
        }
    }

    function siblingFor(element, direction) {
        var parent = element && element.parentElement;
        if (!parent) {
            return null;
        }
        var siblings = Array.prototype.filter.call(parent.children, function(child) {
            return !isInsidePanel(child);
        });
        if (!siblings.length) {
            return null;
        }
        var index = siblings.indexOf(element);
        if (index < 0) {
            return siblings[0];
        }
        return siblings[(index + direction + siblings.length) % siblings.length];
    }

    function firstSelectableChild(element) {
        if (!element) {
            return null;
        }
        var children = Array.prototype.filter.call(element.children || [], function(child) {
            return !isInsidePanel(child);
        });
        return children[0] || null;
    }

    function rememberedChildFor(element) {
        var child = picker.childPath[picker.childPath.length - 1];
        if (child && child.parentElement === element && !isInsidePanel(child)) {
            picker.childPath.pop();
            return child;
        }
        return firstSelectableChild(element);
    }

    function tunePickerSelection(key) {
        var current = picker.hovered;
        var next = null;
        if (!current || current.nodeType !== Node.ELEMENT_NODE) {
            return false;
        }

        if (key === "9") {
            next = current.parentElement && current.parentElement !== document.documentElement
                ? current.parentElement
                : null;
            if (next && !isInsidePanel(next)) {
                picker.childPath.push(current);
            }
        } else if (key === "0") {
            next = rememberedChildFor(current);
        } else if (key === "1") {
            next = siblingFor(current, -1);
            picker.childPath = [];
        } else if (key === "2") {
            next = siblingFor(current, 1);
            picker.childPath = [];
        }

        if (!next || isInsidePanel(next)) {
            return false;
        }
        return setPickerHovered(next, true);
    }

    function selectorForm() {
        return document.querySelector("#" + appId + ' form[data-form="selector"]');
    }

    // TODO: Selector algorithm needs work.
    function fillSelectorFormFromElement(form, element) {
        if (!form || !element || element.nodeType !== Node.ELEMENT_NODE) {
            return "";
        }
        var optionDetails = cssSelectorOptionDetails(element, {
            multiple: !!(form.elements.multiple && form.elements.multiple.checked)
        }, 5);
        var selector = optionDetails.length ? optionDetails[0].selector : getCssSelectorForElement(element, {
            multiple: !!(form.elements.multiple && form.elements.multiple.checked)
        });
        form.elements.css.value = selector;
        form.elements.xpath.value = "";
        updateSelectorOptions(form, optionDetails, selector);
        return selector;
    }

    function savePickerSelection(element) {
        var selectedElement = element && element.nodeType === Node.ELEMENT_NODE ? element : picker.hovered;
        var form = document.querySelector("#" + appId + ' form[data-form="selector"]');
        var selector = fillSelectorFormFromElement(form, selectedElement);
        stopPicker();
        setStatus(selector ? "Element selected." : "Unable to select element.");
    }

    function updateSelectorOptions(form, options, selectedSelector) {
        var select = form && form.elements.selectorOptions;
        if (!select) {
            return;
        }
        var values = normalizeSelectorOptionDetails(options || []);
        select.innerHTML = values.length
            ? values.map(function(candidate, index) {
                var specificity = specificityLabel(candidate.specificity || specificityOfSelector(candidate.selector));
                return '<option value="' + escapeHtml(candidate.selector) + '"' + (candidate.selector === selectedSelector ? " selected" : "") + '>' +
                    escapeHtml((index + 1) + ". " + specificity + " " + candidate.selector) +
                    '</option>';
            }).join("")
            : '<option value="">No selector options generated</option>';
    }

    function normalizeSelectorOptionDetails(options) {
        return options.map(function(option) {
            return typeof option === "string"
                ? { selector: option, specificity: specificityOfSelector(option) }
                : option;
        }).filter(function(option) {
            return option && option.selector;
        });
    }

    function togglePickerMultiple() {
        var form = selectorForm();
        if (!form || !form.elements.multiple) {
            return;
        }
        form.elements.multiple.checked = !form.elements.multiple.checked;
        setPickerPrompt("Click an element on the page. Press Esc to cancel. Fine tune: 9 parent, 0 child, 1 previous sibling, 2 next sibling. Press S to save, M to toggle multiple. Multiple is " + (form.elements.multiple.checked ? "on." : "off."));
    }

    function onPickerClick(event) {
        if (isInsidePanel(event.target)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        savePickerSelection(picker.hovered || event.target);
    }

    function onPickerKey(event) {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            stopPicker();
            setStatus("Selection cancelled.");
        }
        if (event.key === "9" || event.key === "0" || event.key === "1" || event.key === "2") {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            tunePickerSelection(event.key);
        }
        if (event.key === "s" || event.key === "S") {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            savePickerSelection(picker.hovered);
        }
        if (event.key === "m" || event.key === "M") {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            togglePickerMultiple();
        }
    }

    function extractValue(element, selector) {
        if (selector.sourceType === "json" || selector.sourceType === "jsonld") {
            return extractJsonSelector(selector, document);
        }
        if (!selector.type || selector.type === "Text") {
            return element.innerText || element.textContent || "";
        }
        if (selector.type === "Link") {
            return element.href || "";
        }
        if (selector.type === "Image") {
            return element.src || "";
        }
        if (selector.type === "HTML") {
            return element.innerHTML || "";
        }
        if (selector.type === "Attribute") {
            return selector.attribute ? element.getAttribute(selector.attribute) || "" : "";
        }
        return element.innerText || element.textContent || "";
    }

    function getDataOfSelectors(selectors, root) {
        var data = {};
        Object.keys(selectors || {}).forEach(function(key) {
            var selector = selectors[key];
            if (selector.sourceType === "json" || selector.sourceType === "jsonld") {
                data[selector.name || key] = extractJsonSelector(selector, root || document);
                return;
            }
            var elements = hasUsableSelector(selector) ? findElements(selector, root) : [root || document.body];
            if (!elements.length) {
                return;
            }
            if (selector.children) {
                if (selector.multiple) {
                    data[selector.name || key] = elements.map(function(element) {
                        return getDataOfSelectors(selector.children, element);
                    });
                } else {
                    data[selector.name || key] = getDataOfSelectors(selector.children, elements[0]);
                }
            } else if (selector.multiple) {
                data[selector.name || key] = elements.map(function(element) {
                    return extractValue(element, selector);
                });
            } else {
                data[selector.name || key] = extractValue(elements[0], selector);
            }
        });
        return data;
    }

    function previewSelectorFormData(form) {
        var selector = collectSelectorForm(form);
        state.selectorDraft = selector;
        if (!hasUsableSelector(selector)) {
            setStatus("Add a CSS selector, XPath, or JSON source first.");
            return;
        }
        if (!validateSelectorForUse(selector)) {
            return;
        }
        var matchCount = previewMatchCount(selector);
        state.lastData = getDataOfSelectors({ preview: selector }, document);
        if (!selector.multiple && matchCount > 1) {
            setStatus("Data preview collected. Warning: " + matchCount + " matches found; enable Multiple to preview all matches.");
        } else {
            setStatus("Data preview collected.");
        }
        render();
    }

    function previewMatchCount(selector) {
        if (selector.sourceType === "json" || selector.sourceType === "jsonld") {
            var values = extractJsonSelector(Object.assign({}, selector, { multiple: true }), document);
            return Array.isArray(values) ? values.length : (values === undefined ? 0 : 1);
        }
        return findElements(selector, document).length;
    }

    function decodeHtmlEntities(value) {
        var textarea = document.createElement("textarea");
        textarea.innerHTML = String(value == null ? "" : value);
        return textarea.value;
    }

    function normalizeSearchValue(value) {
        return decodeHtmlEntities(String(value == null ? "" : value))
            .replace(/<[^>]*>/g, " ")
            .replace(/\\u([0-9a-f]{4})/gi, function(match, hex) {
                return String.fromCharCode(parseInt(hex, 16));
            })
            .replace(/\\"/g, '"')
            .replace(/\\\//g, "/")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
    }

    function appendSearchChar(output, rawMap, value, rawIndex) {
        String(value == null ? "" : value).split("").forEach(function(char) {
            var normalizedChar = /\s/.test(char) ? " " : char.toLowerCase();
            if (normalizedChar === " " && output.value.charAt(output.value.length - 1) === " ") {
                return;
            }
            output.value += normalizedChar;
            rawMap.push(rawIndex);
        });
    }

    function trimSearchMap(output, rawMap) {
        while (output.value.charAt(0) === " ") {
            output.value = output.value.slice(1);
            rawMap.shift();
        }
        while (output.value.charAt(output.value.length - 1) === " ") {
            output.value = output.value.slice(0, -1);
            rawMap.pop();
        }
    }

    function normalizedSourceTextWithMap(value) {
        var raw = String(value == null ? "" : value);
        var output = { value: "" };
        var rawMap = [];
        var i = 0;

        while (i < raw.length) {
            if (raw.charAt(i) === "<") {
                appendSearchChar(output, rawMap, " ", i);
                var tagEnd = raw.indexOf(">", i + 1);
                i = tagEnd === -1 ? raw.length : tagEnd + 1;
                continue;
            }

            var unicodeEscape = raw.slice(i).match(/^\\u([0-9a-f]{4})/i);
            if (unicodeEscape) {
                appendSearchChar(output, rawMap, String.fromCharCode(parseInt(unicodeEscape[1], 16)), i);
                i += unicodeEscape[0].length;
                continue;
            }

            if (raw.slice(i, i + 2) === '\\"' || raw.slice(i, i + 2) === "\\/") {
                appendSearchChar(output, rawMap, raw.charAt(i + 1), i);
                i += 2;
                continue;
            }

            if (raw.charAt(i) === "&") {
                var entityEnd = raw.indexOf(";", i + 1);
                if (entityEnd !== -1) {
                    var entity = raw.slice(i, entityEnd + 1);
                    var decoded = decodeHtmlEntities(entity);
                    if (decoded && decoded !== entity) {
                        appendSearchChar(output, rawMap, decoded, i);
                        i = entityEnd + 1;
                        continue;
                    }
                }
            }

            appendSearchChar(output, rawMap, raw.charAt(i), i);
            i += 1;
        }

        trimSearchMap(output, rawMap);
        return {
            text: output.value,
            rawMap: rawMap
        };
    }

    function searchNeedles(query) {
        var raw = String(query || "");
        var values = [raw, decodeHtmlEntities(raw)];
        try {
            values.push(JSON.stringify(raw).slice(1, -1));
        } catch {
            return uniqueStrings(values.map(normalizeSearchValue).filter(Boolean));
        }
        try {
            values.push(encodeURIComponent(raw));
            values.push(decodeURIComponent(raw));
        } catch {
            return uniqueStrings(values.map(normalizeSearchValue).filter(Boolean));
        }
        return uniqueStrings(values.map(normalizeSearchValue).filter(Boolean));
    }

    function addSourceRecord(records, type, label, text, meta) {
        records.push(Object.assign({
            type: type,
            label: label,
            text: String(text || "")
        }, meta || {}));
    }

    function buildSourceIndex(root) {
        root = root || document;
        var records = [];
        var sourceRoot = panelFreeRoot(root);
        var html = sourceRoot ? sourceRoot.outerHTML : "";
        addTextSourceRecords(records, root);
        addSourceRecord(records, "HTML", "document", html, {
            sourceType: "dom",
            priority: 9
        });
        Array.prototype.slice.call(root.querySelectorAll("*")).forEach(function(element) {
            if (isInsidePanel(element)) {
                return;
            }
            Array.prototype.slice.call(element.attributes || []).forEach(function(attr) {
                addSourceRecord(records, "attribute", elementTag(element) + " [" + attr.name + "]", attr.value, {
                    css: fallbackCssSelector(element),
                    priority: 4
                });
            });
        });
        Array.prototype.slice.call(root.querySelectorAll("script")).forEach(function(script, index) {
            if (isInsidePanel(script)) {
                return;
            }
            var type = (script.getAttribute("type") || "").toLowerCase();
            var sourceType = type.indexOf("ld+json") !== -1 ? "JSON-LD" : (type.indexOf("json") !== -1 ? "JSON" : "script");
            addSourceRecord(records, sourceType, "script " + (index + 1), script.textContent || "", {
                css: fallbackCssSelector(script),
                sourceType: sourceType === "JSON-LD" ? "jsonld" : (sourceType === "JSON" ? "json" : "dom"),
                priority: sourceType === "JSON" || sourceType === "JSON-LD" ? 2 : 5
            });
            if (sourceType === "JSON" || sourceType === "JSON-LD") {
                addJsonSourceRecords(records, script, sourceType, index);
            }
        });
        return records;
    }

    function addTextSourceRecords(records, root) {
        var scope = root.body || root;
        var walker = root.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        var seen = {};
        var node = walker.nextNode();

        while (node) {
            addTextSourceRecordsForNode(records, node, seen);
            node = walker.nextNode();
        }
    }

    function addTextSourceRecordsForNode(records, node, seen) {
        if (!node.nodeValue || !node.nodeValue.trim()) {
            return;
        }
        var contexts = textSourceContextElements(node);
        contexts.forEach(function(element, index) {
            var css = fallbackCssSelector(element);
            var key = css + "|" + element.outerHTML;
            if (seen[key]) {
                return;
            }
            seen[key] = true;
            addSourceRecord(records, "HTML", elementTag(element) + " text", element.outerHTML, {
                css: css,
                sourceType: "dom",
                priority: index
            });
        });
    }

    function textSourceContextElements(node) {
        var contexts = [];
        var element = node.parentElement;
        while (element && element !== document.documentElement && element !== document.body && contexts.length < 3) {
            if (!isInsidePanel(element)) {
                contexts.push(element);
            }
            element = element.parentElement;
        }
        return contexts;
    }

    function panelFreeRoot(root) {
        var sourceRoot = root && root.documentElement ? root.documentElement.cloneNode(true) : null;
        if (!sourceRoot) {
            return null;
        }
        var panel = sourceRoot.querySelector("#" + panelId);
        if (panel) {
            panel.remove();
        }
        return sourceRoot;
    }

    function addJsonSourceRecords(records, script, sourceType, index) {
        var parsed = parseJsonScript(script);
        if (parsed == null) {
            return;
        }
        walkJsonLeaves(parsed, "", function(path, value) {
            if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
                return;
            }
            addSourceRecord(records, sourceType, "script " + (index + 1) + " " + path, String(value), {
                css: fallbackCssSelector(script),
                sourceType: sourceType === "JSON-LD" ? "jsonld" : "json",
                jsonPath: path,
                priority: 1
            });
        });
    }

    function walkJsonLeaves(value, path, visit) {
        if (Array.isArray(value)) {
            value.forEach(function(item, index) {
                walkJsonLeaves(item, path + "[" + index + "]", visit);
            });
            return;
        }
        if (value && typeof value === "object") {
            Object.keys(value).forEach(function(key) {
                var nextPath = path ? path + "." + key : key;
                walkJsonLeaves(value[key], nextPath, visit);
            });
            return;
        }
        visit(path, value);
    }

    function searchSourceIndex(query) {
        var needles = searchNeedles(query);
        if (!needles.length) {
            return [];
        }
        return buildSourceIndex(document).map(function(record) {
            var normalizedSource = normalizedSourceTextWithMap(record.text);
            var normalized = normalizedSource.text;
            var matched = needles.some(function(needle) {
                return normalized.indexOf(needle) !== -1;
            });
            if (!matched) {
                return null;
            }
            var firstNeedle = needles.find(function(needle) {
                return normalized.indexOf(needle) !== -1;
            }) || "";
            var index = Math.max(0, normalized.indexOf(firstNeedle));
            var rawStart = normalizedSource.rawMap[index] || 0;
            var rawEnd = normalizedSource.rawMap[Math.min(normalizedSource.rawMap.length - 1, index + firstNeedle.length - 1)] || rawStart;
            var rawSnippet = record.text.slice(Math.max(0, rawStart - 80), rawEnd + 180);
            return Object.assign({}, record, {
                exactMatch: normalized === firstNeedle,
                matchIndex: index,
                snippet: rawSnippet.replace(/\s+/g, " ").trim()
            });
        }).filter(Boolean).sort(function(left, right) {
            if (left.exactMatch !== right.exactMatch) {
                return left.exactMatch ? -1 : 1;
            }
            var priorityDiff = (left.priority || 0) - (right.priority || 0);
            if (priorityDiff) {
                return priorityDiff;
            }
            if (left.matchIndex !== right.matchIndex) {
                return left.matchIndex - right.matchIndex;
            }
            return left.snippet.length - right.snippet.length;
        }).slice(0, 50);
    }

    function elementMatchesNeedles(element, needles) {
        var values = [element.textContent || "", ownTextValue(element)];
        Array.prototype.slice.call(element.attributes || []).forEach(function(attr) {
            values.push(attr.value);
        });
        return values.some(function(value) {
            var normalized = normalizeSearchValue(value);
            return needles.some(function(needle) {
                return normalized.indexOf(needle) !== -1;
            });
        });
    }

    function ownTextValue(element) {
        return Array.prototype.slice.call(element.childNodes || []).map(function(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                return node.nodeValue || "";
            }
            if (node.nodeType === Node.ELEMENT_NODE) {
                return node.textContent || "";
            }
            return "";
        }).join(" ");
    }

    function deepestMatchingElement(query) {
        var needles = searchNeedles(query);
        if (!needles.length) {
            return null;
        }
        var matches = Array.prototype.slice.call(document.body ? document.body.querySelectorAll("*") : document.querySelectorAll("*"))
            .filter(function(element) {
                return !isInsidePanel(element) && elementMatchesNeedles(element, needles);
            });
        if (!matches.length) {
            return null;
        }
        return matches.sort(function(left, right) {
            return left.querySelectorAll("*").length - right.querySelectorAll("*").length;
        })[0];
    }

    function elementForSourceResult(result) {
        if (!result) {
            return null;
        }
        if (result.type === "HTML" && result.label === "document") {
            return deepestMatchingElement(state.sourceQuery);
        }
        if (result.css) {
            try {
                var element = document.querySelector(result.css);
                if (element && !isInsidePanel(element)) {
                    return element;
                }
            } catch {
                return null;
            }
        }
        return null;
    }

    function scriptElementsForSelector(selector, root) {
        root = root || document;
        if (selector.sourceCss) {
            try {
                return Array.prototype.slice.call(root.querySelectorAll(selector.sourceCss));
            } catch {
                return [];
            }
        }
        var query = selector.sourceType === "jsonld"
            ? 'script[type*="ld+json"]'
            : 'script[type*="json"],script:not([src])';
        return Array.prototype.slice.call(root.querySelectorAll(query));
    }

    function parseJsonScript(script) {
        var text = (script && script.textContent || "").trim();
        if (!text) {
            return null;
        }
        try {
            return JSON.parse(text);
        } catch {
            var match = text.match(/({[\s\S]*}|\[[\s\S]*\])/);
            if (match) {
                try {
                    return JSON.parse(match[1]);
                } catch {
                    return null;
                }
            }
        }
        return null;
    }

    function parseJsonPath(path) {
        var tokens = [];
        String(path || "").replace(/\[(\*|\d+)\]|\.?([A-Za-z_$][\w$-]*)/g, function(match, indexToken, prop) {
            tokens.push(indexToken != null ? indexToken : prop);
            return match;
        });
        return tokens;
    }

    function readJsonPath(data, path) {
        var tokens = parseJsonPath(path);
        var values = [data];
        tokens.forEach(function(token) {
            var next = [];
            values.forEach(function(value) {
                if (value == null) {
                    return;
                }
                if (token === "*") {
                    if (Array.isArray(value)) {
                        next = next.concat(value);
                    }
                    return;
                }
                if (/^\d+$/.test(token)) {
                    if (Array.isArray(value) && value[Number(token)] !== undefined) {
                        next.push(value[Number(token)]);
                    }
                    return;
                }
                if (Object.prototype.hasOwnProperty.call(Object(value), token)) {
                    next.push(value[token]);
                }
            });
            values = next;
        });
        return values.length === 1 ? values[0] : values;
    }

    function extractJsonSelector(selector, root) {
        var values = [];
        scriptElementsForSelector(selector, root).forEach(function(script) {
            var parsed = parseJsonScript(script);
            if (parsed == null) {
                return;
            }
            var value = selector.jsonPath ? readJsonPath(parsed, selector.jsonPath) : parsed;
            if (Array.isArray(value)) {
                values = values.concat(value);
            } else if (value !== undefined) {
                values.push(value);
            }
        });
        return selector.multiple ? values : values[0];
    }

    function staticDocumentSnapshot() {
        return new DOMParser().parseFromString(document.documentElement.outerHTML, "text/html");
    }

    function normalizeTextForCompare(value) {
        return decodeHtmlEntities(String(value == null ? "" : value))
            .replace(/\s+/g, " ")
            .trim()
            .replace(/([.!?])\s+(?=[A-Za-z0-9])/g, "$1");
    }

    function normalizeExtractionForCompare(value) {
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            return normalizeTextForCompare(value);
        }
        if (Array.isArray(value)) {
            return value.map(normalizeExtractionForCompare);
        }
        if (value && typeof value === "object") {
            var normalized = {};
            Object.keys(value).forEach(function(key) {
                normalized[key] = normalizeExtractionForCompare(value[key]);
            });
            return normalized;
        }
        return value;
    }

    function compareExtractionValues(left, right) {
        return JSON.stringify(normalizeExtractionForCompare(left)) === JSON.stringify(normalizeExtractionForCompare(right));
    }

    function checkStaticCompatibility(profile) {
        var domData = getDataOfSelectors(profile.selectors, document);
        var staticDoc = staticDocumentSnapshot();
        var staticData = getDataOfSelectors(profile.selectors, staticDoc);
        var compatible = compareExtractionValues(domData, staticData);
        return {
            compatible: compatible,
            mode: compatible ? "Static scrape OK" : "Browser required",
            dom: domData,
            static: staticData
        };
    }

    function bindAppEvents(app) {
        app.addEventListener("click", function(event) {
            var target = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
            if (!target || !app.contains(target)) {
                return;
            }
            var action = target.dataset.action;
            if (action === "choose-selector-option") {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            var profileNode = target.closest("[data-profile]");
            var selectorNode = target.closest("[data-selector]");

            if (action === "open-profile") {
                state.activeProfileId = profileNode.dataset.profile;
                state.view = "profile";
                clearDataPreview();
                render();
            } else if (action === "new-profile") {
                clearDataPreview();
                state.activeProfileId = "";
                state.view = "profileForm";
                render();
            } else if (action === "edit-profile") {
                clearDataPreview();
                state.activeProfileId = profileNode.dataset.profile;
                state.view = "profileForm";
                render();
            } else if (action === "delete-profile") {
                clearDataPreview();
                delete state.weaves[profileNode.dataset.profile];
                saveWeaves().then(render);
            } else if (action === "import-profile") {
                clearDataPreview();
                state.view = "import";
                render();
            } else if (action === "back-profiles" || action === "cancel-profile-form" || action === "cancel-import") {
                stopPicker();
                clearDataPreview();
                state.view = "profiles";
                render();
            } else if (action === "back-profile") {
                state.view = "profile";
                render();
            } else if (action === "add-selector") {
                clearDataPreview();
                state.selectorDraft = null;
                state.editingSelectorId = "";
                state.editingParentId = "";
                state.view = "selectorForm";
                render();
            } else if (action === "add-child") {
                clearDataPreview();
                state.selectorDraft = null;
                state.editingSelectorId = "";
                state.editingParentId = selectorNode.dataset.selector;
                state.view = "selectorForm";
                render();
            } else if (action === "edit-selector") {
                clearDataPreview();
                state.selectorDraft = null;
                state.editingSelectorId = selectorNode.dataset.selector;
                state.editingParentId = "";
                state.view = "selectorForm";
                render();
            } else if (action === "delete-selector") {
                clearDataPreview();
                deleteSelector(activeProfile().selectors, selectorNode.dataset.selector);
                saveWeaves().then(render);
            } else if (action === "cancel-selector-form") {
                stopPicker();
                clearHighlights();
                clearDataPreview();
                state.view = "profile";
                state.editingSelectorId = "";
                state.editingParentId = "";
                state.selectorDraft = null;
                render();
            } else if (action === "select-element") {
                startPicker();
            } else if (action === "source-search") {
                clearDataPreview();
                state.sourceResults = [];
                state.view = "sourceSearch";
                render();
            } else if (action === "use-selected-text") {
                state.sourceQuery = String(window.getSelection ? window.getSelection() : "").trim();
                state.sourceResults = state.sourceQuery ? searchSourceIndex(state.sourceQuery) : [];
                render();
            } else if (action === "use-source-result") {
                var result = state.sourceResults && state.sourceResults[Number(target.closest("[data-source-result]").dataset.sourceResult)];
                if (result) {
                    state.editingSelectorId = "";
                    state.editingParentId = "";
                    state.view = "selectorForm";
                    render();
                    setTimeout(function() {
                        var form = selectorForm();
                        if (!form) {
                            return;
                        }
                        form.elements.name.value = result.label || "Source value";
                        form.elements.sourceType.value = result.sourceType || "dom";
                        form.elements.sourceCss.value = result.css || "";
                        form.elements.jsonPath.value = result.jsonPath || "";
                        if (result.sourceType === "json" || result.sourceType === "jsonld") {
                            form.elements.type.value = "Text";
                        } else {
                            fillSelectorFormFromElement(form, elementForSourceResult(result));
                            if (!form.elements.css.value) {
                                form.elements.css.value = result.css || "";
                            }
                        }
                    }, 0);
                }
            } else if (action === "highlight-form") {
                highlightSelector(collectSelectorForm(target.closest("form")));
            } else if (action === "preview-form-data") {
                previewSelectorFormData(target.closest("form"));
            } else if (action === "highlight-selector") {
                highlightSelector(findSelector(activeProfile().selectors, selectorNode.dataset.selector), "selector:" + selectorNode.dataset.selector);
            } else if (action === "clear-highlight") {
                clearActiveHighlights();
            } else if (action === "get-data") {
                state.lastData = getDataOfSelectors(activeProfile().selectors, document);
                setStatus("Data collected.");
                render();
            } else if (action === "close-data-preview") {
                clearDataPreview();
                render();
            } else if (action === "check-static") {
                state.compatibilityResult = checkStaticCompatibility(activeProfile());
                setStatus(state.compatibilityResult.mode);
                render();
            } else if (action === "close-compatibility") {
                state.compatibilityResult = null;
                render();
            } else if (action === "export-profile") {
                exportProfile();
            }
        });

        app.addEventListener("change", function(event) {
            var target = event.target;
            if (!target || !target.dataset || target.dataset.action !== "choose-selector-option") {
                return;
            }
            if (target.value && target.form && target.form.elements.css) {
                target.form.elements.css.value = target.value;
            }
        });

        app.addEventListener("submit", function(event) {
            event.preventDefault();
            event.stopPropagation();
            var form = event.target;
            if (!form || !form.dataset) {
                return;
            }
            if (form.dataset.form === "profile") {
                clearDataPreview();
                var profileId = state.activeProfileId || id();
                var existing = state.weaves[profileId] || { selectors: {} };
                existing.name = form.elements.name.value.trim() || "Template";
                existing.selectors = normalizeSelectors(existing.selectors);
                state.weaves[profileId] = existing;
                state.activeProfileId = profileId;
                state.view = "profile";
                saveWeaves().then(render);
            } else if (form.dataset.form === "selector") {
                clearDataPreview();
                saveSelector(form);
            } else if (form.dataset.form === "import") {
                clearDataPreview();
                importProfile(form);
            } else if (form.dataset.form === "source-search") {
                state.sourceQuery = form.elements.query.value.trim();
                state.sourceResults = searchSourceIndex(state.sourceQuery);
                setStatus(state.sourceResults.length + " source match(es).");
                render();
            }
        });
    }

    function exportProfile() {
        var profile = activeProfile();
        if (!profile) {
            return;
        }
        var blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
        var link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = (profile.name || "rifflebox-page-profile") + ".json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(link.href);
    }

    function importProfile(form) {
        try {
            var parsed = JSON.parse(form.elements.data.value);
            var profile = parsed && parsed.selectors ? parsed : {
                name: form.elements.name.value.trim() || "Imported Template",
                selectors: parsed
            };
            var profileId = id();
            state.weaves[profileId] = normalizeWeaves({ imported: profile }).imported;
            state.activeProfileId = profileId;
            state.view = "profile";
            saveWeaves().then(render);
        } catch (error) {
            setStatus("Import failed: " + error.message);
        }
    }

    window.__riffleBoxPageShowPanel = function() {
        ensurePageStyles();
        var panel = document.getElementById(panelId);
        if (!panel) {
            panel = buildPanel();
            (document.documentElement || document.body).appendChild(panel);
            restorePanelPosition(panel);
        }

        panel.style.display = "flex";
        panel.style.height = "min(740px,calc(100vh - 28px))";
        panel.setAttribute("data-collapsed", "false");
        var app = document.getElementById(appId);
        if (app) {
            app.style.display = "block";
        }
        render();
        clampPanelPositionSoon(panel);

        if (!state.loaded) {
            loadWeaves().then(function() {
                render();
                clampPanelPositionSoon(panel);
            });
        }
    };
})();
