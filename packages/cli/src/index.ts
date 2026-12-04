/**
 * @file The programmatic API behind the `stitch` command.
 */
export {
  checkProject,
  type CheckOptions,
  type CheckResult,
  type CheckSummary,
} from './commands/check.ts';
export {
  findProject,
  findProjectSpecs,
  loadSpecs,
  specPathsEnvVar,
  type LoadedSpecs,
} from './context.ts';
export { renderReference, type ExportOptions } from './referenceExport.ts';
