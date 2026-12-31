import { createExtension } from '@blocknote/core';
import { TextSelection } from 'prosemirror-state';

export const selectCodeBlock = createExtension(({ editor }) => ({
	key: 'rilog-select-code-block',
	keyboardShortcuts: {
		'Mod-a': () => {
			if (editor.prosemirrorView.composing) return false;

			return editor.transact((tr) => {
				const { $from, $to } = tr.selection;
				if (!$from.sameParent($to) || $from.parent.type.name !== 'codeBlock') return false;

				tr.setSelection(TextSelection.create(tr.doc, $from.start(), $from.end()));
				return true;
			});
		},
	},
}));
