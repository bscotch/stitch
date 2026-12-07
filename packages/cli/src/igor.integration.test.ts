/**
 * `stitch build` and `stitch run` with a real GameMaker runtime. Opt-in:
 * set `STITCH_CLI_IGOR_TEMPLATE` to the `.yyp` of any project saved by a
 * recent GameMaker (only its project settings and options are copied), on a
 * machine with that GameMaker's runtime installed (and, on Linux, the tools
 * `stitch run` needs).
 */
import { GameMakerProject } from '@bscotch/gamemaker-project';
import { Yy, yypSchema } from '@bscotch/yy';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { stitch } from './test.lib.ts';

const template = process.env.STITCH_CLI_IGOR_TEMPLATE;
const skip = template ? false : 'Set STITCH_CLI_IGOR_TEMPLATE to run';
const timeout = 300_000;

/** A new project with one room containing `o_init`, like a blank project */
async function createProject(parent: string, yypTemplate: string) {
  const name = 'igor_test';
  let yyp = await Yy.read(yypTemplate, 'project');
  yyp.IncludedFiles = [];
  yyp.resources = [];
  yyp.LibraryEmitters = [];
  yyp.Folders = [];
  yyp.configs.children = [];
  // @ts-expect-error The writer fills in the rest
  yyp.AudioGroups = [{ name: 'audiogroup_default' }];
  // @ts-expect-error The writer fills in the rest
  yyp.TextureGroups = [{ name: 'default' }];
  yyp.RoomOrderNodes = [];
  yyp.name = name;
  if (yyp['%Name']) yyp['%Name'] = name;
  yyp = yypSchema.parse(yyp);
  const dir = path.join(parent, name);
  await fs.mkdir(dir, { recursive: true });
  const yypPath = path.join(dir, `${name}.yyp`);
  await Yy.write(yypPath, yyp, 'project');
  await fs.cp(
    path.join(path.dirname(yypTemplate), 'options'),
    path.join(dir, 'options'),
    { recursive: true },
  );
  const project = await GameMakerProject.open(yypPath);
  const obj = await project.createObject('Init/o_init');
  const room = await project.createRoom('Init/rm_init');
  await project.addRoomInstance(room, obj);
  return dir;
}

describe('Building and running with Igor', { skip, timeout }, function () {
  let parent: string;
  let dir: string;
  const write = (file: string, code: string) =>
    fs.writeFile(path.join(dir, file), code);

  before(async function () {
    parent = await fs.mkdtemp(path.join(os.tmpdir(), 'stitch-igor-'));
    dir = await createProject(parent, path.resolve(template!));
    const created = await stitch(dir, 'create', 'script', 'Lib/scr_lib');
    assert.equal(created.code, 0, created.stderr);
  });

  after(async function () {
    if (parent) await fs.rm(parent, { recursive: true, force: true });
  });

  it('reports compile errors', { timeout }, async function () {
    await write('objects/o_init/Create_0.gml', '// 1\nvar a = (;\n');
    const run = await stitch(dir, 'build', '--json');
    assert.equal(run.code, 1, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.ok(report.compileErrors.length);
    assert.equal(
      report.compileErrors[0].location,
      'objects/o_init/Create_0.gml:2',
    );
  });

  it('builds', { timeout }, async function () {
    await write('objects/o_init/Create_0.gml', 'game_end();\n');
    const run = await stitch(dir, 'build');
    assert.equal(run.code, 0, run.stdout + run.stderr);
  });

  it('runs games until they end', { timeout }, async function () {
    await write(
      'objects/o_init/Create_0.gml',
      'show_debug_message("hello from the game");\ngame_end();\n',
    );
    const run = await stitch(dir, 'run');
    assert.equal(run.code, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /hello from the game/);
    assert.match(run.stdout, /exited with code 0/);
  });

  it('reports runtime errors and their stacks', { timeout }, async function () {
    await write(
      'scripts/scr_lib/scr_lib.gml',
      'function scr_crash(value) {\n\tvar s = "text";\n\treturn s + value;\n}\n',
    );
    await write('objects/o_init/Create_0.gml', '// 1\nscr_crash(1);\n');
    const run = await stitch(dir, 'run', '--quiet', '--json');
    assert.equal(run.code, 1, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.runtimeErrors.length, 1);
    assert.deepEqual(
      report.runtimeErrors[0].stack.map(
        (f: { location: string }) => f.location,
      ),
      ['scripts/scr_lib/scr_lib.gml:3', 'objects/o_init/Create_0.gml:2'],
    );
  });

  it('stops games after a timeout', { timeout }, async function () {
    await write('objects/o_init/Create_0.gml', '// Runs forever\n');
    const run = await stitch(dir, 'run', '--timeout', '3', '--json');
    assert.equal(run.code, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).timedOut, true);
  });
});
