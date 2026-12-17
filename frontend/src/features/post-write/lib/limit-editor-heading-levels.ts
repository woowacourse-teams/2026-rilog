import type { PostContentBlock } from '@/domains/post/model/post-content';

export const MAX_EDITOR_HEADING_LEVEL = 4;

/** Keep older documents editable after restricting the writing schema to H1–H4. */
export const limitEditorHeadingLevels = (blocks: PostContentBlock[]): PostContentBlock[] =>
	blocks.map((block) => {
		const children = block.children.length > 0 ? limitEditorHeadingLevels(block.children) : block.children;
		if (block.type === 'heading' && block.props.level > MAX_EDITOR_HEADING_LEVEL) {
			return { ...block, props: { ...block.props, level: MAX_EDITOR_HEADING_LEVEL }, children };
		}

		return children === block.children ? block : { ...block, children };
	});
