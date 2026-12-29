'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import MermaidCodeBlockPreviewController from '@/shared/ui/mermaid-diagram/MermaidCodeBlockPreviewController';

import { saveRecentCodeLanguage } from '../lib/recent-code-language';

interface CodeLanguageDropdownControllerProps {
	editor: {
		domElement?: HTMLElement;
		focus: () => void;
	};
}

interface CodeLanguageDropdownProps {
	languageSelect: HTMLSelectElement;
	focusEditor: () => void;
}

interface LanguageOption {
	label: string;
	value: string;
}

const CODE_LANGUAGE_SELECT_SELECTOR = '.bn-block-content[data-content-type="codeBlock"] > div > select';

const getLanguageOptions = (languageSelect: HTMLSelectElement): LanguageOption[] =>
	Array.from(languageSelect.options, ({ text, value }) => ({ label: text, value }));

function CodeLanguageDropdown({ languageSelect, focusEditor }: CodeLanguageDropdownProps) {
	const listboxId = useId();
	const languageSelectRef = useRef(languageSelect);
	const rootRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
	const [isOpen, setIsOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [selectedValue, setSelectedValue] = useState(languageSelect.value);
	const languageOptions = getLanguageOptions(languageSelect);
	const selectedLabel = languageOptions.find(({ value }) => value === selectedValue)?.label ?? selectedValue;
	const filteredOptions = languageOptions.filter(({ label, value }) =>
		[label, value].some((text) => text.toLowerCase().includes(query.toLowerCase())),
	);
	useEffect(() => {
		const handleChange = () => {
			setSelectedValue(languageSelect.value);
			saveRecentCodeLanguage(languageSelect.value);
		};
		languageSelect.addEventListener('change', handleChange);
		return () => languageSelect.removeEventListener('change', handleChange);
	}, [languageSelect]);
	useEffect(() => {
		if (!isOpen) return;
		searchRef.current?.focus();
		const handleOutside = (event: PointerEvent) => {
			if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setIsOpen(false);
		};
		document.addEventListener('pointerdown', handleOutside);
		return () => document.removeEventListener('pointerdown', handleOutside);
	}, [isOpen]);
	const openSearch = () => {
		setQuery('');
		setIsOpen(true);
	};
	const selectLanguage = (value: string) => {
		languageSelectRef.current.value = value;
		languageSelectRef.current.dispatchEvent(new Event('change', { bubbles: true }));
		setSelectedValue(value);
		setIsOpen(false);
		requestAnimationFrame(focusEditor);
	};
	const focusOption = (index: number) => {
		const option = optionRefs.current[index];
		option?.focus({ preventScroll: true });
		option?.scrollIntoView?.({ block: 'nearest' });
	};
	return (
		<div
			className="post-write-code-language"
			contentEditable={false}
			ref={rootRef}
			onKeyDown={(event) => {
				if (isOpen) event.stopPropagation();
				if (event.key === 'Escape' && isOpen) {
					event.preventDefault();
					event.stopPropagation();
					setIsOpen(false);
					triggerRef.current?.focus();
				}
			}}
		>
			<button
				type="button"
				ref={triggerRef}
				className="post-write-code-language-trigger"
				aria-controls={listboxId}
				aria-expanded={isOpen}
				aria-haspopup="listbox"
				aria-label={`코드 언어: ${selectedLabel}`}
				onClick={() => (isOpen ? setIsOpen(false) : openSearch())}
				onKeyDown={(event) => {
					if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						openSearch();
					}
				}}
			>
				{selectedLabel}
			</button>
			{isOpen && (
				<div className="post-write-code-language-listbox">
					<input
						ref={searchRef}
						className="post-write-code-language-search"
						aria-label="코드 언어 검색"
						aria-controls={listboxId}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing) return;
							if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
								event.preventDefault();
								focusOption(event.key === 'ArrowDown' ? 0 : filteredOptions.length - 1);
							} else if (event.key === 'Tab' && !event.shiftKey && filteredOptions.length > 0) {
								event.preventDefault();
								focusOption(0);
							} else if (event.key === 'Enter') {
								event.preventDefault();
								if (query.trim() && filteredOptions[0]) {
									selectLanguage(filteredOptions[0].value);
								}
							}
						}}
					/>
					{filteredOptions.length === 0 && (
						<div className="post-write-code-language-empty" role="status">
							검색 결과가 없습니다.
						</div>
					)}
					<div id={listboxId} role="listbox" aria-label="코드 언어" tabIndex={-1}>
						{filteredOptions.map(({ label, value }, index) => (
							<button
								type="button"
								key={value}
								ref={(element) => {
									optionRefs.current[index] = element;
								}}
								className="post-write-code-language-option"
								role="option"
								aria-selected={value === selectedValue}
								onClick={() => selectLanguage(value)}
								onKeyDown={(event) => {
									if (event.key === 'Enter' || event.key === ' ') {
										event.preventDefault();
										selectLanguage(value);
									} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
										event.preventDefault();
										const nextIndex = index + (event.key === 'ArrowDown' ? 1 : -1);
										if (nextIndex >= 0 && nextIndex < filteredOptions.length) focusOption(nextIndex);
									} else if (event.key === 'Tab') {
										const nextIndex = index + (event.shiftKey ? -1 : 1);
										if (nextIndex < 0 || nextIndex >= filteredOptions.length) return;
										event.preventDefault();
										focusOption(nextIndex);
									} else if (event.key === 'Home' || event.key === 'End') {
										event.preventDefault();
										focusOption(event.key === 'Home' ? 0 : filteredOptions.length - 1);
									}
								}}
							>
								{label}
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	);
}

export default function CodeLanguageDropdownController({ editor }: CodeLanguageDropdownControllerProps) {
	const [languageSelects, setLanguageSelects] = useState<HTMLSelectElement[]>([]);

	useEffect(() => {
		const editorElement = editor.domElement;
		if (editorElement === undefined) {
			return;
		}
		let managedLanguageSelects: HTMLSelectElement[] = [];

		const updateLanguageSelects = () => {
			const nextLanguageSelects = Array.from(
				editorElement.querySelectorAll<HTMLSelectElement>(CODE_LANGUAGE_SELECT_SELECTOR),
			);
			managedLanguageSelects = nextLanguageSelects;
			nextLanguageSelects.forEach((languageSelect) => {
				languageSelect.dataset.codeLanguageNative = '';
				languageSelect.setAttribute('aria-hidden', 'true');
				languageSelect.tabIndex = -1;
			});
			setLanguageSelects((currentLanguageSelects) => {
				const hasSameSelects =
					currentLanguageSelects.length === nextLanguageSelects.length &&
					currentLanguageSelects.every((languageSelect, index) => languageSelect === nextLanguageSelects[index]);

				return hasSameSelects ? currentLanguageSelects : nextLanguageSelects;
			});
		};

		updateLanguageSelects();
		const observer = new MutationObserver(updateLanguageSelects);
		observer.observe(editorElement, { childList: true, subtree: true });

		return () => {
			observer.disconnect();
			managedLanguageSelects.forEach((languageSelect) => {
				delete languageSelect.dataset.codeLanguageNative;
				languageSelect.removeAttribute('aria-hidden');
				languageSelect.removeAttribute('tabindex');
			});
		};
	}, [editor]);

	return (
		<>
			<MermaidCodeBlockPreviewController
				container={editor.domElement}
				debounceMs={300}
				label="Mermaid 다이어그램 미리보기"
			/>
			{languageSelects.map((languageSelect, index) => {
				const portalTarget = languageSelect.parentElement;
				if (portalTarget === null) {
					return null;
				}

				const blockId = languageSelect.closest<HTMLElement>('.bn-block-outer[data-id]')?.dataset.id;
				return createPortal(
					<CodeLanguageDropdown languageSelect={languageSelect} focusEditor={() => editor.focus()} />,
					portalTarget,
					blockId ?? `code-language-${index}`,
				);
			})}
		</>
	);
}
