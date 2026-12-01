import type { SpriteInfo, SpriteMessage, SpriteProperties } from '@local-vscode/shared';
import frame0 from './samples/frame0.png';
import frame1 from './samples/frame1.png';
import frame2 from './samples/frame2.png';

const properties: SpriteProperties = {
	origin: 4,
	xorigin: 25,
	yorigin: 25,
	playbackSpeed: 15,
	playbackSpeedType: 0,
	HTile: false,
	VTile: false,
	For3D: false,
	preMultiplyAlpha: false,
	edgeFiltering: true,
	textureGroup: 'Interface',
	bboxMode: 2,
	collisionKind: 1,
	bbox: { left: 5, top: 10, right: 40, bottom: 30 }
};
const sprite: SpriteInfo = {
	name: 'sp_ui_artisan_fulfillment_checkbox',
	width: 50,
	height: 50,
	frameUrls: [frame0, frame1, frame2],
	properties,
	textureGroups: ['Default', 'Interface', 'World'],
	zoom: null,
	initialWidths: { min: 250, max: 512 }
};
const assignment = { folder: 'Sprites/Interface', group: 'Interface' };

const samples: Record<string, Partial<SpriteProperties> & { assigned?: boolean }> = {
	unassigned: {},
	assigned: { assigned: true },
	misassigned: { assigned: true, textureGroup: 'World' },
	'missing group': { textureGroup: 'Nope' },
	'separate page': { For3D: true },
	'separate page, assigned': { For3D: true, assigned: true },
	'mask past frame': { bbox: { left: 0, top: 0, right: 50, bottom: 50 } },
	'full image': { bboxMode: 1 },
	automatic: { bboxMode: 0 },
	ellipse: { collisionKind: 2 },
	diamond: { collisionKind: 3 },
	precise: { collisionKind: 0 }
};

/** Dev server only: a menu for switching between samples */
export function addSamplePicker(setSprite: (message: SpriteMessage) => void) {
	const show = (name: string) => {
		const { assigned, ...changes } = samples[name];
		setSprite({
			kind: 'sprite',
			sprite: {
				...sprite,
				name: `${sprite.name} (${name})`,
				properties: { ...properties, ...changes },
				assignment: assigned ? assignment : undefined
			}
		});
	};
	const select = document.createElement('select');
	select.id = 'dev-sample';
	select.title = 'Sample (dev server only)';
	select.style.cssText = 'position: fixed; bottom: 0; right: 0';
	for (const name of Object.keys(samples)) select.add(new Option(name));
	select.addEventListener('change', () => show(select.value));
	document.body.append(select);
	show(select.value);
}
