import {
	createExtension,
	getBlockInfoFromResolvedPos,
	getBlockInfoFromSelection,
	getNodeId,
	SuggestionMenu,
} from '@blocknote/core';

import type { BlockInfo } from '@blocknote/core';

import { finishKeyboardEdit, hasVisibleChildren, isToggle } from './editor-keyboard';

export const preserveEditorDelete = createExtension(({ editor }) => {
	const handleDelete = (backward: boolean) => {
		if (editor.prosemirrorView.composing || editor.getExtension(SuggestionMenu)?.shown()) return false;

		return editor.transact((tr) => {
			const { doc, selection } = tr;
			const { $from } = selection;
			const block = getBlockInfoFromSelection(tr);
			if (!block.isBlockContainer) return false;

			const { bnBlock, blockContent, childContainer, blockNoteType } = block;
			const selectedImage = 'node' in selection && selection.node === blockContent.node && blockNoteType === 'image';
			const emptyParagraph = selection.empty && blockNoteType === 'paragraph' && blockContent.node.content.size === 0;
			const view = editor.prosemirrorView;
			let boundary = doc.resolve(backward ? bnBlock.beforePos : bnBlock.afterPos);
			if (
				(selectedImage || emptyParagraph) &&
				!childContainer &&
				boundary.depth > 1 &&
				boundary.parent.type.name === 'blockGroup' &&
				boundary.parent.childCount === 1
			) {
				const parent = getBlockInfoFromResolvedPos(doc.resolve(boundary.before(boundary.depth - 1)));
				if (parent.isBlockContainer && isToggle(parent) && hasVisibleChildren(parent, view)) {
					tr.delete(boundary.before(), boundary.after());
					editor.setTextCursorPosition(getNodeId(parent.bnBlock.node, doc), 'end');
					finishKeyboardEdit(tr);
					return true;
				}
			}

			if (selectedImage) {
				// Row selection and deletion are handled by the document capture listener.
				if (editor.getTextCursorPosition().parentBlock?.type === 'column') return false;
				const id = getNodeId(bnBlock.node, doc);
				const rootGroup = doc.firstChild;
				if (childContainer) {
					tr.replaceWith(bnBlock.beforePos, bnBlock.afterPos, childContainer.node.content);
				} else if (rootGroup?.childCount === 1 && rootGroup.firstChild === bnBlock.node) {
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

			const mergeFromAfterClosedToggle =
				!backward && isToggle(block) && childContainer !== undefined && !hasVisibleChildren(block, view);
			if (mergeFromAfterClosedToggle) {
				// Skip the hidden child group and continue at the next ancestor's sibling.
				while (!boundary.nodeAfter && boundary.depth > 1) {
					boundary = doc.resolve(
						boundary.after(boundary.parent.type.name === 'blockGroup' ? boundary.depth - 1 : boundary.depth),
					);
				}
			}
			const adjacentNode = backward ? boundary.nodeBefore : boundary.nodeAfter;
			if (!adjacentNode) return mergeFromAfterClosedToggle;
			const adjacentPos = backward ? boundary.pos - adjacentNode.nodeSize : boundary.pos;
			let adjacent = getBlockInfoFromResolvedPos(doc.resolve(adjacentPos));
			if (mergeFromAfterClosedToggle && !adjacent.isBlockContainer && adjacent.blockNoteType === 'column') {
				adjacent = getBlockInfoFromResolvedPos(doc.resolve(adjacent.childContainer.beforePos + 1));
			}

			// Toggle titles and empty formatted blocks keep their first Backspace conversion.
			if (backward && (isToggle(block) || (blockNoteType !== 'paragraph' && blockContent.node.content.size === 0))) {
				return false;
			}

			if (
				!backward &&
				(adjacent.blockNoteType === 'image' || adjacent.blockNoteType === 'columnList') &&
				hasVisibleChildren(block, view)
			) {
				return false;
			}

			const mergeAfterToggle = backward && blockNoteType === 'paragraph' && isToggle(adjacent);
			let target: BlockInfo = adjacent;
			if (mergeAfterToggle) {
				while (target.isBlockContainer && target.childContainer && hasVisibleChildren(target, view)) {
					const last = doc.resolve(target.childContainer.afterPos - 1);
					target = getBlockInfoFromResolvedPos(doc.resolve(last.posAtIndex(last.index() - 1)));
				}
			}

			if (
				target.blockNoteType === 'image' ||
				((mergeAfterToggle || mergeFromAfterClosedToggle) && target.blockNoteType === 'columnList')
			) {
				if (backward && blockNoteType === 'paragraph' && blockContent.node.content.size === 0 && !childContainer) {
					tr.delete(bnBlock.beforePos, bnBlock.afterPos);
					finishKeyboardEdit(tr);
				}
				editor.setTextCursorPosition(getNodeId(target.bnBlock.node, doc), backward ? 'end' : 'start');
				tr.scrollIntoView();
				return true;
			}

			const source = mergeFromAfterClosedToggle ? adjacent : block;
			const destination = mergeFromAfterClosedToggle ? block : target;
			if (
				(!mergeAfterToggle && !mergeFromAfterClosedToggle) ||
				!destination.isBlockContainer ||
				!source.isBlockContainer ||
				destination.blockContent.node.type.spec.content !== 'inline*' ||
				source.blockContent.node.type.spec.content !== 'inline*'
			) {
				return mergeFromAfterClosedToggle;
			}

			// Keep the target's child group intact. Promote the source's children at the source's depth.
			tr.replaceWith(source.bnBlock.beforePos, source.bnBlock.afterPos, source.childContainer?.node.content ?? []);
			editor.setTextCursorPosition(getNodeId(destination.bnBlock.node, doc), 'end');
			const cursor = tr.selection.getBookmark();
			tr.insert(tr.selection.from, source.blockContent.node.content);
			tr.setSelection(cursor.resolve(tr.doc));
			finishKeyboardEdit(tr);
			return true;
		});
	};

	const preserveToggleTitleWrapper = (event: InputEvent) => {
		if (event.defaultPrevented || !event.cancelable || event.isComposing || !event.inputType.startsWith('delete')) {
			return;
		}
		const [range] = event.getTargetRanges();
		const view = editor.prosemirrorView;
		if (!range || !view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer)) return;

		editor.transact((tr) => {
			const block = getBlockInfoFromSelection(tr);
			if (!block.isBlockContainer || !isToggle(block) || block.blockContent.node.content.size === 0) return;
			const from = view.posAtDOM(range.startContainer, range.startOffset);
			const to = view.posAtDOM(range.endContainer, range.endOffset);
			if (from !== block.blockContent.beforePos + 1 || to !== block.blockContent.afterPos - 1) return;

			// Native deletion can flatten the toggle DOM when the last title text is removed.
			event.preventDefault();
			tr.delete(from, to);
		});
	};

	return {
		key: 'rilog-preserve-editor-delete',
		runsBefore: ['nodeSelectionKeyboard'],
		mount: ({ dom, signal }) => dom.addEventListener('beforeinput', preserveToggleTitleWrapper, { signal }),
		keyboardShortcuts: {
			Backspace: () => handleDelete(true),
			Delete: () => handleDelete(false),
		},
	};
});
