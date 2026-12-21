'use client';

import { useState } from 'react';

import type { ComponentType } from 'react';

import type { PostEditorProps, UploadPostBodyFile } from '@/features/post-write/model/post-editor';
import type { EditorDocument, PublicationSettings, PublishPost } from '@/features/post-write/model/post-publication';

import { useUpdatePublishedPost } from '../hooks/use-post-publishers';

import EditPostActions from './EditPostActions';
import PostWriteWorkspace from './PostWriteWorkspace';

interface EditPostControllerProps {
	postId: number;
	refreshCategory?: () => Promise<PublicationSettings['category'] | undefined>;
	initialDocument: EditorDocument;
	initialPublicationSettings: PublicationSettings;
	publishPost?: PublishPost;
	editorComponent?: ComponentType<PostEditorProps>;
	uploadFile?: UploadPostBodyFile;
	navigate?: (href: string) => void;
}

export default function EditPostController({
	postId,
	refreshCategory,
	initialDocument,
	initialPublicationSettings,
	publishPost,
	editorComponent,
	uploadFile,
	navigate,
}: EditPostControllerProps) {
	const [document] = useState(initialDocument);
	const [settings, setSettings] = useState(initialPublicationSettings);
	const updatePost = useUpdatePublishedPost(postId, settings.category);

	return (
		<PostWriteWorkspace
			publishPost={publishPost ?? updatePost}
			initialDocument={document}
			initialPublicationSettings={settings}
			categoryEditor={{
				refresh: refreshCategory,
				onRefresh: (category) => setSettings((current) => ({ ...current, category })),
			}}
			editorComponent={editorComponent}
			uploadFile={uploadFile}
			navigate={navigate}
		>
			{(editor) => <EditPostActions editor={editor} />}
		</PostWriteWorkspace>
	);
}
