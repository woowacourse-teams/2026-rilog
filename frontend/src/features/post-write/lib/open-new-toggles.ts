import { createExtension } from '@blocknote/core';

import type { PostWriteBlockNoteEditor } from './post-write-schema';
import type { BlockSpec, PropSchema } from '@blocknote/core';

export const reserveToggleCreationForSlashMenu = createExtension(() => ({
	key: 'rilog-toggle-creation',
	runsBefore: ['toggle-list-item-shortcuts'],
	keyboardShortcuts: { 'Mod-Shift-6': () => true },
}));

const toggleChanges = new WeakMap<
	object,
	{ listeners: Map<string, (hasChildren: boolean) => void>; unsubscribe: () => void }
>();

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

				// Register before the native node views so we can read the pre-collapse DOM state.
				let subscription = toggleChanges.get(editor);
				if (!subscription) {
					const listeners = new Map<string, (hasChildren: boolean) => void>();
					const unsubscribe = editor.onChange(() => {
						editor.prosemirrorState.doc.descendants((node) => {
							if (node.type.name === 'blockContainer' && typeof node.attrs.id === 'string') {
								listeners.get(node.attrs.id)?.(node.lastChild?.type.name === 'blockGroup');
							}
							return !node.isTextblock;
						});
					});
					subscription = { listeners, unsubscribe };
					toggleChanges.set(editor, subscription);
				}

				const nodeView = render.call(this, block, editor);
				const wrapper = nodeView.dom.querySelector<HTMLElement>('.bn-toggle-wrapper');
				const button = wrapper?.querySelector<HTMLButtonElement>(':scope > .bn-toggle-button');
				let hadChildren = block.children.length > 0;
				const onChange = (hasChildren: boolean) => {
					if (hadChildren && !hasChildren && wrapper?.dataset.showChildren === 'true') {
						queueMicrotask(() => {
							if (wrapper.isConnected && wrapper.dataset.showChildren === 'false') button?.click();
						});
					}
					hadChildren = hasChildren;
				};
				const { listeners, unsubscribe } = subscription;
				listeners.set(block.id, onChange);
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
						if (listeners.get(block.id) === onChange) listeners.delete(block.id);
						if (listeners.size === 0) {
							unsubscribe();
							toggleChanges.delete(editor);
						}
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
