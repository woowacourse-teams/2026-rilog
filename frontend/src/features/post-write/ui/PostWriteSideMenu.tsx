import { getBlockInfo, getNodeById } from '@blocknote/core';
import { SideMenuExtension, SuggestionMenu } from '@blocknote/core/extensions';
import {
	AddBlockButton,
	BlockColorsItem,
	DragHandleButton,
	DragHandleMenu,
	SideMenu,
	TableColumnHeaderItem,
	TableRowHeaderItem,
	useBlockNoteEditor,
	useComponentsContext,
	useDictionary,
	useExtension,
	useExtensionState,
} from '@blocknote/react';
import { useShadCNComponentsContext } from '@blocknote/shadcn';
import { useRef } from 'react';

import type { SideMenuProps } from '@blocknote/react';

import { finishKeyboardEdit, hasVisibleChildren, isToggle } from '../lib/editor-keyboard';
import { getImageRowAddAction } from '../lib/image-row';
import { POST_WRITE_SCHEMA } from '../lib/post-write-schema';

function PostWriteDragHandleMenu() {
	const editor = useBlockNoteEditor(POST_WRITE_SCHEMA);
	const components = useComponentsContext();
	const dropdown = useShadCNComponentsContext()?.DropdownMenu;
	const { drag_handle: labels } = useDictionary();
	const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
	const restoreEditorFocus = useRef(false);

	if (!components || !dropdown || !block) return <DragHandleMenu />;

	const removeBlocks = () => {
		const selected = editor.getSelection()?.blocks;
		const blocksToRemove = selected?.some(({ id }) => id === block.id) ? selected : [block];
		const parent = editor.getParentBlock(block.id);
		const parentNode = parent && getNodeById(parent.id, editor.prosemirrorState.doc);
		const parentInfo = parentNode && getBlockInfo(parentNode);
		const emptiesOpenedToggle =
			parent &&
			parentInfo?.isBlockContainer &&
			isToggle(parentInfo) &&
			hasVisibleChildren(parentInfo, editor.prosemirrorView) &&
			parent.children.length === blocksToRemove.length &&
			parent.children.every((child) => blocksToRemove.some(({ id }) => id === child.id));

		if (!emptiesOpenedToggle) {
			editor.removeBlocks(blocksToRemove);
			return;
		}

		editor.transact((tr) => {
			editor.removeBlocks(blocksToRemove);
			editor.setTextCursorPosition(parent.id, 'end');
			finishKeyboardEdit(tr);
			restoreEditorFocus.current = true;
		});
	};

	return (
		<dropdown.DropdownMenuContent
			className="bn-menu-dropdown bn-drag-handle-menu"
			container={editor.portalElement}
			finalFocus={() => {
				if (!restoreEditorFocus.current) return true;
				restoreEditorFocus.current = false;
				return editor.domElement ?? true;
			}}
		>
			<components.Generic.Menu.Item className="bn-menu-item" onClick={removeBlocks}>
				{labels.delete_menuitem}
			</components.Generic.Menu.Item>
			<BlockColorsItem>{labels.colors_menuitem}</BlockColorsItem>
			<TableRowHeaderItem>{labels.header_row_menuitem}</TableRowHeaderItem>
			<TableColumnHeaderItem>{labels.header_column_menuitem}</TableColumnHeaderItem>
		</dropdown.DropdownMenuContent>
	);
}

export default function PostWriteSideMenu({ dragHandleMenu }: SideMenuProps) {
	const editor = useBlockNoteEditor(POST_WRITE_SCHEMA);
	const components = useComponentsContext();
	const dictionary = useDictionary();
	const suggestionMenu = useExtension(SuggestionMenu, { editor });
	const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
	const addAction = block === undefined ? { kind: 'default' as const } : getImageRowAddAction(editor, block.id);

	const addBlockAfterRow = () => {
		if (addAction.kind !== 'after-row') return;
		const row = editor.getBlock(addAction.rowId);
		if (row?.type !== 'columnList') return;
		const paragraph = editor.insertBlocks([{ type: 'paragraph' }], row, 'after')[0];
		editor.setTextCursorPosition(paragraph);
		suggestionMenu.openSuggestionMenu('/');
	};

	if (!components) return null;
	return (
		<SideMenu dragHandleMenu={dragHandleMenu}>
			{addAction.kind === 'default' ? (
				<AddBlockButton />
			) : addAction.kind === 'after-row' ? (
				<components.SideMenu.Button
					className="bn-button"
					label={dictionary.side_menu.add_block_label}
					onClick={addBlockAfterRow}
					icon={
						<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none">
							<path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
						</svg>
					}
				/>
			) : null}
			<DragHandleButton dragHandleMenu={dragHandleMenu ?? PostWriteDragHandleMenu} />
		</SideMenu>
	);
}
