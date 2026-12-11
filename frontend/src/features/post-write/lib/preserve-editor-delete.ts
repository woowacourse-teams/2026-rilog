import {
	createExtension,
	getBlockInfoFromResolvedPos,
	getBlockInfoFromSelection,
	getNodeId,
	SuggestionMenu,
} from '@blocknote/core';

import type { BlockInfo } from '@blocknote/core';

import { finishKeyboardEdit, hasVisibleChildren, isToggle, isToggleOpen } from './editor-keyboard';

export const preserveEditorDelete = createExtension(({ editor }) => {
	const handleDelete = (backward: boolean) => {
		if (editor.prosemirrorView.composing || editor.getExtension(SuggestionMenu)?.shown()) return false;

		return editor.transact((tr) => {
			const { doc, selection } = tr;
			const { $from } = selection;
			const block = getBlockInfoFromSelection(tr);
			if (!block.isBlockContainer) return false;

			const { bnBlock, blockContent, childContainer, blockNoteType } = block;
			if ('node' in selection && selection.node === blockContent.node && blockNoteType === 'image') {
				// Row selection and deletion are handled by the document capture listener.
				if (editor.getTextCursorPosition().parentBlock?.type === 'column') return false;
				const id = getNodeId(bnBlock.node, doc);
				const rootGroup = doc.firstChild;
				if (rootGroup?.childCount === 1 && rootGroup.firstChild === bnBlock.node) {
					// Supply the required paragraph explicitly so the deletion can be undone as one edit.
					const [paragraph] = editor.replaceBlocks([id], [{ type: 'paragraph' }]).insertedBlocks;
					editor.setTextCursorPosition(paragraph, 'start');
				} else {
					editor.removeBlocks([id]);
				}
				finishKeyboardEdit(tr);
				return true;
			}

			if (!selection.empty || $from.parent !== blockContent.node || blockContent.node.type.spec.content !== 'inline*') {
				return false;
			}
			const offset = backward ? 0 : blockContent.node.content.size;
			if ($from.parentOffset !== offset) return false;

			const boundary = doc.resolve(backward ? bnBlock.beforePos : bnBlock.afterPos);
			const adjacentNode = backward ? boundary.nodeBefore : boundary.nodeAfter;
			if (!adjacentNode) return false;
			const adjacentPos = backward ? boundary.pos - adjacentNode.nodeSize : boundary.pos;
			const adjacent = getBlockInfoFromResolvedPos(doc.resolve(adjacentPos));

			const view = editor.prosemirrorView;
			const [previous, next] = backward ? [adjacent, block] : [block, adjacent];
			if (
				previous.isBlockContainer &&
				next.isBlockContainer &&
				isToggle(previous) &&
				isToggle(next) &&
				previous.blockContent.node.type === next.blockContent.node.type &&
				previous.blockContent.node.content.size > 0 &&
				next.blockContent.node.content.size === 0 &&
				!next.childContainer
			) {
				const previousId = getNodeId(previous.bnBlock.node, doc);
				const nextId = getNodeId(next.bnBlock.node, doc);
				const ownerDocument = view.dom.ownerDocument;
				if (
					!isToggleOpen(view.nodeDOM(previous.blockContent.beforePos), ownerDocument, previousId) &&
					!isToggleOpen(view.nodeDOM(next.blockContent.beforePos), ownerDocument, nextId)
				) {
					// Remove the empty sibling without merging the closed title with its hidden children.
					tr.delete(next.bnBlock.beforePos, next.bnBlock.afterPos);
					editor.setTextCursorPosition(previousId, 'end');
					finishKeyboardEdit(tr);
					return true;
				}
			}

			// Toggle titles and empty formatted blocks keep their first Backspace conversion.
			if (backward && (isToggle(block) || (blockNoteType !== 'paragraph' && blockContent.node.content.size === 0))) {
				return false;
			}

			const firstChild = childContainer?.node.firstChild;
			if (
				!backward &&
				(adjacent.blockNoteType === 'image' || adjacent.blockNoteType === 'columnList') &&
				firstChild &&
				hasVisibleChildren(block, view)
			) {
				editor.setTextCursorPosition(getNodeId(firstChild, doc), 'start');
				tr.scrollIntoView();
				return true;
			}

			const mergeAfterToggle = backward && blockNoteType === 'paragraph' && isToggle(adjacent);
			let target: BlockInfo = adjacent;
			if (mergeAfterToggle) {
				while (target.isBlockContainer && target.childContainer && hasVisibleChildren(target, view)) {
					const last = doc.resolve(target.childContainer.afterPos - 1);
					target = getBlockInfoFromResolvedPos(doc.resolve(last.posAtIndex(last.index() - 1)));
				}
			}

			if (target.blockNoteType === 'image' || (mergeAfterToggle && target.blockNoteType === 'columnList')) {
				if (backward && blockNoteType === 'paragraph' && blockContent.node.content.size === 0 && !childContainer) {
					tr.delete(bnBlock.beforePos, bnBlock.afterPos);
					finishKeyboardEdit(tr);
				}
				editor.setTextCursorPosition(getNodeId(target.bnBlock.node, doc), backward ? 'end' : 'start');
				tr.scrollIntoView();
				return true;
			}

			if (!mergeAfterToggle || !target.isBlockContainer || target.blockContent.node.type.spec.content !== 'inline*') {
				return false;
			}

			// Keep the target's child group intact. Promote the source's children at the source's depth.
			tr.replaceWith(bnBlock.beforePos, bnBlock.afterPos, childContainer?.node.content ?? []);
			editor.setTextCursorPosition(getNodeId(target.bnBlock.node, doc), 'end');
			const cursor = tr.selection.getBookmark();
			tr.insert(tr.selection.from, blockContent.node.content);
			tr.setSelection(cursor.resolve(tr.doc));
			finishKeyboardEdit(tr);
			return true;
		});
	};

	return {
		key: 'rilog-preserve-editor-delete',
		runsBefore: ['nodeSelectionKeyboard'],
		keyboardShortcuts: {
			Backspace: () => handleDelete(true),
			Delete: () => handleDelete(false),
		},
	};
});
