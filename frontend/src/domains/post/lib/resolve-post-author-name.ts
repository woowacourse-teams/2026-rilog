interface PostAuthorNames {
	nickname?: string | null;
	name?: string | null;
}

export const resolvePostAuthorName = ({ nickname, name }: PostAuthorNames) => {
	const authorName = nickname || name;
	return authorName ? { nickname: authorName, hasName: true } : { nickname: '알 수 없음', hasName: false };
};
