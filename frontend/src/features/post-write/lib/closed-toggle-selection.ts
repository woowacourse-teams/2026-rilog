import { getBlockInfoAtNearest, SuggestionMenu, UniqueID } from '@blocknote/core';

import type { BlockInfo, ExtensionOptions } from '@blocknote/core';

import { finishKeyboardEdit, isToggle, isToggleContent, isToggleOpen } from './editor-keyboard';

type Editor = ExtensionOptions['editor'];
type Transaction = Parameters<Parameters<Editor['transact']>[0]>[0];
type DocumentNode = Transaction['doc'];

function getInlineBlock(tr: Transaction, pos: number) {
	if (!tr.doc.resolve(pos).parent.inlineContent) return undefined;
	const block = getBlockInfoAtNearest(tr, pos);
	const id: unknown = block.bnBlock.node.attrs.id;
	if (block.isBlockContainer && typeof id === 'string') return { block, id };
}

function replaceSelectedBlock(tr: Transaction, from: number, to: number, children?: DocumentNode) {
	const { blockContainer, paragraph } = tr.doc.type.schema.nodes;
	const boundary = tr.doc.resolve(from);
	const index = boundary.index();
	if (children || boundary.parent.canReplace(index, index + 1)) {
		tr.replaceWith(from, to, children?.content ?? []);
	} else if (
		boundary.parent.type.name === 'blockGroup' &&
		boundary.depth > 1 &&
		boundary.node(-1).type === blockContainer
	) {
		tr.delete(boundary.before(), boundary.after());
	} else {
		// The document and columns require a block group with at least one block.
		tr.replaceWith(from, to, blockContainer.create({ id: UniqueID.options.generateID() }, paragraph.create()));
	}
}

function splitClosedToggleSelection(
	tr: Transaction,
	left: Extract<BlockInfo, { isBlockContainer: true }>,
	right: NonNullable<ReturnType<typeof getInlineBlock>>,
	ownerDocument: Document,
) {
	const { bnBlock, blockContent, childContainer } = right.block;
	const title = left.blockContent.node;
	const contentFrom = tr.mapping.map(blockContent.beforePos + 1);
	const contentTo = tr.mapping.map(blockContent.afterPos - 1);
	const remainder = tr.doc.slice(contentFrom, contentTo).content;
	const sibling = bnBlock.node.type.create(bnBlock.node.attrs, title.type.create(title.attrs, remainder));

	// Keep any unselected descendants at the right endpoint's original depth.
	replaceSelectedBlock(tr, tr.mapping.map(bnBlock.beforePos), tr.mapping.map(bnBlock.afterPos), childContainer?.node);
	tr.insert(tr.mapping.map(left.bnBlock.afterPos, -1), sibling);

	// The reused ID may have belonged to an open toggle.
	try {
		const storage = ownerDocument.defaultView?.localStorage;
		if (storage?.getItem(`toggle-${right.id}`) === 'true') storage.setItem(`toggle-${right.id}`, 'false');
	} catch {
		// The node view defaults to closed when there is no saved state.
	}
}

export function editSelectionWithClosedToggles(
	editor: Editor,
	tr: Transaction,
	action: 'enter' | 'delete',
	onClosedToggleSplit?: (id: string) => void,
) {
	const { selection } = tr;
	const { from, to, $from, $to } = selection;
	if (selection.empty || ($from.sameParent($to) && $from.parent.inlineContent) || 'node' in selection) return false;

	const view = editor.prosemirrorView;
	const left = getInlineBlock(tr, from);
	const right = getInlineBlock(tr, to);
	const splitSource =
		action === 'enter' &&
		left &&
		right &&
		$from.parent === left.block.blockContent.node &&
		$to.parent === right.block.blockContent.node &&
		to >= left.block.bnBlock.afterPos &&
		isToggle(left.block) &&
		!isToggleOpen(view.nodeDOM(left.block.blockContent.beforePos), view.dom.ownerDocument, left.id)
			? left.block
			: undefined;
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
	if (retainedIds.length === 0 && !splitSource) return false;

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
	for (const edit of edits.reverse()) {
		if (edit.removeBlock) replaceSelectedBlock(tr, edit.from, edit.to);
		else tr.delete(edit.from, edit.to);
	}

	// The existing right endpoint supplies the block after the Enter. Keep its ID and remaining text.
	if (action === 'enter') {
		const lastId = retainedIds.at(-1);
		if (right) {
			if (splitSource) {
				splitClosedToggleSelection(tr, splitSource, right, view.dom.ownerDocument);
				onClosedToggleSplit?.(right.id);
			}
			editor.setTextCursorPosition(right.id, 'start');
		} else if (lastId) {
			const [inserted] = editor.insertBlocks([{ type: 'paragraph' }], lastId, 'after');
			editor.setTextCursorPosition(inserted, 'start');
		}
	} else {
		editor.setTextCursorPosition(left?.id ?? retainedIds[0], left ? 'end' : 'start');
	}
	finishKeyboardEdit(tr);
	return true;
}

export function deleteSelectionWithClosedToggles(editor: Editor) {
	if (editor.prosemirrorView.composing || editor.getExtension(SuggestionMenu)?.shown()) return false;
	return editor.transact((tr) => editSelectionWithClosedToggles(editor, tr, 'delete'));
}
