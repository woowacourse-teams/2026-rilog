import { getBlockInfoFromSelection, SuggestionMenu } from '@blocknote/core';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { finishKeyboardEdit, hasVisibleChildren, isToggle } from './editor-keyboard';

/** Handle keys at image row boundaries before BlockNote's column editing shortcuts. */
export const keepImageRowSingleImage = (editor: PostWriteBlockNoteEditor): (() => void) => {
	const root = editor.domElement;
	if (root === undefined) return () => undefined;

	const onKeyDown = (event: KeyboardEvent) => {
		if (
			event.target !== root ||
			(event.key !== 'Backspace' && event.key !== 'Delete' && event.key !== 'Enter') ||
			event.defaultPrevented ||
			event.isComposing ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			editor.prosemirrorView.composing ||
			editor.getExtension(SuggestionMenu)?.shown()
		) {
			return;
		}

		const { selection } = editor.prosemirrorState;
		const { block, prevBlock, nextBlock, parentBlock } = editor.getTextCursorPosition();
		if ('node' in selection && block.type === 'image' && parentBlock?.type === 'column') {
			const row = editor.getParentBlock(parentBlock);
			if (row?.type !== 'columnList') return;

			event.preventDefault();
			event.stopPropagation();
			editor.transact((tr) => {
				if (event.key === 'Enter') {
					const paragraph = editor.insertBlocks([{ type: 'paragraph' }], row, 'after')[0];
					editor.setTextCursorPosition(paragraph);
				} else {
					const columnIndex = row.children.findIndex((column) => column.id === parentBlock.id);
					const remainingColumns = row.children.filter((column) => column.id !== parentBlock.id);
					const nextColumn =
						event.key === 'Backspace'
							? remainingColumns[Math.max(0, columnIndex - 1)]
							: remainingColumns[Math.min(columnIndex, remainingColumns.length - 1)];
					const nextImage = nextColumn?.children[0];
					editor.removeBlocks([remainingColumns.length === 0 ? row : parentBlock]);
					if (nextImage !== undefined) editor.setTextCursorPosition(nextImage);
				}
				finishKeyboardEdit(tr);
			});
			editor.focus();
			return;
		}

		if (event.key === 'Enter' || !selection.empty) return;
		const backward = event.key === 'Backspace';
		const adjacentRow = backward ? prevBlock : nextBlock;
		if (adjacentRow?.type !== 'columnList') return;

		const info = getBlockInfoFromSelection(editor.prosemirrorState);
		const { $from } = selection;
		if (
			!info.isBlockContainer ||
			$from.parent !== info.blockContent.node ||
			info.blockContent.node.type.spec.content !== 'inline*'
		)
			return;
		if ($from.parentOffset !== (backward ? 0 : $from.parent.content.size)) return;
		if (!backward && hasVisibleChildren(info, editor.prosemirrorView)) return;
		if (backward && (isToggle(info) || (block.type !== 'paragraph' && $from.parent.content.size === 0))) return;

		const image = backward ? adjacentRow.children.at(-1)?.children.at(-1) : adjacentRow.children[0]?.children[0];
		if (image?.type !== 'image') return;

		event.preventDefault();
		event.stopPropagation();
		editor.transact((tr) => {
			if (backward && block.type === 'paragraph' && block.content.length === 0 && block.children.length === 0) {
				editor.removeBlocks([block]);
				finishKeyboardEdit(tr);
			}
			editor.setTextCursorPosition(image);
			tr.scrollIntoView();
		});
		editor.focus();
	};

	root.ownerDocument.addEventListener('keydown', onKeyDown, true);
	return () => root.ownerDocument.removeEventListener('keydown', onKeyDown, true);
};
