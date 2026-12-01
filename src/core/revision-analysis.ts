import type { TextSpan } from './revision-protection';

type TokenKind = 'word' | 'number' | 'punctuation' | 'formatting';
type PartOfSpeech = 'pronoun' | 'determiner' | 'auxiliary' | 'conjunction' | 'other';

export interface RevisionToken extends TextSpan {
	text: string;
	normalized: string;
	kind: TokenKind;
	partOfSpeech?: PartOfSpeech;
}

export interface RevisionLine {
	text: string;
	visible: string;
	offset: number;
	paragraph: number;
	sentences: TextSpan[];
	tokens: RevisionToken[];
}

const PRONOUNS = new Set(['i', 'me', 'we', 'us', 'they', 'them', 'he', 'him', 'she', 'her', 'it', 'you', 'this', 'that']);
const DETERMINERS = new Set(['a', 'an', 'the', 'these', 'those', 'each', 'every']);
const AUXILIARIES = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'have', 'has', 'had', 'did', 'do', 'does', 'may', 'might', 'could', 'would', 'should']);
const CONJUNCTIONS = new Set(['and', 'or', 'but', 'although', 'because', 'if', 'unless', 'while']);
const WORD = /^[\p{L}\p{M}]/u;

export function tokenizeRevision(text: string): RevisionToken[] {
	return Array.from(text.matchAll(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\p{N}+(?:[.,]\p{N}+)*%?|[\s\0]+|[^\s\0]/gu), (match) => {
		const value = match[0];
		const normalized = value.toLowerCase();
		const kind = WORD.test(value) ? 'word'
			: /^\p{N}/u.test(value) ? 'number'
			: /^[\s*_#~`[\]\0]+$/.test(value) ? 'formatting' : 'punctuation';
		let partOfSpeech: PartOfSpeech | undefined;
		if (kind === 'word') {
			partOfSpeech = PRONOUNS.has(normalized) ? 'pronoun'
				: DETERMINERS.has(normalized) ? 'determiner'
				: AUXILIARIES.has(normalized) ? 'auxiliary'
				: CONJUNCTIONS.has(normalized) ? 'conjunction' : 'other';
		}
		return { start: match.index, end: match.index + value.length, text: value, normalized, kind, partOfSpeech };
	});
}

function sentenceSpans(line: string): TextSpan[] {
	const result: TextSpan[] = [];
	let start = 0;
	for (const match of line.matchAll(/[.!?]+(?:[”"’')\]]+)?(?=[ \t]|$)/g)) {
		const end = match.index + match[0].length;
		result.push({ start, end });
		start = end;
	}
	if (start < line.length) result.push({ start, end: line.length });
	return result;
}

export function analyzeRevision(text: string, locks: readonly TextSpan[]): RevisionLine[] {
	const lines: RevisionLine[] = [];
	let paragraph = 0;
	let previousEnd = 0;
	let firstLock = 0;
	for (const match of text.matchAll(/[^\r\n]+/g)) {
		const line = match[0];
		if (!line.trim()) continue;
		const offset = match.index;
		const breaks = text.slice(previousEnd, offset).match(/\r\n|\n|\r/g)?.length ?? 0;
		if (lines.length && breaks > 1) paragraph++;
		const end = offset + line.length;
		while (locks[firstLock] && locks[firstLock]!.end <= offset) firstLock++;
		let visible = '';
		let cursor = offset;
		for (let index = firstLock; index < locks.length; index++) {
			const lock = locks[index]!;
			if (lock.start >= end) break;
			const start = Math.max(cursor, lock.start);
			const through = Math.min(end, lock.end);
			visible += text.slice(cursor, start) + '\0'.repeat(through - start);
			cursor = through;
		}
		visible += text.slice(cursor, end);
		lines.push({ text: line, visible, offset, paragraph, sentences: sentenceSpans(visible), tokens: tokenizeRevision(visible) });
		previousEnd = end;
	}
	return lines;
}

export function findAmbiguousReferences(lines: readonly RevisionLine[]): boolean {
	let previousSentence = '';
	let paragraph = -1;
	for (const line of lines) {
		if (line.paragraph !== paragraph) previousSentence = '';
		paragraph = line.paragraph;
		for (const span of line.sentences) {
			const sentence = line.visible.slice(span.start, span.end).trim();
			if (/^(?:It|This|They) (?:is|are|was|were|has|have|also|then)\b/.test(sentence)
				&& /\b(?:the|a|an) [a-z-]+ and (?:the|a|an) [a-z-]+\b/i.test(previousSentence)) return true;
			previousSentence = sentence;
		}
	}
	return false;
}
