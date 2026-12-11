import { createExtension, getBlockInfoFromSelection, SuggestionMenu, UniqueID } from '@blocknote/core';

import { deleteSelectionWithClosedToggles, editSelectionWithClosedToggles } from './closed-toggle-selection';
import { finishKeyboardEdit, isToggle, isToggleContent, isToggleOpen } from './editor-keyboard';

const LIST_TYPES = new Set(['bulletListItem', 'numberedListItem', 'checkListItem']);

export const preserveEditorEnter = createExtension(({ editor }) => {
	const newSlashToggleIds = new Set<string>();
	const closedToggleSplitIds = new Set<string>();
	const keepSplitToggleClosed = (id: string) => {
		closedToggleSplitIds.add(id);
		// Keep the marker through the synchronous change notification for this Enter.
		queueMicrotask(() => closedToggleSplitIds.delete(id));
	};
	return {
		key: 'rilog-preserve-editor-enter',
		newSlashToggleIds,
		closedToggleSplitIds,
		runsBefore: [
			'code-block-keyboard-shortcuts',
			'toggle-list-item-shortcuts',
			'bullet-list-item-shortcuts',
			'numbered-list-item-shortcuts',
			'check-list-item-shortcuts',
		],
		keyboardShortcuts: {
			Backspace: () => deleteSelectionWithClosedToggles(editor),
			Delete: () => deleteSelectionWithClosedToggles(editor),
			Enter: () => {
				const view = editor.prosemirrorView;
				if (view.composing || editor.getExtension(SuggestionMenu)?.shown()) return false;

				return editor.transact((tr) => {
					if (editSelectionWithClosedToggles(editor, tr, 'enter', keepSplitToggleClosed)) return true;
					const { selection } = tr;
					const { $from, $to } = selection;
					if (!$from.sameParent($to) || !$from.parent.inlineContent) return false;

					const block = getBlockInfoFromSelection(tr);
					if (!block.isBlockContainer || $from.parent !== block.blockContent.node) return false;

					const { bnBlock, blockContent, childContainer, blockNoteType } = block;
					const { node } = blockContent;
					const id: unknown = bnBlock.node.attrs.id;
					if (typeof id !== 'string') return false;

					const { paragraph, blockContainer, blockGroup } = tr.doc.type.schema.nodes;
					const isList = LIST_TYPES.has(blockNoteType);
					const isParagraph = blockNoteType === 'paragraph';
					const isParentTextBlock = childContainer !== undefined && (isParagraph || blockNoteType === 'quote');
					const finishEnter = () => {
						finishKeyboardEdit(tr);
						return true;
					};

					if (selection.empty && node.content.size === 0 && (isList || (isParagraph && !isParentTextBlock))) {
						const $siblings = tr.doc.resolve(bnBlock.beforePos);
						const parent = $siblings.depth > 1 ? $siblings.node(-1) : undefined;
						if (parent?.type === blockContainer) {
							if (isList) {
								editor.unnestBlock();
								if (!tr.docChanged) return false;
								editor.setTextCursorPosition(id, 'start');
								return finishEnter();
							}

							const parentContent = parent.firstChild;
							const parentId: unknown = parent.attrs.id;
							if (
								parentContent &&
								isToggleContent(parentContent.type.name, parentContent.attrs.isToggleable) &&
								typeof parentId === 'string' &&
								isToggleOpen(view.nodeDOM($siblings.start(-1)), view.dom.ownerDocument, parentId)
							) {
								const [inserted] = editor.insertBlocks([{ type: 'paragraph' }], id, 'after');
								editor.setTextCursorPosition(inserted.id, 'start');
								return finishEnter();
							}
						}
					}

					const isHeading = blockNoteType === 'heading';
					const isToggleBlock = isToggle(block);
					const isParentList = isList && childContainer !== undefined;
					const isEmptyTopLevelList =
						isList && node.content.size === 0 && tr.doc.resolve(bnBlock.beforePos).parent === tr.doc.firstChild;
					const canConvertEmpty = isToggleBlock || isEmptyTopLevelList;

					const from = $from.parentOffset;
					const to = $to.parentOffset;
					const isEmptyAfterSelection = node.content.size === to - from;
					const isStart = from === 0 && !isEmptyAfterSelection;
					const isEnd = to === node.content.size;
					const isNewSlashToggle = isToggleBlock && newSlashToggleIds.delete(id);
					const isOpenToggle =
						isToggleBlock && isToggleOpen(view.nodeDOM(blockContent.beforePos), view.dom.ownerDocument, id);
					// A new slash toggle starts with a title and creates its first child on Enter.
					const enterEmptyToggle = isEmptyAfterSelection && isNewSlashToggle && isOpenToggle && selection.empty;

					if (
						!canConvertEmpty &&
						!isParentTextBlock &&
						!(isParagraph && isStart) &&
						(node.content.size === 0 || !(isHeading || isParentList))
					)
						return false;

					if (selection.empty && node.content.size === 0 && !enterEmptyToggle && (canConvertEmpty || isParentList)) {
						tr.setNodeMarkup(blockContent.beforePos, paragraph, node.attrs);
						editor.setTextCursorPosition(id, 'start');
					} else {
						const moveChildren = (isParagraph || isList) && isEnd && node.content.size > 0 ? childContainer : undefined;
						const insertChild =
							!isStart &&
							!moveChildren &&
							(isToggleBlock ? isOpenToggle : isEnd && (isParentTextBlock || isParentList));
						const insertBefore = isStart || (!isEnd && (isParentTextBlock || isParentList));
						const keepType =
							isParentList ||
							(isParentTextBlock && !isStart && !isEnd) ||
							(isToggleBlock && !insertChild && !(isHeading && isStart));
						const content = insertBefore ? node.content.cut(0, from) : node.content.cut(to);
						const attrs = { ...node.attrs };
						if (blockNoteType === 'checkListItem') attrs.checked = false;
						if (blockNoteType === 'numberedListItem') delete attrs.start;
						const newContent = keepType ? node.type.create(attrs, content) : paragraph.create(null, content);
						const newId: string = UniqueID.options.generateID();
						const newBlock = blockContainer.create(
							{ id: newId },
							moveChildren ? [newContent, moveChildren.node] : newContent,
						);

						if (insertBefore) {
							// Keep the existing children and the text after the cursor on the original block.
							tr.delete(blockContent.beforePos + 1, selection.to);
							tr.insert(bnBlock.beforePos, newBlock);
						} else {
							tr.delete(selection.from, blockContent.afterPos - 1);
							if (insertChild) {
								if (childContainer) {
									tr.insert(tr.mapping.map(childContainer.beforePos) + 1, newBlock);
								} else {
									tr.insert(tr.mapping.map(blockContent.afterPos), blockGroup.create(null, newBlock));
								}
							} else {
								if (moveChildren) {
									// Keep the child IDs and order when the trailing sibling takes the group.
									tr.delete(tr.mapping.map(moveChildren.beforePos), tr.mapping.map(moveChildren.afterPos));
								}
								tr.insert(tr.mapping.map(bnBlock.afterPos), newBlock);
							}
						}
						editor.setTextCursorPosition(insertBefore ? id : newId, 'start');
					}

					return finishEnter();
				});
			},
		},
	};
});
