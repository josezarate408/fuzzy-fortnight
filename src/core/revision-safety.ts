import { tokenizeRevision } from './revision-analysis';
import { purposeOpening } from './section-clarity';
import type { RevisionEdit } from './revision';
import { QUALIFICATION_PATTERN } from './revision-protection';
import type { TextSpan } from './revision-protection';

interface CandidateQuality {
	grammar: number;
	clarity: number;
	naturalness: number;
	similarity: number;
}

const WRITTEN_NUMBER = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand|million|billion)\b/gi;
const STRUCTURAL_WORDS = new Set(['although', 'but', 'however', 'and', 'by', 'was', 'were']);
const PRONOUN_EQUIVALENTS: Record<string, string> = { me: 'i', us: 'we', them: 'they' };
const FORMATTING = /[`*_#~[\]{}<>"“”]/g;

function sameMatches(first: string, second: string, pattern: RegExp): boolean {
	const before = Array.from(first.matchAll(pattern), (match) => match[0]);
	const after = Array.from(second.matchAll(pattern), (match) => match[0]);
	return before.length === after.length && before.every((value, index) => value === after[index]);
}

function contentWords(text: string, structural = false): string[] {
	const words = tokenizeRevision(text).filter((token) => token.kind === 'word').map((token) => token.normalized);
	return structural ? words.filter((word) => !STRUCTURAL_WORDS.has(word)).map((word) => PRONOUN_EQUIVALENTS[word] ?? word) : words;
}

function retention(before: string[], after: string[]): number {
	const counts = new Map<string, number>();
	for (const word of before) counts.set(word, (counts.get(word) ?? 0) + 1);
	let shared = 0;
	for (const word of after) {
		const count = counts.get(word) ?? 0;
		if (count > 0) {
			shared++;
			counts.set(word, count - 1);
		}
	}
	return Math.max(before.length, after.length) ? shared / Math.max(before.length, after.length) : 1;
}

function assess(edit: RevisionEdit): CandidateQuality | null {
	const { original, replacement, kind } = edit;
	if (/[\r\n]/.test(original + replacement)) return null;
	if (!sameMatches(original, replacement, /\p{N}+(?:[.,]\p{N}+)*%?/gu)
		|| !sameMatches(original, replacement, WRITTEN_NUMBER)
		|| !sameMatches(original, replacement, QUALIFICATION_PATTERN)
		|| !sameMatches(original, replacement, /\bwould\b/gi)
		|| !sameMatches(original, replacement, FORMATTING)
		|| !sameMatches(original, replacement, /[!?]/g)) return null;

	const structural = kind === 'Sentence restructuring';
	const similarity = retention(contentWords(original, structural), contentWords(replacement, structural));
	// Structural rules may move existing words and change approved connectors
	// or agent case. They cannot supply or discard other content words.
	if (edit.rule === 'purpose-opening') {
		if (kind !== 'Sentence restructuring' || purposeOpening(original) !== replacement) return null;
	} else if (structural && similarity < 1) {
		return null;
	}
	if (kind === 'Punctuation' && similarity < 1) return null;

	const grammar = edit.confidence === 'High' ? 3 : 0;
	const clarity = structural || kind === 'Repetition removal' || kind === 'Reference clarification' ? 3
		: kind === 'Clarity' || kind === 'Transition improvement' ? 2 : 1;
	const naturalness = kind === 'Vocabulary' ? 1 : /[ \t]{2,}|[,.!?]{2,}/.test(replacement) ? 1 : 2;
	return { grammar, clarity, naturalness, similarity };
}

export function revisionScore(edit: RevisionEdit): number | null {
	const quality = assess(edit);
	return quality ? quality.grammar * 10 + quality.clarity * 4 + quality.naturalness * 2 + quality.similarity : null;
}

export function selectRevisionEdits(base: readonly RevisionEdit[], candidates: readonly RevisionEdit[]): RevisionEdit[] {
	const result = [...base];
	const ranked = candidates.flatMap((edit, order) => {
		const score = revisionScore(edit);
		return score === null ? [] : [{ edit, score, order }];
	}).sort((a, b) => b.score - a.score || a.edit.start - b.edit.start || a.order - b.order);

	for (const { edit } of ranked) {
		let lower = 0;
		let upper = result.length;
		while (lower < upper) {
			const middle = (lower + upper) >>> 1;
			if (result[middle]!.start < edit.start) lower = middle + 1;
			else upper = middle;
		}
		const previous = result[lower - 1];
		if (previous && previous.end > edit.start) continue;
		let through = lower;
		while (result[through] && result[through]!.start < edit.end) through++;
		if (through > lower) {
			const enclosed = result.slice(lower, through);
			// A purpose opening can carry forward the exact section-name edit.
			if (edit.rule !== 'purpose-opening' || enclosed.some((inner) =>
				inner.rule !== 'section-name' || inner.end > edit.end || !edit.replacement.includes(inner.replacement))) continue;
		}
		result.splice(lower, through - lower, edit);
	}
	return result;
}

export function preservesProtectedSpans(
	source: string, result: string, edits: readonly RevisionEdit[], spans: readonly TextSpan[],
): boolean {
	let shift = 0;
	let editIndex = 0;
	const attached = (char: string) => /[\p{L}\p{M}\p{N}_]/u.test(char);
	for (const span of spans) {
		while (edits[editIndex] && edits[editIndex]!.end <= span.start) {
			const edit = edits[editIndex++]!;
			shift += edit.replacement.length - (edit.end - edit.start);
		}
		const next = edits[editIndex];
		if (next && next.start < span.end) return false;
		const start = span.start + shift;
		const end = span.end + shift;
		if (source.slice(span.start, span.end) !== result.slice(start, end)) return false;
		if (attached(source.charAt(span.start)) && attached(source.charAt(span.start - 1)) !== attached(result.charAt(start - 1))) return false;
		if (attached(source.charAt(span.end - 1)) && attached(source.charAt(span.end)) !== attached(result.charAt(end))) return false;
	}
	return true;
}
