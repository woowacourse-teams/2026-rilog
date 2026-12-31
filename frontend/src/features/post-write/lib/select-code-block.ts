import { createExtension } from '@blocknote/core';
import { TextSelection } from 'prosemirror-state';

export const selectCodeBlock = createExtension(({ editor }) => ({
	key: 'rilog-select-code-block',
	mount: ({ dom, signal }) => {
		dom.addEventListener(
			'beforeinput',
			(event: InputEvent) => {
				const text = event.data;
				if (
					event.target !== dom ||
					event.defaultPrevented ||
					!event.cancelable ||
					event.isComposing ||
					event.inputType !== 'insertText' ||
					text === null
				)
					return;

				const { selection } = editor.prosemirrorState;
				const { $from, $to } = selection;
				if (
					selection.empty ||
					!$from.sameParent($to) ||
					$from.parent.type.name !== 'codeBlock' ||
					selection.from !== $from.start() ||
					selection.to !== $from.end()
				)
					return;

				// Native replacement removes the <code> contentDOM, leaving the editor document unchanged.
				event.preventDefault();
				editor.transact((tr) => tr.insertText(text));
			},
			{ signal },
		);
	},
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
