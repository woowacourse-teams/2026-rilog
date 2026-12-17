import { createExtension } from '@blocknote/core';

import type { PostWriteBlockNoteEditor } from './post-write-schema';

import { MAX_EDITOR_HEADING_LEVEL } from './limit-editor-heading-levels';

type Transaction = PostWriteBlockNoteEditor['prosemirrorState']['tr'];

const limitChangedHeadings = (transaction: Transaction) => {
	if (!transaction.docChanged) return;

	const { before, doc } = transaction;
	const start = before.content.findDiffStart(doc.content);
	if (start === null) return;

	const end = before.content.findDiffEnd(doc.content)?.b ?? start;
	doc.nodesBetween(start, Math.max(start, end), (node, position) => {
		const level: unknown = node.attrs.level;
		if (node.type.name === 'heading' && typeof level === 'number' && level > MAX_EDITOR_HEADING_LEVEL) {
			transaction.setNodeAttribute(position, 'level', MAX_EDITOR_HEADING_LEVEL);
		}
	});
};

export const limitEditorHeadingTransactions = createExtension(({ editor }) => ({
	key: 'rilog-limit-editor-heading-transactions',
	mount: () => {
		const view = editor.prosemirrorView;
		const dispatchTransaction = view.props.dispatchTransaction;
		if (dispatchTransaction === undefined) return;

		view.setProps({
			dispatchTransaction: (transaction) => {
				// Apply the heading limit before Tiptap records this transaction and notifies onChange.
				limitChangedHeadings(transaction);
				dispatchTransaction.call(view, transaction);
			},
		});
	},
}));
