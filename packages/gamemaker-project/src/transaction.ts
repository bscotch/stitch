import { Yy, yypFolderSchema, type YyData, type Yyp } from '@bscotch/yy';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Asset, AssetKind } from './asset.ts';
import {
  folderPathToPosix,
  folderPathToYy,
  hash,
  key,
  listFilesRecursively,
  splitPath,
  toPosix,
} from './util.ts';

/** The `parent` field of an asset's yy file: its folder (or the project) */
export interface ParentRef {
  name: string;
  path: string;
}

/** @internal How a transaction talks to its project */
export interface TransactionHost {
  readonly dir: string;
  readonly yypPath: string;
  /** Read the yyp from disk, returning a private copy */
  readYypFresh(): Promise<Yyp>;
  /** Parse a yy file's text with the right schema for its kind */
  parseYy<K extends AssetKind>(text: string, kind: K): YyData<K>;
  /** Record a write made by the project itself, so the watcher can ignore it */
  recordSelfWrite(file: string, content: string | Buffer | null): void;
}

/** A replacement of a range of a text file */
export interface TextFileEdit {
  start: number;
  end: number;
  newText: string;
  /** If given, the text the range must currently hold */
  oldText?: string;
}

interface StagedYy {
  path: string;
  kind: AssetKind;
  data: unknown;
}

/**
 * A set of changes to a project, applied as one unit.
 *
 * Transactions run one at a time. Each one reads the yyp and any yy files
 * it changes *fresh from disk*, so changes made outside the project (by
 * GameMaker, git, etc.) are never overwritten with stale data.
 *
 * yy/yyp changes are staged and written on commit (yy files first, then the
 * yyp, so the yyp never lists an asset whose yy file doesn't exist yet).
 * Other files are written immediately.
 */
export class ProjectTransaction {
  /** A private copy of the yyp, only written on commit if it was used */
  protected _yyp?: Yyp;
  protected _usesYyp = false;
  protected readonly yys = new Map<string, StagedYy>();
  protected readonly staged = new Set<string>();
  protected readonly rollbacks: (() => Promise<unknown>)[] = [];
  protected readonly afterCommits: (() => Promise<unknown>)[] = [];
  /** Absolute paths of every file this transaction created, changed or deleted */
  readonly touched = new Set<string>();
  readonly host: TransactionHost;

  constructor(host: TransactionHost) {
    this.host = host;
  }

  /** The project's yyp, read fresh from disk. Changes are written on commit. */
  async yyp(): Promise<Yyp> {
    this._usesYyp = true;
    return (await this.peekYyp()) as Yyp;
  }

  /**
   * The project's yyp, for reading only: unlike {@link yyp}, this doesn't
   * cause it to be written on commit.
   */
  async peekYyp(): Promise<Readonly<Yyp>> {
    this._yyp ||= await this.host.readYypFresh();
    return this._yyp;
  }

  /** `true` if {@link yyp} was used, meaning the yyp may need to be written */
  get usesYyp(): boolean {
    return this._usesYyp;
  }

  /**
   * Ensure an asset-tree folder (and its parents) exist in the yyp,
   * returning the `parent` value for assets in it. An empty path means the
   * project root.
   */
  async ensureFolder(folder: string | string[]): Promise<ParentRef> {
    const parts = splitPath(folder);
    const yyp = await this.yyp();
    if (!parts.length) {
      return { name: yyp.name, path: path.basename(this.host.yypPath) };
    }
    let current = '';
    let name = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const folderPath = folderPathToYy(current);
      const existing = yyp.Folders.find(
        (f) => key(f.folderPath) === key(folderPath),
      );
      if (existing) {
        // Keep the existing casing
        current = folderPathToPosix(existing.folderPath);
        name = existing.name;
      } else {
        yyp.Folders.push(yypFolderSchema.parse({ folderPath, name: part }));
        name = part;
      }
    }
    return { name, path: folderPathToYy(current) };
  }

  /** An asset's yy data, read fresh from disk. Stage changes with {@link stageYy}. */
  async yy<K extends AssetKind>(asset: Asset<K>): Promise<YyData<K>> {
    return await this.yyAt(asset.yyPath, asset.kind);
  }

  /** The yy data at a path, read fresh from disk (or as already staged) */
  async yyAt<K extends AssetKind>(file: string, kind: K): Promise<YyData<K>> {
    const k = key(file);
    let entry = this.yys.get(k);
    if (!entry) {
      const text = await fs.readFile(file, 'utf8');
      entry = { path: file, kind, data: this.host.parseYy(text, kind) };
      this.yys.set(k, entry);
    }
    return entry.data as YyData<K>;
  }

  /** Stage yy data to be written on commit */
  stageYy<K extends AssetKind>(file: string, kind: K, data: YyData<K>): void {
    const k = key(file);
    this.yys.set(k, { path: file, kind, data });
    this.staged.add(k);
  }

  /** The staged yy files, in the order they were staged */
  get stagedYys(): StagedYy[] {
    return [...this.staged].map((k) => this.yys.get(k)!);
  }

  /** Write a file now (creating directories as needed) */
  async writeFile(file: string, content: string | Buffer): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    this.host.recordSelfWrite(file, content);
    this.touched.add(file);
  }

  /**
   * Replace ranges of a text file now. The original text is restored if the
   * transaction fails. Offsets are UTF-16 offsets into the file's text, as
   * read with `utf8` encoding (including any BOM). Throws if edits overlap,
   * are out of range, or if an edit's {@link TextFileEdit.oldText} doesn't
   * match the file (e.g. because it changed since the offsets were found).
   * @returns Whether the file changed
   */
  async editText(
    file: string,
    edits: readonly TextFileEdit[],
  ): Promise<boolean> {
    const original = await fs.readFile(file, 'utf8');
    const sorted = [...edits].sort((a, b) => b.start - a.start);
    let text = original;
    let limit = original.length;
    for (const edit of sorted) {
      if (edit.start < 0 || edit.end < edit.start || edit.end > limit) {
        throw new Error(
          `Edit ${edit.start}-${edit.end} of ${file} is out of range or overlaps another edit`,
        );
      }
      if (
        edit.oldText !== undefined &&
        original.slice(edit.start, edit.end) !== edit.oldText
      ) {
        throw new Error(
          `${file} has changed: expected "${edit.oldText}" at offset ${edit.start}`,
        );
      }
      text = text.slice(0, edit.start) + edit.newText + text.slice(edit.end);
      limit = edit.start;
    }
    if (text === original) return false;
    this.onRollback(async () => {
      await fs.writeFile(file, original);
      this.host.recordSelfWrite(file, original);
    });
    await this.writeFile(file, text);
    return true;
  }

  /** Copy a file now */
  async copyFile(from: string, to: string): Promise<void> {
    await this.writeFile(to, await fs.readFile(from));
  }

  /**
   * Copy a directory's files into a new directory now, optionally renaming
   * them. `rename` receives and returns POSIX paths relative to the
   * directories. The new directory is removed if the transaction fails.
   */
  async copyDir(
    from: string,
    to: string,
    rename: (relative: string) => string = (r) => r,
  ): Promise<void> {
    this.onRollback(() => fs.rm(to, { recursive: true, force: true }));
    for (const file of await listFilesRecursively(from)) {
      const relative = rename(toPosix(path.relative(from, file)));
      await this.copyFile(file, path.join(to, relative));
    }
  }

  /** Rename (move) a file or directory now. Undone if the transaction fails. */
  async rename(from: string, to: string): Promise<void> {
    const files = await listFilesRecursively(from);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
    this.onRollback(() => fs.rename(to, from));
    for (const file of files) {
      const moved = path.join(to, path.relative(from, file));
      this.host.recordSelfWrite(file, null);
      this.host.recordSelfWrite(moved, await fs.readFile(moved));
      this.touched.add(file);
      this.touched.add(moved);
    }
    if (!files.length) {
      this.touched.add(from);
      this.touched.add(to);
    }
  }

  /** Delete a file or directory, after a successful commit */
  deleteOnCommit(target: string): void {
    this.afterCommits.push(async () => {
      for (const file of await listFilesRecursively(target)) {
        this.host.recordSelfWrite(file, null);
        this.touched.add(file);
      }
      this.host.recordSelfWrite(target, null);
      this.touched.add(target);
      await fs.rm(target, { recursive: true, force: true, maxRetries: 5 });
    });
  }

  /** Register an action to undo a change if the transaction fails */
  onRollback(undo: () => Promise<unknown>): void {
    this.rollbacks.push(undo);
  }

  /** @internal Write staged changes. Called by the project. */
  async commit(): Promise<{ errors: unknown[] }> {
    // Yy files always need the yyp as a reference, since its IDE version
    // determines which format upgrades to apply (e.g. "v1" tags), even
    // if this transaction doesn't otherwise touch the yyp.
    const format = this.stagedYys.length
      ? ((await this.peekYyp()) as Yyp)
      : undefined;
    for (const { path: file, kind, data } of this.stagedYys) {
      if (await writeIfChanged(file, Yy.stringify(data, kind, format))) {
        this.touched.add(file);
      }
    }
    if (this._usesYyp && this._yyp) {
      const text = Yy.stringify(this._yyp, 'project');
      if (await writeIfChanged(this.host.yypPath, text)) {
        this.touched.add(this.host.yypPath);
      }
    }
    const errors: unknown[] = [];
    for (const action of this.afterCommits) {
      try {
        await action();
      } catch (err) {
        errors.push(err);
      }
    }
    return { errors };
  }

  /** @internal Undo what can be undone. Called by the project. */
  async rollback(): Promise<{ errors: unknown[] }> {
    const errors: unknown[] = [];
    for (const undo of [...this.rollbacks].reverse()) {
      try {
        await undo();
      } catch (err) {
        errors.push(err);
      }
    }
    return { errors };
  }
}

async function writeIfChanged(file: string, text: string): Promise<boolean> {
  try {
    if ((await fs.readFile(file, 'utf8')) === text) return false;
  } catch {
    // Doesn't exist yet
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return true;
}

/** @internal */
export function contentHash(content: string | Buffer | null): string | null {
  return content === null ? null : hash(content);
}
