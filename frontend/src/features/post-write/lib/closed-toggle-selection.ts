import { getBlockInfoAtNearest, SuggestionMenu, UniqueID } from '@blocknote/core';

import type { ExtensionOptions } from '@blocknote/core';

import { finishKeyboardEdit, isToggleContent, isToggleOpen } from './editor-keyboard';

type Editor = ExtensionOptions['editor'];
type Transaction = Parameters<Parameters<Editor['transact']>[0]>[0];
type DocumentNode = Transaction['doc'];

function getInlineBlockId(tr: Transaction, pos: number): string | undefined {
	if (!tr.doc.resolve(pos).parent.inlineContent) return undefined;
	const id: unknown = getBlockInfoAtNearest(tr, pos).bnBlock.node.attrs.id;
	return typeof id === 'string' ? id : undefined;
}

export function editSelectionWithClosedToggles(editor: Editor, tr: Transaction, action: 'enter' | 'delete') {
	const { selection } = tr;
	const { from, to, $from, $to } = selection;
	if (selection.empty || ($from.sameParent($to) && $from.parent.inlineContent) || 'node' in selection) return false;

	const view = editor.prosemirrorView;
	const hiddenGroups = new Set<DocumentNode>();
	const retainedAncestors = new Set<DocumentNode>();
	const retainedIds: string[] = [];
	tr.doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.name !== 'blockContainer') return;
		if (action === 'delete' && pos >= from && pos + node.nodeSize <= to) return false;
		const content = node.firstChild;
		const children = node.lastChild;
		const id: unknown = node.attrs.id;
		if (
			typeof id !== 'string' ||
			children?.type.name !== 'blockGroup' ||
			!isToggleContent(content?.type.name, content?.attrs.isToggleable) ||
			isToggleOpen(view.nodeDOM(pos + 1), view.dom.ownerDocument, id)
		)
			return;

		hiddenGroups.add(children);
		retainedIds.push(id);
		retainedAncestors.add(node);
		const parent = tr.doc.resolve(pos);
		for (let depth = 0; depth <= parent.depth; depth++) retainedAncestors.add(parent.node(depth));
		return false;
	});
	if (retainedIds.length === 0) return false;

	const leftId = getInlineBlockId(tr, from);
	const rightId = getInlineBlockId(tr, to);
	const edits: { from: number; to: number; removeBlock: boolean }[] = [];
	tr.doc.nodesBetween(from, to, (node, pos) => {
		if (hiddenGroups.has(node)) return false;
		if (
			(node.type.name === 'blockContainer' || node.type.name === 'columnList') &&
			pos >= from &&
			pos + node.nodeSize <= to &&
			!retainedAncestors.has(node)
		) {
			edits.push({ from: pos, to: pos + node.nodeSize, removeBlock: true });
			return false;
		}
		if (node.isTextblock) {
			const start = Math.max(from, pos + 1);
			const end = Math.min(to, pos + node.nodeSize - 1);
			if (start < end) edits.push({ from: start, to: end, removeBlock: false });
			return false;
		}
	});

	// Delete visible slices in reverse order so positions stay valid and no replacement spans a hidden group.
	const { blockContainer, paragraph } = tr.doc.type.schema.nodes;
	for (const edit of edits.reverse()) {
		const boundary = tr.doc.resolve(edit.from);
		const index = boundary.index();
		if (edit.removeBlock && !boundary.parent.canReplace(index, index + 1)) {
			if (
				boundary.parent.type.name === 'blockGroup' &&
				boundary.depth > 1 &&
				boundary.node(-1).type === blockContainer
			) {
				tr.delete(boundary.before(), boundary.after());
				continue;
			}
			// The document and columns require a block group with at least one block.
			tr.replaceWith(
				edit.from,
				edit.to,
				blockContainer.create({ id: UniqueID.options.generateID() }, paragraph.create()),
			);
		} else {
			tr.delete(edit.from, edit.to);
		}
	}

	// The existing right endpoint supplies the block after the Enter. Keep its ID and remaining text.
	if (action === 'enter') {
		const lastId = retainedIds.at(-1);
		if (!rightId && lastId) {
			const [inserted] = editor.insertBlocks([{ type: 'paragraph' }], lastId, 'after');
			editor.setTextCursorPosition(inserted, 'start');
		} else if (rightId) {
			editor.setTextCursorPosition(rightId, 'start');
		}
	} else {
		editor.setTextCursorPosition(leftId ?? retainedIds[0], leftId ? 'end' : 'start');
	}
	finishKeyboardEdit(tr);
	return true;
}

export function deleteSelectionWithClosedToggles(editor: Editor) {
	if (editor.prosemirrorView.composing || editor.getExtension(SuggestionMenu)?.shown()) return false;
	return editor.transact((tr) => editSelectionWithClosedToggles(editor, tr, 'delete'));
}
