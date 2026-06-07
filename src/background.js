var riffleBoxPageInjectionVersion = "direct-panel-1";
var riffleBoxPagePanelFile = "src/panel.js";
var extensionApi = typeof chrome !== "undefined" ? chrome : browser;

function executeScriptFile(tabId, file) {
    return extensionApi.scripting.executeScript({
        target: { tabId: tabId },
        files: [file]
    });
}

function executeScriptFunction(tabId, func, args) {
    return extensionApi.scripting.executeScript({
        target: { tabId: tabId },
        func: func,
        args: args || []
    });
}

function queryActiveTab() {
    return extensionApi.tabs.query({ active: true, currentWindow: true }).then(function(tabs) {
        return tabs && tabs[0] ? tabs[0] : null;
    });
}

function ensureRiffleBoxPage(tabId) {
    return executeScriptFunction(tabId, function(expectedVersion) {
        return window.__riffleBoxPageInjectedVersion === expectedVersion;
    }, [riffleBoxPageInjectionVersion]).then(function(result) {
        if (result && result[0] && result[0].result === true) {
            return;
        }
        return executeScriptFunction(tabId, function(version) {
            window.__riffleBoxPageInjected = true;
            window.__riffleBoxPageInjectedVersion = version;
        }, [riffleBoxPageInjectionVersion]);
    });
}

function showRiffleBoxPagePanel(tab) {
    if (!tab || !tab.id) {
        return;
    }

    ensureRiffleBoxPage(tab.id)
        .then(function() {
            return executeScriptFile(tab.id, riffleBoxPagePanelFile);
        })
        .then(function() {
            return executeScriptFunction(tab.id, function() {
                window.__riffleBoxPageShowPanel();
            });
        })
        .catch(function(error) {
            console.error("Unable to open RiffleBox Page panel", error);
        });
}

extensionApi.action.onClicked.addListener(showRiffleBoxPagePanel);

function storageGetAll() {
    return extensionApi.storage.local.get(null).then(function(data) {
        return { ok: true, data: data || {} };
    });
}

function storageSet(key, value) {
    var data = {};
    data[key] = value;
    return extensionApi.storage.local.set(data).then(function() {
        return { ok: true };
    });
}

function storageRemove(key) {
    return extensionApi.storage.local.remove(key).then(function() {
        return { ok: true };
    });
}

function storageClear() {
    return extensionApi.storage.local.clear().then(function() {
        return { ok: true };
    });
}

extensionApi.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    var work = null;

    if (request && request.type === "RIFFLEBOX_PAGE_STORAGE_GET_ALL") {
        work = storageGetAll();
    } else if (request && request.type === "RIFFLEBOX_PAGE_STORAGE_SET") {
        work = storageSet(request.key, request.value);
    } else if (request && request.type === "RIFFLEBOX_PAGE_STORAGE_REMOVE") {
        work = storageRemove(request.key);
    } else if (request && request.type === "RIFFLEBOX_PAGE_STORAGE_CLEAR") {
        work = storageClear();
    } else if (request && request.type === "RIFFLEBOX_PAGE_ENSURE_CONTENT_SCRIPTS") {
        work = (request.tabId ? Promise.resolve({ id: request.tabId }) : queryActiveTab())
            .then(function(tab) {
                if (!tab || !tab.id) {
                    throw new Error("No active tab is available.");
                }
                return ensureRiffleBoxPage(tab.id).then(function() {
                    return { ok: true, tabId: tab.id };
                });
            });
    }

    if (!work) {
        return false;
    }

    work.then(function(response) {
        sendResponse(response);
    }).catch(function(error) {
        sendResponse({ ok: false, error: error.message });
    });

    return true;
});
