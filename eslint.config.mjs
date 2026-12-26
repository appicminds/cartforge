import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "**/node_modules/**",
      "**/coverage/**",
      "**/next-env.d.ts",
      "**/playwright-report/**",
      "**/test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports", disallowTypeAnnotations: false },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    files: [
      "apps/admin/**/*.{ts,tsx}",
      "apps/storefront/**/*.{ts,tsx}",
      "packages/ui/**/*.{ts,tsx}",
      "store-apps/*/admin/**/*.{ts,tsx}",
      "store-apps/*/storefront/**/*.{ts,tsx}",
    ],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["apps/api/**/*.ts", "packages/server-kit/**/*.ts", "store-apps/*/api/**/*.ts"],
    rules: {
      // NestJS DI relies on runtime class references in constructor params.
      "@typescript-eslint/consistent-type-imports": "off",
    },
  },
);
