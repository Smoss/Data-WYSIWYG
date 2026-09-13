import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/dist/**",
    ".pnpm-store/**",
    ".serena/**",
    "test-results/**",
    "playwright-report/**",
  ]),
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommended],
  },
  {
    files: ["docs/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: [
      "packages/**/*.{ts,tsx}",
      "examples/playground/src/**/*.{ts,tsx}",
      "tests/**/*.{ts,tsx}",
    ],
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
  },
);
