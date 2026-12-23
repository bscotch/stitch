/**
 * @file Public API of `@bscotch/stitch-launcher`: manage cached GameMaker
 * IDE versions, find installed runtimes, open projects, and build and run
 * projects with Igor.
 */
export {
  isLauncherError,
  LauncherError,
  type LauncherErrorCode,
  type LauncherErrorData,
  type UnpackerErrorData,
} from './lib/errors.ts';
export { getReleasesFeed, normalizeVersion } from './lib/feed.ts';
export {
  findGmlSpecs,
  findSpecFiles,
  type FindGmlSpecsOptions,
  type FoundGmlSpecs,
} from './lib/gmlSpecs.ts';
export {
  findIde,
  getIdeCacheInfo,
  listAvailableIdes,
  pruneIdeCache,
  type CachedIde,
  type CachedIdeWithSize,
} from './lib/ideCache.ts';
export {
  buildIgorCommand,
  defaultIgorTarget,
  formatShellCommand,
  igorArtifactExtension,
  type IgorCommand,
  type IgorCompiler,
  type IgorShell,
  type ResolvedIgorOptions,
} from './lib/igor/command.ts';
export {
  getIgorCacheInfo,
  igorCacheKey,
  pruneIgorCache,
  type IgorCacheEntry,
  type IgorCacheMeta,
} from './lib/igor/cache.ts';
export * from './lib/igor/cliTypes.ts';
export {
  IgorLocationResolver,
  type ResolvedLocation,
} from './lib/igor/locations.ts';
export {
  findProjectRuntime,
  projectYypPath,
  type IgorProject,
} from './lib/igor/projectRuntime.ts';
export {
  describeIgorHookError,
  formatIgorRunReport,
  summarizeIgorRun,
  type IgorRunReport,
  type LocatedCodeLocation,
  type SummarizeIgorRunOptions,
} from './lib/igor/report.ts';
export {
  igorCompilers,
  igorRunOptionSpecs,
  parseIgorRunOptions,
  type IgorRunOptionName,
  type IgorRunOptionSpec,
  type ParsedIgorRunOptions,
} from './lib/igor/runOptions.ts';
export {
  prepareIgorCommand,
  runIgor,
  stopIgorRunner,
  type IgorOptions,
  type IgorResult,
  type PreparedIgorCommand,
  type RunIgorOptions,
} from './lib/igor/run.ts';
export {
  IgorOutputParser,
  LineSplitter,
  parseIgorOutput,
  parseLogReference,
  splitAssetName,
  type IgorCodeLocation,
  type IgorCompileError,
  type IgorHookError,
  type IgorOutputSummary,
  type IgorRuntimeError,
  type LineSplitterOptions,
  type LogReference,
} from './lib/igor/logs.ts';
export {
  checkPrerequisites,
  getInstallerPath,
  installIde,
  type InstallIdeOptions,
  type InstallProgress,
  type Prerequisites,
} from './lib/install.ts';
export {
  listPaths,
  type GameMakerPath,
  type GameMakerPathId,
} from './lib/listPaths.ts';
export {
  openProject,
  readProjectIdeVersion,
  type OpenProjectOptions,
  type RunningIde,
} from './lib/openProject.ts';
export {
  resolveOptions,
  type AnyLauncherOptions,
  type LauncherLogger,
  type LauncherConfig,
  type LauncherOptions,
  type ResolvedOptions,
} from './lib/options.ts';
export {
  channelForProgramDirName,
  channelsForProgramDirName,
  computeGameMakerDirs,
  knownProgramDirNames,
  programDirNameForChannel,
  type GameMakerDirs,
} from './lib/paths.ts';
export {
  getPlatformLayer,
  type OsName,
  type PlatformEnv,
} from './lib/platform/index.ts';
export {
  findRuntime,
  listInstalledRuntimes,
  type InstalledRuntime,
  type RuntimeModule,
} from './lib/runtimes.ts';
export {
  findSevenZip,
  sevenZipDownloadUrl,
  type SevenZipInfo,
} from './lib/sevenZip.ts';
export { findUnpacker, type InstallerUnpacker } from './lib/unpacker.ts';
export { restoreUpdatePrompts } from './lib/updatePrompt.ts';
export {
  getIdeVersionDetails,
  type IdeVersionDetails,
} from './lib/versions.ts';
export {
  assertSystemRequirements,
  buildInstallScript,
  checkSystemRequirements,
  igorRequirementGroups,
  linuxRequirements,
  type RequirementDefinition,
  type RequirementGroup,
  type RequirementProbe,
  type SystemRequirement,
  type SystemRequirementsReport,
  writeInstallScript,
} from './lib/requirements.ts';
