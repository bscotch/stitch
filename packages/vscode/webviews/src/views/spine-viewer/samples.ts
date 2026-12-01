import type { SpineMessage } from '@local-vscode/shared';
import atlas from './samples/skeleton.atlas?url';
import json from './samples/skeleton.json?url';

export const sample: SpineMessage = {
	kind: 'spine',
	sprite: {
		name: 'sp_sluggabun',
		width: 142,
		height: 92,
		xorigin: 70,
		yorigin: 79,
		atlas,
		json,
		dataUris: {},
		summary: {
			slotNames: ['body', 'eyes', 'mouth', 'teeth'],
			animations: [
				{
					name: 'attack_bite',
					duration: 1.15,
					events: [
						{
							time: 0.5,
							name: 'anticipation'
						},
						{
							time: 0.5167,
							name: 'sfx_sluggabun_bite_mouth'
						},
						{
							time: 0.7333,
							name: 'attackbegin'
						},
						{
							time: 0.85,
							name: 'sfx_sluggabun_bite_teeth'
						},
						{
							time: 0.8833,
							name: 'flash_255_206_93_1'
						},
						{
							time: 0.9,
							name: 'hit'
						}
					]
				},
				{
					name: 'attack_mortar',
					duration: 0.7,
					events: [
						{
							time: 0.15,
							name: 'anticipation'
						},
						{
							time: 0.15,
							name: 'sfx_sluggabun_mortar_mouth'
						},
						{
							time: 0.4,
							name: 'attackbegin'
						},
						{
							time: 0.5,
							name: 'hit'
						}
					]
				},
				{
					name: 'emb_pose_1',
					duration: 0.1667,
					events: []
				},
				{
					name: 'emb_pose_2',
					duration: 0.1667,
					events: []
				},
				{
					name: 'emb_pose_3',
					duration: 0.1667,
					events: []
				},
				{
					name: 'emb_pose_4',
					duration: 0.1667,
					events: []
				},
				{
					name: 'emb_pose_5',
					duration: 0.1667,
					events: []
				},
				{
					name: 'emb_pose_6',
					duration: 0.1667,
					events: []
				},
				{
					name: 'hop',
					duration: 0.7833,
					events: [
						{
							time: 0.15,
							name: 'hold'
						},
						{
							time: 0.1667,
							name: 'sfx_jump_small'
						},
						{
							time: 0.1667,
							name: 'sfx_sluggabun_jump'
						},
						{
							time: 0.5833,
							name: 'hold'
						}
					]
				},
				{
					name: 'hoptoidle',
					duration: 0.1,
					events: []
				},
				{
					name: 'idle',
					duration: 1,
					events: []
				},
				{
					name: 'idle_combat',
					duration: 0.5,
					events: []
				},
				{
					name: 'sniff',
					duration: 3.3333,
					events: [
						{
							time: 0.0167,
							name: 'anticipation'
						},
						{
							time: 0.1,
							name: 'sfx_sluggabun_look_headup'
						},
						{
							time: 0.6667,
							name: 'sfx_sluggabun_look_sniff'
						},
						{
							time: 1.8167,
							name: 'sfx_sluggabun_look_sniff'
						},
						{
							time: 2.4333,
							name: 'sfx_sluggabun_look_sniff'
						},
						{
							time: 2.8167,
							name: 'attackbegin'
						},
						{
							time: 3,
							name: 'hit'
						},
						{
							time: 3.0167,
							name: 'sfx_sluggabun_look_popdown'
						}
					]
				}
			]
		}
	}
};
