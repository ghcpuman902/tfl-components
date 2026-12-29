#!/usr/bin/env node
/**
 * Re-check the import boundary rules on every lint run. ESLint's cache does not
 * track the files a boundary rule reads, so a cached run can miss a violation
 * caused by a change in an imported file.
 * Boundary checks do not honour eslint-disable comments.
 */
import { createBoundaryChecker } from "../eslint/boundaries.mjs"

const violations = createBoundaryChecker().boundaryViolations()
if (violations.length > 0) {
  for (const { file, line, column, message } of violations) {
    console.error(`${file}:${line}:${column}  ${message}`)
  }
  console.error(`\nBoundary check failed (${violations.length} problem(s)).`)
  process.exit(1)
}
