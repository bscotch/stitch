/**
 * Commands for finding functions by the types they take and return, using
 * the language server's `stitch/findFunctions` request.
 */
import {
  findFunctionsRequest,
  type FindFunctionsParams,
  type FunctionInfo,
} from '@bscotch/gml-language-server/protocol';
import { splitUnionText } from '@bscotch/gml-parser';
import vscode from 'vscode';
import type { StitchWorkspace } from './extension.workspace.mjs';
import { copyToClipboard } from './lib.mjs';
import { logger } from './log.mjs';

type Direction = 'takes' | 'returns';

const uninformative = new Set(['any', 'unknown', 'mixed', 'undefined']);

/**
 * The type patterns in a type's union, without type arguments, e.g.
 * `Array<Real>|Undefined` → `Array`.
 */
function patternsOf(type: string | undefined): string[] {
  if (!type) return [];
  const patterns = splitUnionText(type)
    .map((t) => t.replace(/<.*$/s, ''))
    .filter((t) => !uninformative.has(t.toLowerCase()));
  return [...new Set(patterns)];
}

/** The type of the symbol at the cursor, as patterns */
async function patternsAtCursor(workspace: StitchWorkspace) {
  const symbol = await workspace.getSymbolAtCursor();
  if (!symbol) return [];
  // For functions, what they return is what you'd pass along
  return patternsOf(symbol.returns ?? symbol.type);
}

async function choosePattern(
  patterns: string[],
  direction: Direction,
): Promise<string | undefined> {
  if (patterns.length <= 1) return patterns[0];
  return await vscode.window.showQuickPick(patterns, {
    title: `Find functions that ${direction === 'takes' ? 'take' : 'return'} which type?`,
  });
}

async function showFunctions(
  workspace: StitchWorkspace,
  params: FindFunctionsParams,
  title: string,
) {
  const client = workspace.getActiveProject()?.client;
  if (!client) {
    void vscode.window.showWarningMessage(
      'Finding functions needs a loaded GameMaker project.',
    );
    return;
  }
  let found: FunctionInfo[];
  try {
    found = await client.sendRequest<FunctionInfo[]>(findFunctionsRequest, {
      includeNative: true,
      ...params,
    });
  } catch (err) {
    logger.warn('Could not find functions', err);
    return;
  }
  if (!found.length) {
    void vscode.window.showInformationMessage(`No ${title.toLowerCase()}.`);
    return;
  }
  const items = found.map((fn) => ({
    label: fn.signature,
    description: fn.location
      ? vscode.workspace.asRelativePath(vscode.Uri.parse(fn.location.uri))
      : 'built-in',
    detail: [fn.deprecated ? '(Deprecated)' : '', fn.summary ?? '']
      .filter(Boolean)
      .join(' '),
    fn,
  }));
  const chosen = await vscode.window.showQuickPick(items, {
    title: `${title} (${found.length})`,
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!chosen) return;
  const { fn } = chosen;
  if (fn.location) {
    const { start, end } = fn.location.range;
    await vscode.window.showTextDocument(vscode.Uri.parse(fn.location.uri), {
      selection: new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character,
      ),
    });
    return;
  }
  // Built-ins have no location: insert the name where the cursor is
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.languageId === 'gml') {
    await editor.edit((edit) => {
      for (const selection of editor.selections) {
        edit.replace(selection, fn.name);
      }
    });
  } else {
    copyToClipboard(fn.name);
    void vscode.window.showInformationMessage(`Copied "${fn.name}"`);
  }
}

function titleFor(direction: Direction, pattern: string) {
  return `Functions that ${direction === 'takes' ? 'take' : 'return'} ${pattern}`;
}

/** Find functions that take or return the type of the symbol at the cursor */
export function createFindFunctionsAtCursorCallback(
  workspace: StitchWorkspace,
  direction: Direction,
) {
  return async () => {
    const pattern = await choosePattern(
      await patternsAtCursor(workspace),
      direction,
    );
    if (!pattern) {
      void vscode.window.showInformationMessage(
        'There is no typed symbol at the cursor.',
      );
      return;
    }
    await showFunctions(
      workspace,
      direction === 'takes' ? { takes: [pattern] } : { returns: pattern },
      titleFor(direction, pattern),
    );
  };
}

/** Ask for a type, then find functions that take or return it */
export function createFindFunctionsByTypeCallback(workspace: StitchWorkspace) {
  return async () => {
    const direction = await vscode.window.showQuickPick(
      [
        { label: 'Functions that take a type', direction: 'takes' as const },
        {
          label: 'Functions that return a type',
          direction: 'returns' as const,
        },
      ],
      { title: 'Find functions by type' },
    );
    if (!direction) return;
    const suggested = (await patternsAtCursor(workspace))[0];
    const pattern = (
      await vscode.window.showInputBox({
        title: titleFor(direction.direction, '…'),
        prompt:
          'A type, e.g. Array, Asset.GMSprite or Struct.Inventory. `*` matches anything (e.g. Id.Ds*).',
        value: suggested,
      })
    )?.trim();
    if (!pattern) return;
    await showFunctions(
      workspace,
      direction.direction === 'takes'
        ? { takes: [pattern] }
        : { returns: pattern },
      titleFor(direction.direction, pattern),
    );
  };
}
