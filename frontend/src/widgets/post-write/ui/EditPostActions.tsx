import { useLayoutEffect, useRef, useState } from 'react';

import type { PostCategory } from '@/domains/post/model/post';
import type { PostWriteEditorContext } from '@/features/post-write/model/post-editor';
import WritePublishActionBar from '@/features/post-write/ui/WritePublishActionBar';

interface EditPostActionsProps {
	editor: PostWriteEditorContext;
	prepareSettings: () => Promise<PostCategory | null>;
}

export default function EditPostActions({ editor, prepareSettings }: EditPostActionsProps) {
	const [isRefreshing, setIsRefreshing] = useState(false);
	const latestEditor = useRef(editor);
	useLayoutEffect(() => {
		latestEditor.current = editor;
	}, [editor]);

	const handleOpen = () => {
		setIsRefreshing(true);
		void prepareSettings()
			.then(
				(category) => latestEditor.current.openPublishSettings(category),
				() => latestEditor.current.openPublishSettings(),
			)
			.finally(() => setIsRefreshing(false));
	};
	return (
		<WritePublishActionBar
			isPublishReady={editor.isEditorReady && !editor.isMediaImporting && !isRefreshing}
			publishLabel="수정"
			onPublish={handleOpen}
		/>
	);
}
