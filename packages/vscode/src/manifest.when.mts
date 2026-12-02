// See https://code.visualstudio.com/api/references/when-clause-contexts

const assetTreeFocused = 'view == bscotch-stitch-resources';
const spriteSourceTreeFocused = 'view == bscotch-stitch-sprite-sources';
const includedFileTreeFocused = 'view == bscotch-stitch-files';
const textureGroupsTreeFocused = 'view == bscotch-stitch-texture-groups';
const audioGroupsTreeFocused = 'view == bscotch-stitch-audio-groups';
const hasProjects = 'stitch.projectCount > 0';
const hasOneProject = 'stitch.projectCount == 1';
const viewItemIsProject = 'viewItem == project';
const resourceIsGml = 'resourceExtname == .gml';
const runnerViewFocused = 'view == bscotch-stitch-igor';

export const when = {
  onWindows: 'isWindows',
  assetTreeFocused,
  spriteSourceTreeFocused,
  includedFileTreeFocused,
  textureGroupsTreeFocused,
  audioGroupsTreeFocused,
  hasTextureGroupMismatches: 'stitch.groups.textureMismatches',
  hasAudioGroupMismatches: 'stitch.groups.audioMismatches',
  inspectorFocused: 'view == bscotch-stitch-inspector',
  editorFocused: 'editorFocus',
  hasProjects,
  runnerViewFocused,
  runningInTerminal: 'config.stitch.run.inTerminal',
  hasOneProject,
  assetTreeFocusedAndHasOneProject: `${assetTreeFocused} && ${hasOneProject}`,
  assetTreeFocusedAndHasProjects: `${assetTreeFocused} && ${hasProjects}`,
  isInlineProject: `${assetTreeFocused} && ${hasProjects} && ${viewItemIsProject}`,
  resourceIsGml,
  viewItemIsFilter: 'viewItem =~ /^tree-filter-(enabled|disabled)/',
  viewItemIsFilterGroup: 'viewItem == tree-filter-group',
  viewItemIsFilterEnabled: 'viewItem == tree-filter-enabled',
  viewItemIsFilterDisabled: 'viewItem == tree-filter-disabled',
  viewItemIsProject,
  viewItemIsFolder: 'viewItem == folder',
  viewItemIsAsset: 'viewItem =~ /^asset-/',
  viewItemIsObject: 'viewItem == asset-objects',
  viewItemIsRoom: 'viewItem == asset-rooms',
  viewItemIsRoomInstance: 'viewItem == room-instance',
  viewItemIsSprite: 'viewItem == asset-sprites',
  viewItemIsSound: 'viewItem == asset-sounds',
  viewItemIsSpriteFrame: 'viewItem == sprite-frame',
  /** Deletable things in the asset tree, besides assets */
  viewItemIsDeletable:
    'viewItem =~ /^(folder|code|room-instance|sprite-frame|tree-filter-(enabled|disabled))$/',
  viewItemIsCode: 'viewItem == code',
  viewItemIsIncludedFileFolder: 'viewItem == datafiles-folder',
  viewItemIsIncludedFile: 'viewItem == datafiles-file',
  viewItemIsGroupFolder: 'viewItem == group-folder',
  viewItemIsGroupFolderOrAsset: 'viewItem =~ /^group-(folder|asset)$/',
  viewItemIsInspectorEvents: 'viewItem == inspector-object-events',
  viewItemIsInspectorParents: 'viewItem == inspector-object-parents',
  viewItemIsInspectorSprite: 'viewItem == inspector-object-sprites',
  viewItemIsSpriteSource: 'viewItem =~ /^sprite-source(-(un)?watched)?$/',
  viewItemIsSpriteSourceStage: 'viewItem =~ /^sprite-source-stage-/',
  viewItemIsSpriteSourceWatched: 'viewItem == sprite-source-watched',
  viewItemIsSpriteSourceUnwatched: 'viewItem == sprite-source-unwatched',
  viewItemIsSpriteSourceRecentImports: `viewItem == sprites && ${spriteSourceTreeFocused}`,
} as const;
