import js from "@eslint/js";

export default [
  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "dist/**",
      "playwright-report/**",
      "test-results/**"
    ]
  },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: "script",
      globals: {
        Blob: "readonly",
        browser: "readonly",
        chrome: "readonly",
        clearTimeout: "readonly",
        console: "readonly",
        document: "readonly",
        DOMParser: "readonly",
        Event: "readonly",
        __dirname: "readonly",
        localStorage: "readonly",
        module: "readonly",
        Node: "readonly",
        NodeFilter: "readonly",
        Promise: "readonly",
        require: "readonly",
        sessionStorage: "readonly",
        setTimeout: "readonly",
        URL: "readonly",
        window: "readonly",
        XPathResult: "readonly"
      }
    },
    rules: {
      "no-var": "off",
      "prefer-const": "off",
      "no-unused-vars": ["error", { "argsIgnorePattern": "^_" }]
    }
  }
];
