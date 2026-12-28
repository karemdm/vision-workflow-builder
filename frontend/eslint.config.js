// ESLint flat config of the frontend. Code rules of 05-engineering: strict types (no `any`), JSDoc on exported
// functions, no component defined inside another component, no nested named function declarations, files of at
// most 400 lines and functions of at most 80 lines, accessible JSX.
import js from "@eslint/js";
import jsdoc from "eslint-plugin-jsdoc";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import { layerConfigs } from "./eslint.layers.js";

const NESTING_RULES = [
  {
    selector: ":function FunctionDeclaration",
    message: "No nested named function declarations: move the function to module level.",
  },
  {
    selector: ":function VariableDeclarator[id.name=/^[A-Z]/] > :matches(ArrowFunctionExpression, FunctionExpression)",
    message: "No component defined inside another component: move it to module level.",
  },
];

export default tseslint.config(
  { ignores: ["coverage/**", "dist/**", "node_modules/**", "public/**", "playwright-report/**", "test-results/**", ".e2e-workspace/**"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "max-lines": ["error", { max: 400 }],
      "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
      "no-restricted-syntax": ["error", ...NESTING_RULES],
    },
  },
  {
    files: ["**/*.tsx"],
    ...jsxA11y.flatConfigs.strict,
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { jsdoc },
    settings: { jsdoc: { mode: "typescript" } },
    rules: {
      "jsdoc/require-jsdoc": [
        "error",
        {
          publicOnly: true,
          require: { FunctionDeclaration: true, ArrowFunctionExpression: true, FunctionExpression: true },
        },
      ],
      "jsdoc/require-param": ["error", { checkDestructured: false, unnamedRootBase: ["props"] }],
      "jsdoc/require-param-description": "error",
      "jsdoc/require-returns": "error",
      "jsdoc/require-returns-description": "error",
      "jsdoc/check-param-names": ["error", { checkDestructured: false }],
    },
  },
  ...layerConfigs,
  {
    files: ["eslint.config.js", "eslint.layers.js"],
    ...tseslint.configs.disableTypeChecked,
  },
);
