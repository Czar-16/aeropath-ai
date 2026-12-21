import { defineConfig, globalIgnores } from "eslint/config";
import web from "eslint-config-next/core-web-vitals";
import types from "eslint-config-next/typescript";

export default defineConfig([
  ...web, ...types,
  globalIgnores([".next/**", ".agents/**", "coverage/**", "dist/**", "test-results/**", "playwright-report/**", "next-env.d.ts"]),
]);
