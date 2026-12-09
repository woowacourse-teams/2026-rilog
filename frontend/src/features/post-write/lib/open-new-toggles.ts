import { createExtension } from '@blocknote/core';

import type { PostWriteBlockNoteEditor } from './post-write-schema';
import type { BlockSpec, PropSchema } from '@blocknote/core';

export const reserveToggleCreationForSlashMenu = createExtension(() => ({
	key: 'rilog-toggle-creation',
	runsBefore: ['toggle-list-item-shortcuts'],
	keyboardShortcuts: { 'Mod-Shift-6': () => true },
}));

export function keepEmptyTogglesOpen<TType extends 'heading' | 'toggleListItem', TProps extends PropSchema>(
	spec: BlockSpec<TType, TProps, 'inline'>,
): BlockSpec<TType, TProps, 'inline'> {
	const { render } = spec.implementation;
	return {
		...spec,
		implementation: {
			...spec.implementation,
			render(block, editor) {
				if (this.renderType !== 'nodeView' || !editor.isEditable || block.props.isToggleable === false) {
					return render.call(this, block, editor);
				}

				// Subscribe before the native node view so we can read its state before it closes itself.
				let hadChildren = block.children.length > 0;
				const unsubscribe = editor.onChange(() => {
					const current = editor.getBlock(block.id);
					const becameEmpty = hadChildren && current?.children.length === 0;
					hadChildren = Boolean(current?.children.length);
					if (becameEmpty && wrapper?.dataset.showChildren === 'true') {
						queueMicrotask(() => {
							if (wrapper.isConnected && wrapper.dataset.showChildren === 'false') button?.click();
						});
					}
				});
				const nodeView = render.call(this, block, editor);
				const wrapper = nodeView.dom.querySelector<HTMLElement>('.bn-toggle-wrapper');
				const button = wrapper?.querySelector<HTMLButtonElement>(':scope > .bn-toggle-button');
				const moveCursorOutOfCollapsedChildren = () => {
					if (wrapper?.dataset.showChildren !== 'false') return;

					const children = wrapper.closest('.bn-block')?.querySelector(':scope > .bn-block-group');
					const view = editor.prosemirrorView;
					// The native button keeps focus in the editor, even when it hides the current selection.
					if (children?.contains(view.domAtPos(view.state.selection.head).node)) {
						editor.setTextCursorPosition(block.id, 'end');
					}
				};
				button?.addEventListener('click', moveCursorOutOfCollapsedChildren);
				return {
					...nodeView,
					destroy: () => {
						button?.removeEventListener('click', moveCursorOutOfCollapsedChildren);
						unsubscribe();
						nodeView.destroy?.();
					},
				};
			},
		},
	};
}

export function openRenderedToggle(editor: PostWriteBlockNoteEditor, id: string) {
	const title = `.bn-block[data-id="${CSS.escape(id)}"] > .bn-block-content`;
	const button = editor.domElement?.querySelector<HTMLButtonElement>(
		`${title} .bn-toggle-wrapper[data-show-children="false"] > .bn-toggle-button`,
	);
	// Reuse the native action so the title, add button and persisted state stay in sync.
	button?.click();
}
