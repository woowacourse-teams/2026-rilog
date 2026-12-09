import { codeBlockOptions } from '@blocknote/code-block';
import {
	BlockNoteSchema,
	createCodeBlockSpec,
	createHeadingBlockSpec,
	createToggleListItemBlockSpec,
} from '@blocknote/core';
import { withMultiColumn } from '@blocknote/xl-multi-column';
import { createHighlighter } from 'shiki';

import type { CodeBlockOptions } from '@blocknote/core';

import { moveSelectionToCollapsedToggleTitle } from './open-new-toggles';

const LIGHT_CODE_BLOCK_OPTIONS = {
	...codeBlockOptions,
	defaultLanguage: 'text',
	createHighlighter: () => createHighlighter({ langs: [], themes: ['github-light'] }),
} satisfies CodeBlockOptions;

export const POST_WRITE_SCHEMA = withMultiColumn(
	BlockNoteSchema.create().extend({
		blockSpecs: {
			codeBlock: createCodeBlockSpec(LIGHT_CODE_BLOCK_OPTIONS),
			heading: moveSelectionToCollapsedToggleTitle(createHeadingBlockSpec({ levels: [1, 2, 3, 4] })),
			toggleListItem: moveSelectionToCollapsedToggleTitle(createToggleListItemBlockSpec()),
		},
	}),
);

export type PostWriteBlockNoteEditor = typeof POST_WRITE_SCHEMA.BlockNoteEditor;
