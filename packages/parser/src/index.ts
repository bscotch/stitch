export type * from './analysis.types.ts';
export {
  GmlAnalyzer,
  type AnalyzeResult,
  type AnalyzerOptions,
  type IndexedReference,
  type AssetInfo,
  type ObjectVariableInfo,
  type ExtensionInfo,
  type ProjectInfo,
} from './analyzer.ts';
export { fileDiagnostics, type DiagnosticOptions } from './diagnostics.ts';
export {
  declare,
  parseFile,
  type FileDeclarations,
  type ParsedFile,
  type SourceFile,
  type SourceFileKind,
} from './file.ts';
export { NativeTable, parseTypeString } from './natives.ts';
export type {
  CallableItem,
  CallHierarchyCall,
  OutlineKind,
  OutlineNode,
} from './navigation.ts';
export {
  analyzeProject,
  listCodeDependencies,
  listSourceFiles,
  projectInfo,
  type AnalyzeProjectOptions,
} from './project.ts';
export {
  GmlQueries,
  type FindFunctionsOptions,
  type HoverInfo,
  type SemanticToken,
  type SemanticTokenModifier,
  type SemanticTokenType,
  type RenameCandidate,
  type TextEdit,
  type WorkspaceSymbol,
} from './queries.ts';
export * from './spec.ts';
export * from './specReference.ts';
export * from './symbols.ts';
export { ProjectTable, type ChangeSet, type FileProvides } from './table.ts';
export * from './types.ts';
