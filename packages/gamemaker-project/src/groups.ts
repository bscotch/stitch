import {
  findGroupAssignment,
  type GroupKind,
  type StitchConfig,
} from '@bscotch/stitch-config';
import type { Yyp } from '@bscotch/yy';
import type { Asset, AssetKind } from './asset.ts';
import { folderPathToPosix } from './util.ts';

export interface GroupMismatch {
  asset: Asset;
  kind: GroupKind;
  /** The folder of the config's assignment that applies to the asset */
  folder: string;
  /** The name of the asset's current group */
  current: string | undefined;
  /** The name of the group the asset should be in, per the config */
  expected: string;
}

export interface ApplyGroupAssignmentsOptions {
  /** Default: all kinds */
  kinds?: readonly GroupKind[];
  /** Only update these assets. Default: all sprites and sounds */
  assets?: Iterable<Asset>;
  /**
   * Which of the config's groups to create, if they don't exist: only those
   * `needed` by the assets being updated (default), or `all` of them.
   */
  createGroups?: 'needed' | 'all';
}

export interface ApplyGroupAssignmentsResult {
  changed: Asset[];
  /** Assets that could not be updated */
  failed: { asset: Asset; error: Error }[];
}

/** The kind of group that a kind of asset belongs to, if any */
export function groupKindOf(kind: AssetKind): GroupKind | undefined {
  if (kind === 'sprites') return 'texture';
  if (kind === 'sounds') return 'audio';
  return undefined;
}

export function listGroupNames(yyp: Yyp, kind: GroupKind): string[] {
  const groups = kind === 'texture' ? yyp.TextureGroups : yyp.AudioGroups;
  return groups.map((g) => g.name);
}

/** @internal The yy data for an asset's folder and group */
export interface GroupedYy {
  parent?: { name: string; path: string };
  textureGroupId?: { name: string; path: string };
  audioGroupId?: { name: string; path: string };
}

/**
 * @internal The config's group assignment for an asset (given its yy data),
 * if any
 */
export function findAssignmentForYy(
  kind: GroupKind,
  yy: GroupedYy,
  config: StitchConfig,
) {
  const parent = yy.parent?.path;
  // (Assets at the root have the project as their parent)
  if (!parent || parent.toLowerCase().endsWith('.yyp')) return undefined;
  return findGroupAssignment(kind, folderPathToPosix(parent), config);
}

/** @internal */
export function setGroup(kind: GroupKind, yy: GroupedYy, name: string) {
  yy[`${kind}GroupId`] = { name, path: `${kind}groups/${name}` };
}
