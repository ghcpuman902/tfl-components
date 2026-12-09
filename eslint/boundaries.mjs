const registryMessage =
  "registry/ files may only import files the registry ships, including registry/, lib/tfl, components/ui and lib/utils. Fix: ship the shared code with the registry item or pass it as a prop."
const serverMessage =
  "Server-only modules belong in server code: app/ server components and route handlers, or a \"use server\" action such as lib/tfl/actions.ts. Fix: move the server work there and pass the result to client code, or call it through a Server Action."

const registryRestrictions = [
  {
    regex: "^(?:@/|(?:\\.\\./)+)(?:app|lib/dev)(?:/|$)",
    message: registryMessage,
  },
]
const serverRestrictions = [
  {
    regex: "^(?:node:|server-only$|redis(?:/|$)|(?:fs|path|crypto|child_process)(?:/|$))",
    message: serverMessage,
  },
  {
    regex: "^(?:@/|(?:\\.\\./)+)lib/(?:redis(?:\\.[^/]+)?|dev(?:/.*)?|landing/(?:font-metrics|tagline-gate)(?:\\.[^/]+)?|tfl/homepage-live/fixture(?:\\.[^/]+)?)$",
    message: serverMessage,
  },
]

// Anywhere else, a file is client code when it starts with "use client".
// ESLint cannot match that by path, so this selector reads the directive.
const SERVER_ONLY_SOURCE =
  "/^(?:node:|server-only$|redis(?:\\/|$)|(?:fs|path|crypto|child_process)(?:\\/|$)|@\\/lib\\/redis$)/"
const clientDirectiveBoundary = {
  files: ["app/**/*.{js,jsx,ts,tsx,mjs}", "lib/**/*.{js,jsx,ts,tsx,mjs}"],
  rules: {
    "no-restricted-syntax": [
      "error",
      {
        selector: `Program:has(> ExpressionStatement[directive="use client"]) ImportDeclaration[source.value=${SERVER_ONLY_SOURCE}]`,
        message: serverMessage,
      },
    ],
  },
}

// These folders contain client code by convention. Server Actions may still
// be imported by clients; only server-only dependencies are restricted here.
export const boundaries = [
  {
    files: ["components/**/*.{js,jsx,ts,tsx,mjs}", "hooks/**/*.{js,jsx,ts,tsx,mjs}"],
    rules: { "no-restricted-imports": ["error", { patterns: serverRestrictions }] },
  },
  {
    files: ["registry/**/*.{js,jsx,ts,tsx,mjs}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [...registryRestrictions, ...serverRestrictions] }],
    },
  },
  clientDirectiveBoundary,
]
