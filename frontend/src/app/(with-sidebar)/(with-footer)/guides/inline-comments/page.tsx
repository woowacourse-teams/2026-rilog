import type { Metadata } from 'next';

import { APP_ROUTES, buildPostDetailPath } from '@/shared/routes/app-routes';
import { createSocialMetadata, DEFAULT_OG_IMAGE, SITE_NAME } from '@/shared/seo/create-social-metadata';

const title = '문장 댓글 사용 가이드';
const description =
	'리로그에서 글의 특정 문장에 댓글을 다는 방법을 알아보세요. PC와 모바일에서 문장을 선택하는 방법과 실제 댓글 예시를 확인할 수 있습니다.';
const linkClassName =
	'inline-flex min-h-11 items-center rounded-sm font-semibold text-brand-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring';

export const metadata: Metadata = {
	title,
	description,
	alternates: { canonical: APP_ROUTES.inlineCommentGuide },
	...createSocialMetadata({
		title: `${title} | ${SITE_NAME}`,
		description,
		image: DEFAULT_OG_IMAGE,
		type: 'website',
		url: APP_ROUTES.inlineCommentGuide,
	}),
};

export default function InlineCommentGuidePage() {
	return (
		<main className="mx-auto max-w-3xl px-6 pt-10 text-text-primary sm:px-10 sm:pt-16">
			<header className="border-b border-border-default pb-8">
				<h1 className="text-title-2 font-bold break-keep sm:text-title-1">{title}</h1>
				<p className="mt-4 max-w-xl text-body-1 leading-7 text-text-secondary">
					리로그에서는 글의 특정 문장을 선택해 그 자리에 댓글을 남길 수 있어요. 질문이나 의견이 어떤 문장에 관한 것인지
					글을 읽는 사람도 함께 확인할 수 있습니다.
				</p>
			</header>

			<section aria-labelledby="write-comment" className="mt-8">
				<h2 id="write-comment" className="text-title-3 font-semibold">
					문장에 댓글 남기기
				</h2>
				<p className="mt-3 text-body-2 leading-7 text-text-secondary">댓글을 작성하려면 로그인해 주세요.</p>
				<ol className="mt-4 list-decimal space-y-2 pl-6 text-body-2 leading-7">
					<li>
						<strong>PC</strong>에서는 본문을 드래그하고, <strong>모바일</strong>에서는 글자를 꾹 눌러 선택 범위를
						조절하세요.
					</li>
					<li>선택한 문장 옆에 나타나는 + 버튼(댓글 추가)을 누르세요.</li>
					<li>
						댓글을 입력하고 <strong>작성</strong>을 누르세요.
					</li>
				</ol>
			</section>

			<section aria-labelledby="read-comments" className="mt-8">
				<h2 id="read-comments" className="text-title-3 font-semibold">
					댓글이 달린 문장 찾아보기
				</h2>
				<p className="mt-3 text-body-2 leading-7 text-text-secondary">
					글의 전체 댓글을 열고, 확인할 인용 문장을 펼친 뒤 <strong>본문으로 이동</strong>을 누르세요. 모바일에서는 화면
					오른쪽 아래의 댓글 버튼으로 전체 댓글을 열 수 있습니다.
				</p>
				<div className="mt-4 flex flex-wrap gap-x-6">
					<a className={linkClassName} href={buildPostDetailPath('rilog', '523')}>
						실제 문장 댓글 예시 보기
					</a>
					<a className={linkClassName} href={buildPostDetailPath('official', '367')}>
						모바일 댓글 업데이트 안내 보기
					</a>
				</div>
			</section>
		</main>
	);
}
