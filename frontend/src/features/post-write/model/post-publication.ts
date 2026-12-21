import type { CologOption } from '@/domains/blog/model/colog';
import type { PostCategory } from '@/domains/post/model/post';
import type { PostContentBlock } from '@/domains/post/model/post-content';

export interface EditorDocument {
	title: string;
	blocks: PostContentBlock[];
}

export type TargetBlog = { type: 'RILOG'; slug: string } | { type: 'COLOG'; id: number; slug: string };

export interface PostPublishChapterOption {
	value: string;
	label: string;
}

export interface PostPublishCologOption extends CologOption {
	chapters: PostPublishChapterOption[];
}

export interface PublicationSettings {
	category: PostCategory | null;
	blog: TargetBlog | null;
	chapterId: number | null;
	representativeImage: File | null;
	representativeImageUrl: string | null;
}

export interface PostWriteInitialData {
	authorId: number;
	document: EditorDocument;
	settings: PublicationSettings;
}

export interface PublishPostCommand {
	document: EditorDocument;
	settings: PublicationSettings;
}

export interface PublishPostResult {
	postId: string;
	slug: string;
}

export type PublishPost = (command: PublishPostCommand) => Promise<PublishPostResult>;
