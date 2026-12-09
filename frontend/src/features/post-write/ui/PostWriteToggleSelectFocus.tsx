import { useBlockNoteEditor } from '@blocknote/react';
import { ShadCNDefaultComponents } from '@blocknote/shadcn';
import { createContext, useContext, useRef } from 'react';

import type { ComponentProps, RefObject } from 'react';

import { isToggleContent } from '../lib/editor-keyboard';

const defaultSelect = ShadCNDefaultComponents.Select;
const returnFocusToEditorContext = createContext<RefObject<boolean> | null>(null);

function ToggleSelect<TValue, TMultiple extends boolean | undefined = false>({
	children,
	onValueChange,
	onOpenChange,
	...props
}: ComponentProps<typeof defaultSelect.Select<TValue, TMultiple>>) {
	const editor = useBlockNoteEditor();
	const returnFocus = useRef(false);

	return (
		<returnFocusToEditorContext.Provider value={returnFocus}>
			<defaultSelect.Select<TValue, TMultiple>
				{...props}
				onOpenChange={(open, details) => {
					if (open) returnFocus.current = false;
					onOpenChange?.(open, details);
				}}
				onValueChange={(value, details) => {
					const before = editor.getTextCursorPosition().block;
					onValueChange?.(value, details);
					const after = editor.getTextCursorPosition().block;
					returnFocus.current =
						!isToggleContent(before.type, before.type === 'heading' && before.props.isToggleable) &&
						isToggleContent(after.type, after.type === 'heading' && after.props.isToggleable);
				}}
			>
				{children}
			</defaultSelect.Select>
		</returnFocusToEditorContext.Provider>
	);
}

function ToggleSelectContent({ finalFocus, ...props }: ComponentProps<typeof defaultSelect.SelectContent>) {
	const editor = useBlockNoteEditor();
	const returnFocus = useContext(returnFocusToEditorContext);

	return (
		<defaultSelect.SelectContent
			{...props}
			finalFocus={(interaction) => {
				if (returnFocus?.current) return editor.domElement;
				if (typeof finalFocus === 'object') return finalFocus.current;
				return typeof finalFocus === 'function' ? finalFocus(interaction) : (finalFocus ?? true);
			}}
		/>
	);
}

const toggleSelectFocus = {
	Select: { ...defaultSelect, Select: ToggleSelect, SelectContent: ToggleSelectContent },
};

export default toggleSelectFocus;
