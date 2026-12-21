import { createExtension, getBlockInfoFromSelection } from '@blocknote/core';
import { SuggestionMenu } from '@blocknote/core/extensions';

// ProseMirror history에서 들여쓰기 한 번을 직전 입력과 분리한다.
const CLOSE_HISTORY = 'closeHistory$';

export const preserveEditorTabFocus = createExtension(({ editor }) => {
	const handleTab = (isShiftTab: boolean) => {
		const view = editor.prosemirrorView;
		if (view.root.activeElement !== view.dom || view.composing || editor.getExtension(SuggestionMenu)?.shown()) {
			return false;
		}

		return editor.transact((tr) => {
			const { $from, $to } = tr.selection;
			if (getBlockInfoFromSelection(tr).blockNoteType === 'table') return false;
			if (!isShiftTab && $from.sameParent($to) && $from.parent.type.spec.code) return false;

			if (isShiftTab) editor.unnestBlock();
			else editor.nestBlock();

			if (tr.docChanged) tr.setMeta(CLOSE_HISTORY, true).setTime(0);
			return true;
		});
	};

	return {
		key: 'rilog-preserve-editor-tab-focus',
		runsBefore: ['suggestionMenu', 'code-block-keyboard-shortcuts'],
		keyboardShortcuts: {
			Tab: () => handleTab(false),
			'Shift-Tab': () => handleTab(true),
		},
	};
});
