import type { BlockSpec, PropSchema } from '@blocknote/core';

export function moveSelectionToCollapsedToggleTitle<
	TType extends 'heading' | 'toggleListItem',
	TProps extends PropSchema,
>(spec: BlockSpec<TType, TProps, 'inline'>): BlockSpec<TType, TProps, 'inline'> {
	const { render } = spec.implementation;
	return {
		...spec,
		implementation: {
			...spec.implementation,
			render(block, editor) {
				if (this.renderType !== 'nodeView' || !editor.isEditable || block.props.isToggleable === false) {
					return render.call(this, block, editor);
				}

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
						nodeView.destroy?.();
					},
				};
			},
		},
	};
}
