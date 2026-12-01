import { pathy, type Pathy } from '@bscotch/pathy';
import { Yy } from '@bscotch/yy';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { SpriteDestSource } from './SpriteDest.schemas.ts';
import { deleteSpriteSourceFiles } from './SpriteDest.sources.ts';
import { SpriteDest } from './SpriteDest.ts';
import type { SpriteSourceConfig } from './SpriteSource.schemas.ts';

const samples = pathy('samples');

describe('Finding and deleting the sources of sprites', function () {
  let tmp: Pathy;
  let yyp: Pathy;

  beforeEach(function () {
    tmp = pathy(
      fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), 'sprite-sources-')),
      ),
    );
    yyp = tmp.join('project/project.yyp');
    fs.cpSync(samples.join('project').absolute, yyp.up().absolute, {
      recursive: true,
    });
  });
  afterEach(function () {
    fs.rmSync(tmp.absolute, { recursive: true, force: true });
  });

  const at = (relative: string) => tmp.join(relative).absolute;
  const exists = (relative: string) => fs.existsSync(at(relative));
  const addSprite = (dir: string, sample = 'sprite') =>
    fs.cpSync(samples.join(sample).absolute, at(dir), { recursive: true });
  function addFile(file: string, content = '') {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), content);
  }
  const configureImports = (...sources: SpriteDestSource[]) =>
    addFile(
      'project/sprites/.stitch/sprites.import.json',
      JSON.stringify({ sources }),
    );
  const configureSource = (dir: string, config: SpriteSourceConfig) =>
    addFile(`${dir}/.stitch/sprites.source.json`, JSON.stringify(config));
  const find = (...names: string[]) => SpriteDest.findSources(yyp, names);
  const dirsOf = (found: { dir: string }[]) =>
    found.map((m) => tmp.relativeTo(pathy(m.dir))).sort();
  const snapshot = () =>
    (fs.readdirSync(tmp.absolute, { recursive: true }) as string[]).sort();

  it('finds sources by the name they are imported with', async function () {
    configureImports({ source: '../a', prefix: 'sp_' });
    addSprite('a/x/My-Sprite');
    addSprite('a/My-Sprite-2');
    addSprite('b/My-Sprite');
    const before = snapshot();
    const { matches, skipped, issues } = await find('sp_my_sprite', 'other');
    assert.deepEqual(dirsOf(matches), ['a/x/My-Sprite']);
    assert.equal(matches[0].spriteName, 'sp_my_sprite');
    assert.equal(matches[0].files.length, 3);
    assert.ok(matches[0].isWholeFolder);
    assert.deepEqual([skipped, issues], [[], []]);
    assert.deepEqual((await find('my_sprite')).matches, []);
    assert.deepEqual(snapshot(), before, 'Nothing changes on disk');
  });

  it('finds nothing without configured or existing sources', async function () {
    assert.deepEqual((await find('a')).matches, []);
    configureImports({ source: '../missing' });
    const { matches, issues } = await find('a');
    assert.deepEqual([matches, issues], [[], []]);
  });

  it('finds every source with the same name', async function () {
    configureImports(
      { source: '../a' },
      { source: '../b' },
      { source: '../a/x' },
    );
    for (const dir of ['a/hero', 'a/x/hero', 'b/hero']) addSprite(dir);
    assert.deepEqual(dirsOf((await find('hero')).matches), [
      'a/hero',
      'a/x/hero',
      'b/hero',
    ]);
  });

  it('leaves out ignored sources and folders without images', async function () {
    configureImports({ source: '../a', ignore: ['^dest-ignored/'] });
    configureSource('a', { ignore: ['^source-ignored/'] });
    addSprite('a/dest-ignored/hero');
    addSprite('a/source-ignored/hero');
    addFile('a/none/hero/hero.psd');
    const { matches, skipped } = await find('hero');
    assert.deepEqual([matches, skipped], [[], []]);
  });

  it('leaves staging, collaborator and project folders alone', async function () {
    configureImports(
      { source: '../a', collaboratorSources: ['../a/them', '../c'] },
      { source: '../project' },
    );
    configureSource('a', {
      // (Absolute, and with the wrong case)
      staging: [
        { dir: 'staging', transforms: [{}] },
        { dir: at('A/Staging2'), transforms: [] },
      ],
    });
    for (const dir of [
      'a/staging/hero',
      'a/staging2/x/hero',
      'a/them/hero',
      'c/hero',
      'project/sprites/hero',
      'a/hero',
      'a/staging-not/hero',
    ]) {
      addSprite(dir);
    }
    const { matches, skipped } = await find('hero');
    assert.deepEqual(dirsOf(matches), ['a/hero', 'a/staging-not/hero']);
    assert.deepEqual(dirsOf(skipped), [
      'a/staging/hero',
      'a/staging2/x/hero',
      'a/them/hero',
      'project/sprites/hero',
    ]);
    assert.ok(exists('a/staging/hero/subimage-1.png'));
  });

  it('leaves sources alone if their config is invalid', async function () {
    configureImports({ source: '../a' }, { source: '../a/b' });
    addFile('a/b/.stitch/sprites.source.json', '{"staging": 1}');
    addSprite('a/hero');
    addSprite('a/b/hero');
    const { matches, skipped, issues } = await find('hero');
    assert.deepEqual(dirsOf(matches), ['a/hero']);
    assert.deepEqual(dirsOf(skipped), ['a/b/hero']);
    assert.equal(issues.length, 1);
  });

  it('skips invalid sprites', async function () {
    configureImports({ source: '../a' });
    addSprite('a/hero', 'invalid-sprite');
    const { matches, skipped } = await find('hero');
    assert.deepEqual(matches, []);
    assert.deepEqual(dirsOf(skipped), ['a/hero']);
  });

  it('only deletes what is imported', async function () {
    configureImports({ source: '../a' });
    addSprite('a/x/hero');
    addSprite('a/x/hero/arm');
    addFile('a/x/hero/hero.psd');
    addSprite('a/y/hero');
    const { matches } = await find('hero');
    assert.deepEqual(
      new Map(matches.map((m) => [dirsOf([m])[0], m.isWholeFolder])),
      new Map([
        ['a/x/hero', false],
        ['a/y/hero', true],
      ]),
    );
    for (const match of matches) await deleteSpriteSourceFiles(match);
    assert.deepEqual(fs.readdirSync(at('a/x/hero')).sort(), [
      'arm',
      'hero.psd',
    ]);
    assert.equal(fs.readdirSync(at('a/x/hero/arm')).length, 3);
    assert.ok(!exists('a/y/hero'));
    assert.ok(exists('a/y'), 'Parent folders are kept');
  });

  it('deletes all that could be imported from Spine folders', async function () {
    configureImports({ source: '../a' });
    addSprite('a/hero', 'spine');
    addFile('a/hero/hero.spine');
    fs.copyFileSync(
      samples.join('sprite/subimage-1.png').absolute,
      at('a/hero/unused.png'),
    );
    const { matches } = await find('hero');
    assert.equal(matches.length, 1);
    await deleteSpriteSourceFiles(matches[0]);
    assert.deepEqual(fs.readdirSync(at('a/hero')), ['hero.spine']);
  });

  it('prevents sprites from being imported again', async function () {
    configureImports({ source: '../a', prefix: 'sp_' });
    addSprite('a/hero');
    addSprite('a/kept');
    addSprite('a/spine', 'spine');
    const names = async () =>
      (await Yy.read(yyp.absolute, 'project')).resources
        .map((r) => r.id.name)
        .sort();
    await (await SpriteDest.from(yyp)).import();
    assert.deepEqual(await names(), ['sp_hero', 'sp_kept', 'sp_spine']);

    // Remove two from the project, along with their sources
    const project = await Yy.read(yyp.absolute, 'project');
    const { matches } = await find('sp_hero', 'sp_spine');
    project.resources = project.resources.filter(
      (r) => r.id.name === 'sp_kept',
    );
    await Yy.write(yyp.absolute, project, 'project');
    for (const { spriteName } of matches) {
      fs.rmSync(at(`project/sprites/${spriteName}`), { recursive: true });
    }
    for (const match of matches) await deleteSpriteSourceFiles(match);

    const dest = await SpriteDest.from(yyp);
    await dest.import();
    assert.deepEqual(dest.issues, []);
    assert.deepEqual(await names(), ['sp_kept']);
  });
});
