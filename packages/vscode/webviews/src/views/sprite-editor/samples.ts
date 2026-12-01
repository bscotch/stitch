import type { SpriteMessage } from '@local-vscode/shared';
import frame0 from './samples/frame0.png';
import frame1 from './samples/frame1.png';
import frame2 from './samples/frame2.png';

export const sample: SpriteMessage = {
	kind: 'sprite',
	sprite: {
		name: 'sp_ui_artisan_fulfillment_checkbox',
		width: 50,
		height: 50,
		xorigin: 25,
		yorigin: 25,
		frameUrls: [frame0, frame1, frame2],
		zoom: 5
	}
};
