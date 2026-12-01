import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pathy, type Pathy } from '@bscotch/pathy';
import { Yy, type YySprite } from '@bscotch/yy';
import { applySpriteAction } from './SpriteDest.actions.ts';
import { SpriteDest } from './SpriteDest.ts';
import { SpriteSource } from './SpriteSource.ts';
import type { SpriteSourceConfig } from './SpriteSource.schemas.ts';
import { getDirs, getPngSize } from './utility.ts';

const samples = pathy('samples');
const sampleProject = samples.join('project');
const sampleSpine = { path: samples.join('spine') };
const sampleSprite = {
  path: samples.join('sprite'),
  size: await getPngSize(samples.join('sprite/subimage-1.png')),
};
const sampleInvalidSprite = { path: samples.join('invalid-sprite') };

const sandbox = pathy('sandbox');
const sandboxSource = sandbox.join('source');
const sandboxProject = sandbox.join('project');
const sandboxProjectYyp = sandboxProject.join('project.yyp');
const sandboxStaging = sandbox.join('staging');

type StagingOrg = {
  path: string;
  spine?: boolean;
  invalid?: boolean;
  /** Ignore during import? */
  ignored?: boolean;
  expect?: {
    cropped?: boolean;
    bled?: boolean;
    renamed?: string;
  };
}[];

const sandboxStagingOrg = [
  {
    path: 'spine',
    spine: true,
  },
  {
    path: 'sprite',
    expect: {
      cropped: true,
      bled: true,
    },
  },
  {
    path: 'invalid',
    invalid: true,
  },
  {
    path: 'subfolder/subsubfolder/spine2',
    spine: true,
  },
  {
    path: 'subfolder/subsubfolder/sprite2',
    expect: {
      cropped: true,
      bled: true,
    },
  },
  {
    path: 'subfolder/suffixes/sprite3--impl',
    ignored: true,
    expect: {
      cropped: true,
      bled: true,
    },
  },
  {
    path: 'subfolder/suffixes/sprite4--nc',
    expect: {
      cropped: false,
      bled: true,
      renamed: 'subfolder/suffixes/sprite4',
    },
  },
  {
    path: 'subfolder/suffixes/sprite5--nb',
    expect: {
      cropped: true,
      bled: false,
      renamed: 'subfolder/suffixes/sprite5',
    },
  },
  {
    path: 'subfolder/suffixes/sprite6--nb--nc',
    expect: {
      cropped: false,
      bled: false,
      renamed: 'subfolder/suffixes/sprite6',
    },
  },
] satisfies StagingOrg;

const renames = [
  {
    from: '(.*?)(--[a-z]+)+',
    to: '$1',
  },
];
const sandboxSourceConfig = {
  ignore: ['--impl'],
  staging: [
    {
      dir: '../staging',
      transforms: [
        {
          include: '--nb--nc|--nc--nb',
          synced: true,
          renames,
        },
        {
          include: '--nb',
          bleed: false,
          crop: true,
          renames,
        },
        {
          include: '--nc',
          bleed: true,
          crop: false,
          renames,
        },
        {
          bleed: true,
          crop: true,
        },
      ],
    },
  ],
} satisfies SpriteSourceConfig;

async function deleteFolder(folder: Pathy) {
  return await folder.delete({
    force: true,
    recursive: true,
    maxRetries: 6,
    retryDelay: 20,
  });
}

async function initializeStaging() {
  await deleteFolder(sandboxStaging);
  await deleteFolder(sandboxSource);
  await sandboxStaging.ensureDirectory();
  await sandboxSource.ensureDirectory();
  // Make a bunch of copies of sprites and spines
  // in the staging folder.
  for (const org of sandboxStagingOrg) {
    const source = org.spine
      ? sampleSpine
      : org.invalid
        ? sampleInvalidSprite
        : sampleSprite;
    const target = sandboxStaging.join(org.path);
    await source.path.copy(target);
  }
}

async function initializeSandbox() {
  await deleteFolder(sandbox);
  await sandbox.ensureDirectory();
  await sampleProject.copy(sandboxProject);
  await initializeStaging();
}

function startTimer() {
  return Date.now();
}

function endTimer(start: number, message?: string) {
  const diff = Date.now() - start;
  if (message) {
    console.log(`[${diff}ms] ${message}`);
  }
  return diff;
}

describe('Sprite Sources', function () {
  it.skip('can list all subdirs', async function () {
    // Use the root of the monorepo, since that represents a large
    // number of subdirs.
    const root = '../../..';
    const start = startTimer();
    const dirs = await getDirs(root);
    endTimer(start, `Found ${dirs.length} dirs (async)`);
  });

  it('can import a sprite source', async function () {
    await initializeSandbox();
    // Configure the source config
    await SpriteSource.from(sandboxSource, sandboxSourceConfig);

    const dest = await SpriteDest.from(sandboxProjectYyp);
    await dest.import({
      sources: [
        {
          source: sandboxSource.absolute,
          prefix: 'sp_',
        },
      ],
    });

    // Make sure that all of the expected yyp content exists
    const yyp = await Yy.read(dest.yypPath.absolute, 'project');
    const spriteNames = yyp.resources.map((s) => s.id.name).sort();
    const expectedSpriteNames = sandboxStagingOrg
      .filter((s) => !s.invalid && !s.ignored)
      .map((s) => `sp_${(s.expect?.renamed || s.path).split('/').pop()!}`)
      .sort();
    assert.deepEqual(spriteNames, expectedSpriteNames);
  });

  it('updates masks when imported images change size', async function () {
    await initializeSandbox();
    const dir = sandboxProject.join('sprites/sp_resized');
    const yyPath = dir.join('sp_resized.yy');
    const yyp = await Yy.read(sandboxProjectYyp.absolute, 'project');
    const apply = async (kind: 'create' | 'update') => {
      await applySpriteAction({
        projectYypPath: sandboxProjectYyp.absolute,
        action: {
          kind,
          name: 'sp_resized',
          source: sampleSprite.path.absolute,
          sourceRoot: samples.absolute,
          dest: dir.absolute,
          spine: false,
        },
        yyp,
      });
      return await Yy.read(yyPath.absolute, 'sprites');
    };
    const maskOf = (yy: YySprite) => [
      yy.bbox_left,
      yy.bbox_top,
      yy.bbox_right,
      yy.bbox_bottom,
    ];
    const { width, height } = sampleSprite.size;
    const full = [0, 0, width - 1, height - 1];
    let yy = await apply('create');
    assert.deepEqual(maskOf(yy), full);

    const change = async (changes: Partial<YySprite>) => {
      Object.assign(yy, changes);
      await Yy.write(yyPath.absolute, yy, 'sprites', yyp);
      yy = await apply('update');
      assert.deepEqual([yy.width, yy.height], [width, height]);
      return maskOf(yy);
    };
    // Smaller, with a full mask (as created by older versions)
    const size = { width: 10, height: 10 };
    assert.deepEqual(
      await change({ ...size, bbox_right: 10, bbox_bottom: 10 }),
      full,
    );
    // Larger, with a custom mask
    assert.deepEqual(
      await change({
        width: width + 10,
        height: height + 10,
        bbox_left: 2,
        bbox_right: width + 5,
        bbox_bottom: 5,
      }),
      [2, 0, width - 1, 5],
    );
    // The same size
    assert.deepEqual(await change({ bbox_right: width, bbox_bottom: height }), [
      2,
      0,
      width,
      height,
    ]);
  });

  it('can update a sprite source', async function () {
    await initializeSandbox();
    const source = new SpriteSource(sandboxSource);
    const renames = [
      {
        from: '(.*?)(--[a-z]+)+',
        to: '$1',
      },
    ];
    await source.update({
      ignore: ['--impl'],
      staging: [
        {
          dir: '../staging',
          transforms: [
            {
              include: '--nb--nc|--nc--nb',
              synced: true,
              renames,
            },
            {
              include: '--nb',
              bleed: false,
              crop: true,
              renames,
            },
            {
              include: '--nc',
              bleed: true,
              crop: false,
              renames,
            },
            {
              bleed: true,
              crop: true,
            },
          ],
        },
      ],
    });
    for (const entry of sandboxStagingOrg) {
      // Check to make sure we got what we expected
      if (entry.invalid) continue;
      const target = sandboxSource.join(entry.expect?.renamed || entry.path);
      assert(await target.exists(), `Missing ${target}`);
      assert(await target.isDirectory(), `${target} is not a directory`);
      // Check cropped status
      if (!entry.spine) {
        const size = await getPngSize(target.join('subimage-1.png'));
        if (entry.expect.cropped) {
          assert(size.width < sampleSprite.size.width, `${target} not cropped`);
          assert(
            size.height < sampleSprite.size.height,
            `${target} not cropped`,
          );
        } else {
          assert(size.width === sampleSprite.size.width, `${target} cropped`);
          assert(size.height === sampleSprite.size.height, `${target} cropped`);
        }
      }
    }
  });

  it.skip('can quickly update a sprite source', async function () {
    // WARN: What is going on with this next line? It throws on a fresh install, which is expected since it makes no sense -- why was it not throwing previously?
    const source = new SpriteSource('sprite-src');
    const start = startTimer();
    await source.update({ ignore: ['--impl'] });
    endTimer(start, 'Updated sprite source');
    // TODO: Figure out why the first run is slow (~30s) -- can we speed it up somehow?
  });
});
