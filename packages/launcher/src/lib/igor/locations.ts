/**
 * Finding the project files that the errors in Igor's output are in.
 */
import type { Asset, GameMakerProject } from '@bscotch/gamemaker-project';
import {
  parseLogReference,
  splitAssetName,
  type IgorCodeLocation,
} from './logs.ts';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface ResolvedLocation {
  /** Project-relative, with `/` separators */
  file: string;
  /** 1-based */
  line?: number;
}

/**
 * Finds the files and lines of compiled code names (e.g.
 * `gml_Object_o_player_Step_0`) in a project. Reads each file at most once.
 */
export class IgorLocationResolver {
  protected readonly texts = new Map<string, Promise<string | undefined>>();
  protected functionFiles: Promise<Map<string, string>> | undefined;

  readonly project: GameMakerProject;

  constructor(project: GameMakerProject) {
    this.project = project;
  }

  /** The project file (and line) a location in Igor's output refers to */
  async resolve(
    location: Partial<IgorCodeLocation>,
  ): Promise<ResolvedLocation | undefined> {
    if (!location.frame) return undefined;
    const file = await this.fileOf(location.frame);
    if (!file) return undefined;
    const line = location.line
      ? await this.correctLine(file, location.line, location.source)
      : undefined;
    return {
      file: path.relative(this.project.dir, file).split(path.sep).join('/'),
      line,
    };
  }

  /** `file:line`, or the frame's name if it can't be found */
  async describe(location: Partial<IgorCodeLocation>): Promise<string> {
    const resolved = await this.resolve(location);
    if (resolved) {
      return resolved.line
        ? `${resolved.file}:${resolved.line}`
        : resolved.file;
    }
    const line = location.line ? ` (line ${location.line})` : '';
    return `${location.frame ?? 'unknown'}${line}`;
  }

  /** The absolute path of the GML file compiled code comes from */
  protected async fileOf(frame: string): Promise<string | undefined> {
    const ref = parseLogReference(frame);
    if (ref.kind === 'Script' || ref.kind === 'GlobalScript') {
      const asset = this.project.getAsset(ref.name);
      if (asset?.isKind('scripts')) return asset.gmlFiles[0];
      if (!ref.isScriptAsset) {
        return (await this.findFunctionFiles()).get(ref.name);
      }
      return undefined;
    }
    for (const [name, rest] of splitAssetName(ref.name)) {
      const asset = this.project.getAsset(name);
      if (!asset) continue;
      const file = this.assetFile(asset, rest);
      if (file) return file;
    }
    return undefined;
  }

  protected assetFile(asset: Asset, rest: string): string | undefined {
    if (asset.isKind('objects')) return asset.getEventFile(rest);
    if (asset.isKind('rooms') && rest === 'Create') {
      return asset.roomCreationCodeFile;
    }
    return asset.gmlFiles.length === 1 ? asset.gmlFiles[0] : undefined;
  }

  /** Where each global function is declared */
  protected findFunctionFiles(): Promise<Map<string, string>> {
    this.functionFiles ??= (async () => {
      const found = new Map<string, string>();
      const pattern = /^\s*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm;
      for (const asset of this.project.listAssets()) {
        if (!asset.isKind('scripts')) continue;
        for (const file of asset.gmlFiles) {
          const text = await this.textOf(file);
          for (const match of text?.matchAll(pattern) ?? []) {
            if (!found.has(match[1])) found.set(match[1], file);
          }
        }
      }
      return found;
    })();
    return this.functionFiles;
  }

  /**
   * GameMaker's line numbers can be off (e.g. in anonymous functions in
   * events). If the log includes the line of code and it isn't on the
   * reported line, use the nearest line that has it.
   */
  protected async correctLine(
    file: string,
    line: number,
    source: string | undefined,
  ): Promise<number> {
    if (!source) return line;
    const lines = (await this.textOf(file))?.split(/\r?\n/);
    if (!lines) return line;
    const wanted = source.trim();
    if (lines[line - 1]?.trim() === wanted) return line;
    let best: number | undefined;
    lines.forEach((text, i) => {
      if (text.trim() !== wanted) return;
      if (
        best === undefined ||
        Math.abs(i + 1 - line) < Math.abs(best - line)
      ) {
        best = i + 1;
      }
    });
    return best ?? line;
  }

  protected textOf(file: string): Promise<string | undefined> {
    let text = this.texts.get(file);
    if (!text) {
      text = fs.readFile(file, 'utf8').catch(() => undefined);
      this.texts.set(file, text);
    }
    return text;
  }
}
