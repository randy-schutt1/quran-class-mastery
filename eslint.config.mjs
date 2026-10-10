import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Private reference material and local evidence are never linted or built.
    "private-reference/**",
    "private-content/**",
    "private-materials/**",
    "work/**",
    "evidence/**",
    "test-results/**",
    "playwright-report/**",
    "public/sw.js",
  ]),
]);

export default eslintConfig;
