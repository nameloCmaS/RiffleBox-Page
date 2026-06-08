const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const fixtureUrl = "file://" + path.join(root, "tests/e2e/fixtures/product.html");

async function openPanel(page, initialWeaves = {}) {
    await page.goto(fixtureUrl);
    await page.evaluate((weaves) => {
        const storage = {
            weaves: JSON.stringify({ data: weaves })
        };
        window.chrome = {
            runtime: {
                sendMessage(message, callback) {
                    if (message.type === "RIFFLEBOX_PAGE_STORAGE_GET_ALL") {
                        callback({ ok: true, data: Object.assign({}, storage) });
                    } else if (message.type === "RIFFLEBOX_PAGE_STORAGE_SET") {
                        storage[message.key] = message.value;
                        callback({ ok: true });
                    } else if (message.type === "RIFFLEBOX_PAGE_STORAGE_REMOVE") {
                        delete storage[message.key];
                        callback({ ok: true });
                    } else if (message.type === "RIFFLEBOX_PAGE_STORAGE_CLEAR") {
                        Object.keys(storage).forEach((key) => delete storage[key]);
                        callback({ ok: true });
                    } else {
                        callback({ ok: false, error: "Unknown message" });
                    }
                }
            }
        };
    }, initialWeaves);
    const panelSource = fs.readFileSync(path.join(root, "src/panel.js"), "utf8");
    await page.evaluate((source) => {
        new Function(source)();
    }, panelSource);
    await page.evaluate(() => window.__riffleBoxPageShowPanel());
    await expect(page.locator("#rifflebox-page-panel")).toBeVisible();
    await expect(page.locator("#rifflebox-page-app")).toContainText("RiffleBox Page");
}

async function createProfile(page, name = "Product profile") {
    await page.getByRole("button", { name: "Create" }).click();
    await page.locator('#rifflebox-page-app input[name="name"]').fill(name);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#rifflebox-page-app")).toContainText(name);
}

test.describe("RiffleBox Page extension", () => {
    test("opens the injected panel on a page", async ({ page }) => {
        await openPanel(page);
    });

    test("loads the extension manifest paths used by browsers", async () => {
        const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
        const backgroundSource = fs.readFileSync(path.join(root, manifest.background.service_worker), "utf8");

        expect(manifest.manifest_version).toBe(3);
        expect(manifest.version).toBe("0.0.1");
        expect(manifest.permissions).toEqual(expect.arrayContaining(["activeTab", "scripting", "storage"]));
        expect(manifest.background.scripts).toEqual(["src/background.js"]);
        expect(fs.existsSync(path.join(root, manifest.background.service_worker))).toBe(true);
        expect(fs.existsSync(path.join(root, manifest.background.scripts[0]))).toBe(true);
        expect(fs.existsSync(path.join(root, manifest.action.default_icon))).toBe(true);
        expect(backgroundSource).toContain('var riffleBoxPagePanelFile = "src/panel.js";');
        expect(backgroundSource).toContain("extensionApi.scripting.executeScript");
        expect(backgroundSource).toContain("extensionApi.storage.local");
        expect(fs.existsSync(path.join(root, "src/panel.js"))).toBe(true);
    });

    test("profile and selector navigation buttons keep the panel state stable", async ({ page }) => {
        await openPanel(page);
        await createProfile(page);

        await page.getByRole("button", { name: "Add" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Add Selector");
        await page.getByRole("button", { name: "Cancel" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Product profile");

        await page.getByRole("button", { name: "Search Source" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Search Text");
        await page.getByRole("button", { name: "Back" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Product profile");
    });

    test("source search strips tags, ignores panel markup, and fills a real element selector", async ({ page }) => {
        await openPanel(page);
        await createProfile(page);

        await page.getByRole("button", { name: "Search Source" }).click();
        await page.locator('#rifflebox-page-app input[name="query"]').fill("42.7 kg");
        await page.getByRole("button", { name: "Search" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("source match");
        const htmlDocumentSnippet = page.locator('[data-source-result="0"] .rbp-node-sub');
        await expect(htmlDocumentSnippet).toContainText('fixture-measure_value">42.7');
        await expect(htmlDocumentSnippet).toContainText('fixture-measure_unit">kg');
        await page.locator('[data-action="use-source-result"]').first().click();

        const cssInput = page.locator('#rifflebox-page-app input[name="css"]');
        await expect(cssInput).not.toHaveValue("html");
        await expect(cssInput).not.toHaveValue("");
        const selectorText = await cssInput.inputValue();
        const selectedText = await page.evaluate((selector) => {
            const element = document.querySelector(selector);
            return element ? element.textContent.replace(/\s+/g, " ").trim() : "";
        }, selectorText);
        expect(selectedText).toContain("42.7 kg");

        await page.getByRole("button", { name: "Cancel" }).click();
        await page.getByRole("button", { name: "Search Source" }).click();
        await page.locator('#rifflebox-page-app input[name="query"]').fill("kg");
        await page.getByRole("button", { name: "Search" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("source match");
        const unitSnippet = page.locator('[data-source-result="0"] .rbp-node-sub');
        await expect(unitSnippet).toContainText('fixture-measure_unit">kg');
        await page.locator('[data-action="use-source-result"]').first().click();
        const unitCssInput = page.locator('#rifflebox-page-app input[name="css"]');
        await expect(unitCssInput).not.toHaveValue("");
        const unitSelectorText = await unitCssInput.inputValue();
        const unitSelectedText = await page.evaluate((selector) => {
            const element = document.querySelector(selector);
            return element ? element.textContent.replace(/\s+/g, " ").trim() : "";
        }, unitSelectorText);
        expect(unitSelectedText).toBe("kg");

        await page.getByRole("button", { name: "Cancel" }).click();
        await page.getByRole("button", { name: "Search Source" }).click();
        await page.locator('#rifflebox-page-app input[name="query"]').fill("Search Source");
        await page.getByRole("button", { name: "Search" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("No source matches.");
    });

    test("element picker supports fine tuning, save key, sibling highlights, and clear highlight", async ({ page }) => {
        await openPanel(page);
        await createProfile(page);
        await page.getByRole("button", { name: "Add" }).click();
        await page.getByRole("button", { name: "Select Element" }).click();

        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Fine tune");
        await page.locator(".fixture-measure_unit").hover();
        await expect(page.locator(".fixture-measure_value")).toHaveClass(/rifflebox-page-sibling/);

        await page.keyboard.press("9");
        await expect(page.locator(".fixture-measure")).toHaveClass(/rifflebox-page-hover/);
        await page.keyboard.press("0");
        await expect(page.locator(".fixture-measure_unit")).toHaveClass(/rifflebox-page-hover/);
        await page.keyboard.press("s");

        const cssInput = page.locator('#rifflebox-page-app input[name="css"]');
        await expect(cssInput).not.toHaveValue("");
        await expect(page.locator("#rifflebox-page-app .rbp-status")).not.toContainText("Fine tune");

        await page.getByRole("button", { name: "Highlight" }).click();
        await expect(page.locator(".fixture-measure_unit")).toHaveClass(/rifflebox-page-highlight/);
        await page.getByRole("button", { name: "Clear" }).click();
        await expect(page.locator(".fixture-measure_unit")).not.toHaveClass(/rifflebox-page-highlight/);
    });

    test("selector form previews unsaved data and reports invalid selector syntax", async ({ page }) => {
        await openPanel(page);
        await createProfile(page);
        await page.getByRole("button", { name: "Add" }).click();

        await page.locator('#rifflebox-page-app input[name="name"]').fill("Title");
        await page.locator('#rifflebox-page-app input[name="css"]').fill("h1");
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Data Preview");
        await expect(page.locator("#rifflebox-page-app pre")).toContainText("Aurora Desk Lamp");
        await expect(page.locator('#rifflebox-page-app input[name="css"]')).toHaveValue("h1");

        await page.locator('#rifflebox-page-app input[name="css"]').fill("article.catalog-entry > .choice-items-wrapper > .choice-element");
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Warning: 2 matches found");
        await expect(page.locator("#rifflebox-page-app pre")).toContainText('"Title": "Slate"');
        await expect(page.locator("#rifflebox-page-app pre")).not.toContainText("Copper Blue");

        await page.locator('#rifflebox-page-app input[name="multiple"]').check();
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).not.toContainText("Warning");
        await expect(page.locator("#rifflebox-page-app pre")).toContainText('"Slate"');
        await expect(page.locator("#rifflebox-page-app pre")).toContainText('"Copper Blue"');

        await page.locator('#rifflebox-page-app input[name="multiple"]').uncheck();
        await page.locator('#rifflebox-page-app input[name="css"]').fill("div[");
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Invalid CSS selector");

        await page.locator('#rifflebox-page-app input[name="css"]').fill("");
        await page.locator('#rifflebox-page-app input[name="xpath"]').fill("count(//h1)");
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Invalid XPath");

        await page.locator('#rifflebox-page-app input[name="xpath"]').fill("//*");
        await page.locator('#rifflebox-page-app input[name="sourceCss"]').fill("script[");
        await page.locator('#rifflebox-page-app button[data-action="preview-form-data"]').click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Invalid source CSS selector");
    });

    test("multiple selector generation avoids attribute values and parent branches", async ({ page }) => {
        await openPanel(page);
        await createProfile(page);
        await page.getByRole("button", { name: "Add" }).click();
        await page.locator('#rifflebox-page-app input[name="multiple"]').check();
        await page.getByRole("button", { name: "Select Element" }).click();
        await page.locator(".choice-items-wrapper .copper-blue").click({ force: true });

        const selectorText = await page.locator('#rifflebox-page-app input[name="css"]').inputValue();
        const optionText = await page.locator('#rifflebox-page-app select[name="selectorOptions"]').textContent();
        expect(selectorText).not.toContain("[data-value=");
        expect(optionText).not.toContain("[data-value=");

        const result = await page.evaluate((selector) => {
            const matches = Array.from(document.querySelectorAll(selector));
            return {
                count: matches.length,
                inPrimaryBranch: matches.every((element) => element.parentElement && element.parentElement.matches("article.catalog-entry > .choice-items-wrapper")),
                texts: matches.map((element) => element.textContent.trim())
            };
        }, selectorText);
        expect(result.count).toBe(2);
        expect(result.inPrimaryBranch).toBe(true);
        expect(result.texts).toEqual(["Slate", "Copper Blue"]);
    });

    test("data preview is dismissed when leaving the profile view", async ({ page }) => {
        await openPanel(page, {
            product: {
                name: "Product profile",
                selectors: {
                    title: {
                        name: "Title",
                        type: "Text",
                        css: "h1"
                    }
                }
            }
        });

        await page.locator('[data-action="open-profile"]').click();
        await page.getByRole("button", { name: "Get Data" }).click();
        await expect(page.locator("#rifflebox-page-app")).toContainText("Data Preview");
        await page.getByRole("button", { name: "Back" }).click();
        await expect(page.locator("#rifflebox-page-app")).not.toContainText("Data Preview");
        await page.locator('[data-action="open-profile"]').click();
        await expect(page.locator("#rifflebox-page-app")).not.toContainText("Data Preview");
    });

    test("static compatibility normalizes text spacing differences", async ({ page }) => {
        await openPanel(page, {
            product: {
                name: "Product profile",
                selectors: {
                    factsheet: {
                        name: "factsheet",
                        type: "Text",
                        css: ".factsheet dd",
                        multiple: true
                    },
                    setupSteps: {
                        name: "setupSteps",
                        type: "Text",
                        css: ".setup-steps",
                        multiple: true
                    }
                }
            }
        });

        await page.locator('[data-action="open-profile"]').click();
        await page.evaluate(() => {
            const repeat = document.querySelectorAll(".factsheet dd")[1];
            repeat.textContent = "18    kg";
        });
        await page.getByRole("button", { name: "Check Static" }).click();
        await expect(page.locator("#rifflebox-page-app .rbp-status")).toContainText("Static scrape OK");
        await expect(page.locator("#rifflebox-page-app")).toContainText('"compatible": true');
        await expect(page.locator("#rifflebox-page-app")).toContainText("Open Alpha Panel...");
        await expect(page.locator("#rifflebox-page-app")).toContainText("Choose the working folder.");
        await expect(page.locator("#rifflebox-page-app")).toContainText("Sample Source +2");
    });
});
