'use client';

import type { PostWriteWorkspaceState } from '../hooks/use-post-write-workspace';
import type { ComponentType, ReactNode } from 'react';

import { POST_THUMBNAIL_FALLBACK_URL } from '@/domains/post/lib/post-thumbnail';
import type {
	PostEditorProps as PostBodyEditorProps,
	PostWriteEditorContext,
	UploadPostBodyFile,
} from '@/features/post-write/model/post-editor';
import type { EditorDocument, PostPublishCologOption } from '@/features/post-write/model/post-publication';
import DynamicBlockNoteEditor from '@/features/post-write/ui/DynamicBlockNoteEditor';
import PostBodyField from '@/features/post-write/ui/PostBodyField';
import PostTitleField from '@/features/post-write/ui/PostTitleField';
import PublishSettingsModal from '@/features/post-write/ui/PublishSettingsModal';

interface PostEditorProps {
	children: (editor: PostWriteEditorContext) => ReactNode;
	cologOptions: PostPublishCologOption[];
	isCologOptionsPending: boolean;
	isCologOptionsError: boolean;
	isCologOptionsRefetching: boolean;
	userSlug: string | null;
	isCategoryEditable: boolean;
	workspace: PostWriteWorkspaceState;
	uploadFile: UploadPostBodyFile;
	editorComponent?: ComponentType<PostBodyEditorProps>;
	initialDocument?: EditorDocument;
	onCologOptionsRefetch: () => void;
}

export default function PostEditor({
	children,
	cologOptions,
	isCologOptionsPending,
	isCologOptionsError,
	isCologOptionsRefetching,
	userSlug,
	isCategoryEditable,
	workspace,
	uploadFile,
	editorComponent = DynamicBlockNoteEditor,
	initialDocument,
	onCologOptionsRefetch,
}: PostEditorProps) {
	const { isDirty, document: postDocument, publication } = workspace;

	return (
		<div className="min-h-dvh bg-background text-text-primary">
			{children({
				isEditorReady: postDocument.isEditorReady,
				isDirty,
				isMediaImporting: postDocument.isMediaImporting,
				prepareDocument: postDocument.prepare,
				markClean: postDocument.markClean,
				openPublishSettings: publication.open,
			})}

			<main className="mx-auto w-[calc(100%-3rem)] max-w-2xl pt-10 pb-[calc(6.5rem+env(safe-area-inset-bottom))] min-[512px]:pb-10 sm:py-16">
				<div className="min-h-136">
					<PostTitleField
						value={postDocument.title}
						error={postDocument.errors.title}
						inputRef={postDocument.titleRef}
						onChange={postDocument.handleTitleChange}
						onEnter={() => postDocument.editorRef.current?.focus()}
					/>
					<div className="my-7 h-px bg-border-default" />
					<PostBodyField
						editorComponent={editorComponent}
						editorRef={postDocument.editorRef}
						initialBlocks={initialDocument?.blocks}
						error={postDocument.errors.body}
						onReady={postDocument.handleEditorReady}
						onChange={postDocument.handleEditorChange}
						onMediaImportingChange={postDocument.handleMediaImportingChange}
						uploadFile={uploadFile}
					/>
				</div>
			</main>

			<PublishSettingsModal
				open={publication.isModalOpen}
				postTitle={publication.document?.title ?? postDocument.title.trim()}
				settings={publication.settings}
				selectedImageUrl={publication.representativeImagePreviewUrl}
				bodyBlocks={publication.document?.blocks ?? []}
				defaultImageUrl={POST_THUMBNAIL_FALLBACK_URL}
				cologOptions={cologOptions}
				isCologOptionsPending={isCologOptionsPending}
				isCologOptionsError={isCologOptionsError}
				isCologOptionsRefetching={isCologOptionsRefetching}
				userSlug={userSlug}
				isCategoryEditable={isCategoryEditable}
				isCategoryRequired={publication.isCategoryRequired}
				isCategoryPending={publication.isCategoryPending}
				cologError={publication.cologError}
				publishError={publication.publishError}
				isPublishing={publication.isPublishing}
				onClose={publication.close}
				onCategoryChange={publication.handleCategoryChange}
				onTargetBlogChange={publication.handleTargetBlogChange}
				onChapterChange={publication.handleChapterChange}
				onImageChange={publication.handleImageChange}
				onCologOptionsRefetch={onCologOptionsRefetch}
				onPublish={(targetBlogType) => void publication.publish(targetBlogType)}
			/>
		</div>
	);
}
