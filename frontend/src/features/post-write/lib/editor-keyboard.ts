import { getNodeId } from '@blocknote/core';

import type { PostWriteBlockNoteEditor } from './post-write-schema';
import type { BlockInfo } from '@blocknote/core';

export function isToggleContent(type: string | undefined, isToggleable: unknown) {
	return type === 'toggleListItem' || (type === 'heading' && isToggleable === true);
}

export function isToggle(block: BlockInfo) {
	return block.isBlockContainer && isToggleContent(block.blockNoteType, block.blockContent.node.attrs.isToggleable);
}

function readToggleOpenState(contentDOM: Node | null) {
	// The node view contains the title wrapper. The child group lives outside it.
	const shown =
		contentDOM instanceof HTMLElement
			? contentDOM.querySelector('.bn-toggle-wrapper')?.getAttribute('data-show-children')
			: undefined;
	return shown === 'true' || shown === 'false' ? shown === 'true' : undefined;
}

export function isToggleOpen(contentDOM: Node | null, ownerDocument: Document, id: string) {
	const open = readToggleOpenState(contentDOM);
	if (open !== undefined) return open;

	try {
		return ownerDocument.defaultView?.localStorage.getItem(`toggle-${id}`) === 'true';
	} catch {
		return false;
	}
}

export function hasVisibleChildren(
	block: Extract<BlockInfo, { isBlockContainer: true }>,
	view: PostWriteBlockNoteEditor['prosemirrorView'],
) {
	return (
		block.childContainer !== undefined &&
		(!isToggle(block) ||
			isToggleOpen(
				view.nodeDOM(block.blockContent.beforePos),
				view.dom.ownerDocument,
				getNodeId(block.bnBlock.node, view.state.doc),
			))
	);
}

// ProseMirror history metadata used by BlockNote 0.53. Time zero also separates subsequent typing.
export function finishKeyboardEdit(tr: Parameters<Parameters<PostWriteBlockNoteEditor['transact']>[0]>[0]) {
	tr.setMeta('closeHistory$', true).setTime(0).scrollIntoView();
}
