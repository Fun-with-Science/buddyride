import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // React 19 compiler advice. The flagged effects sync with browser APIs (speech, sensors,
    // localStorage) on purpose, so these stay visible as warnings rather than failing lint.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
    },
  },
  globalIgnores([".next/**", ".next-app/**", "out/**", "ios/**", "build/**", "android/**", "next-env.d.ts"]),
]);
