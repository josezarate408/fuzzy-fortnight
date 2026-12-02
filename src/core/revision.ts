import { protectedSpans, QUALIFICATION_PATTERN } from './revision-protection';
import { analyzeRevision, findAmbiguousReferences } from './revision-analysis';
import { preservesProtectedSpans, selectRevisionEdits } from './revision-safety';
import { correctAcademicGrammar } from './academic-grammar';
import { contextualWording } from './revision-wording';
import { purposeOpeningEdits, sectionNameEdits } from './section-clarity';
import type { TextSpan } from './revision-protection';
import type { BankEntry } from './types';

export const REVISION_LEVELS = ['Light', 'Moderate', 'Substantial'] as const;
export type RevisionLevel = (typeof REVISION_LEVELS)[number];
export type Confidence = 'High' | 'Medium';
type ChangeKind = 'Spelling' | 'Grammar' | 'Punctuation' | 'Repetition removal'
	| 'Sentence restructuring' | 'Transition improvement' | 'Clarity' | 'Vocabulary' | 'Reference clarification';

export interface RevisionEdit extends TextSpan {
	original: string;
	replacement: string;
	kind: ChangeKind;
	confidence: Confidence;
	rule?: 'section-name' | 'purpose-opening';
}

export interface RevisionOption {
	level: RevisionLevel;
	edits: RevisionEdit[];
	text: string;
	confidence: Confidence;
	fallback: boolean;
	ambiguousReference: boolean;
}

const DUPLICATED_WORDS = new Set(['also', 'then', 'with', 'from', 'into']);

const SUBJECT = /(?:I\b|(?:we|they|he|she|it|you)\b)/;
const AFTER_DID = new Map([
	['went', 'go'], ['took', 'take'], ['wrote', 'write'], ['chose', 'choose'],
	['made', 'make'], ['gave', 'give'], ['bought', 'buy'], ['brought', 'bring'],
]);
const SPELLING = new Map([
	['teh', 'the'], ['recieve', 'receive'], ['recieved', 'received'],
	['seperate', 'separate'], ['occured', 'occurred'], ['becuase', 'because'],
]);
const SPLIT_TRANSITIONS = new Map([
	['however', 'However'], ['nevertheless', 'Nevertheless'],
	['therefore', 'Therefore'], ['consequently', 'Consequently'],
	['in contrast', 'In contrast'], ['in addition', 'In addition'],
]);

function isSentenceStart(line: string, index: number): boolean {
	let prior = index;
	while (prior > 0 && /[ \t]/.test(line.charAt(prior - 1))) prior--;
	return prior === 0 || (prior < index && /[.!?]/.test(line.charAt(prior - 1)));
}

function capitalize(word: string): string {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

export function renderRevision(original: string, edits: readonly RevisionEdit[]): string {
	let cursor = 0;
	const segments: string[] = [];
	for (const edit of edits) {
		segments.push(original.slice(cursor, edit.start), edit.replacement);
		cursor = edit.end;
	}
	segments.push(original.slice(cursor));
	return segments.join('');
}

export function reviseText(
	text: string,
	bank: readonly BankEntry[],
	protectedPhrases = '',
	versions: Partial<Record<RevisionLevel, number>> = {},
): RevisionOption[] {
	const locked = protectedSpans(text, protectedPhrases);
	const lines = analyzeRevision(text, locked);
	const ambiguousReference = findAmbiguousReferences(lines);
	const edits: RevisionEdit[][] = [[], [], []];
	const byLevel = (rank: number) => edits[rank]!;
	let lockCursor = 0;

	function add(rank: number, start: number, original: string, replacement: string,
		kind: ChangeKind, confidence: Confidence = 'Medium', rule?: RevisionEdit['rule']): boolean {
		const end = start + original.length;
		if (original === replacement || text.slice(start, end) !== original) return false;
		for (let i = lockCursor; i < locked.length; i++) {
			const span = locked[i]!;
			if (span.start >= end) break;
			if (span.end > start) return false;
		}
		byLevel(rank).push({ start, end, original, replacement, kind, confidence, rule });
		return true;
	}

	const agreement = /\b(I|[Ww]e|[Tt]hey|[Yy]ou|[Tt]his|[Tt]hese|[Tt]hose) (has|is|are|was|were)(?= [a-z])/g;
	const pluralAgreement = /\b([Cc]ertain )(article|case|chapter|document|example|item|participant|reference|result|sample|section|source) (?=are\b|were\b|have\b)/g;
	const reflectiveContrast = / but (I|we)(?= (?:had|was|were|thought|felt|expected|assumed|wanted|needed)\b)/g;
	const exampleResponse = /, and the (?=(?:[a-z]+(?: [a-z]+)?|[A-Z]{2,}) (?:asked|gave|informed|reminded|sent|showed|told) (?:me|us)\b)/g;
	const did = /\b(?:did|didn['’]t|did not) (went|took|wrote|chose|made|gave|bought|brought)\b/g;
	const introductory = new RegExp(`(For example|For instance|In addition|As a result)( +)(?=${SUBJECT.source})`, 'g');
	const concessive = new RegExp(
		`Although (I|we|they|he|she|it|you) ([a-z]+(?: [a-z]+){1,8}), (I|we|they|he|she|it|you) ([a-z]+(?: [a-z]+){1,12})(?=\\.(?:[ \\t]|$))`,
		'g',
	);
	const passive = new RegExp(
		`The ([a-z]+(?: [a-z]+){0,5}) (?:was|were) (reviewed|completed|submitted|checked|prepared|approved|signed|recorded|measured) by (me|us)(?=\\.(?:[ \t]|$))`,
		'g',
	);
	const agents = { me: 'I', us: 'We' } as const;
	const joins = /\.([ \t]+)(However|Nevertheless|Therefore|Consequently|In contrast|In addition)(?=, (?:I|we|they|he|she|it|you)\b)/g;
	const split = /;([ \t]+)(however|nevertheless|therefore|consequently|in contrast|in addition)(?=, (?:I|we|they|he|she|it|you)\b)/g;
	const purpose = /In order to(?= [a-z]+)/g;
	const transitionPool = bank.find((entry) => entry.headword === 'for example'
		&& entry.group === 'Linking phrases')?.alternatives ?? [];
	const suggestWording = contextualWording(bank);

	const phraseContexts = new Map<string, Map<string, number>>();
	let currentParagraph = -1;
	let seenExample = false;
	for (const { text: line, visible, offset, paragraph, sentences, tokens } of lines) {
		if (paragraph !== currentParagraph) {
			currentParagraph = paragraph;
			phraseContexts.clear();
			seenExample = false;
		}
		const moderateBefore = byLevel(1).length;
		const substantialBefore = byLevel(2).length;
		while (locked[lockCursor] && locked[lockCursor]!.end <= offset) lockCursor++;

		const edit = (rank: number, at: number, original: string, replacement: string,
			kind: ChangeKind, confidence?: Confidence, rule?: RevisionEdit['rule']) =>
			add(rank, offset + at, original, replacement, kind, confidence, rule);

		for (const match of visible.matchAll(agreement)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const subject = match[1]!;
			const verb = match[2]!;
			const singular = subject.toLowerCase() === 'this';
			let replacement: string | undefined;
			if (subject === 'I') {
				if (verb === 'has') replacement = 'have';
				else if (verb === 'is' || verb === 'are') replacement = 'am';
			} else if (singular && verb === 'are') {
				replacement = 'is';
			} else if (!singular) {
				if (verb === 'has') replacement = 'have';
				else if (verb === 'is') replacement = 'are';
				else if (verb === 'was') replacement = 'were';
			}
			if (replacement) edit(0, match.index + subject.length + 1, verb, replacement, 'Grammar', 'High');
		}
		for (const match of visible.matchAll(pluralAgreement)) {
			const before = visible.slice(0, match.index);
			if (!isSentenceStart(visible, match.index) && !/\b(?:that|if|whether|when|because) $/.test(before)) continue;
			const noun = match[2]!;
			edit(0, match.index + match[1]!.length, noun, `${noun}s`, 'Grammar', 'High');
		}
		for (const match of line.matchAll(did)) {
			const verb = match[1]!;
			edit(0, match.index + match[0].length - verb.length, verb, AFTER_DID.get(verb)!, 'Grammar', 'High');
		}
		for (const match of visible.matchAll(/(?:teh|recieved?|seperate|occured|becuase)/gi)) {
			const word = match[0];
			const end = match.index + word.length;
			if (/[\p{L}\p{N}\p{M}_'’-]$/u.test(line.slice(Math.max(0, match.index - 2), match.index))
				|| /^[\p{L}\p{N}\p{M}_'’-]/u.test(line.slice(end, end + 2))) continue;
			const correction = SPELLING.get(word.toLowerCase())!;
			if (word === word.toLowerCase() || (match.index === 0 && word === capitalize(word.toLowerCase()))) {
				edit(0, match.index, word, word === word.toLowerCase() ? correction : capitalize(correction), 'Spelling', 'High');
			}
		}
		for (const match of visible.matchAll(/\b([Tt]he|[Aa]|[Aa]n) \1\b|\b(The|A|An) (the|a|an)\b/g)) {
			const article = match[1] ?? match[2]!;
			if (article.toLowerCase() !== match[0].split(' ')[1]?.toLowerCase()) continue;
			edit(0, match.index + article.length, match[0].slice(article.length), '', 'Repetition removal', 'High');
		}
		for (const match of visible.matchAll(/[a-z]([ \t]+)(?=[,.!?](?:[ \t]|$))/g)) {
			edit(0, match.index + 1, match[1]!, '', 'Punctuation', 'High');
		}

		for (let index = 0; index < tokens.length - 2; index++) {
			const first = tokens[index]!;
			const gap = tokens[index + 1]!;
			const second = tokens[index + 2]!;
			if (first.kind === 'word' && first.partOfSpeech === 'other' && DUPLICATED_WORDS.has(first.text)
				&& second.text === first.text && /^[ \t]+$/.test(gap.text)) {
				edit(0, gap.start, gap.text + second.text, '', 'Repetition removal', 'High');
			}
		}

		for (const match of visible.matchAll(introductory)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const marker = match[1]!;
			edit(0, match.index + marker.length, match[2]!, ', ', 'Punctuation', 'High');
		}
		correctAcademicGrammar(line, visible, (start, original, replacement, kind = 'Grammar') => {
			edit(0, start, original, replacement, kind, 'High');
		});
		for (const match of visible.matchAll(purpose)) {
			if (!isSentenceStart(visible, match.index)) continue;
			edit(1, match.index, match[0], 'To', 'Clarity');
		}
		for (const match of visible.matchAll(/\b(revert(?:s|ed|ing)?|combin(?:e|es|ed|ing))( back(?= to\b)| together\b)/g)) {
			const [, verb, redundant] = match;
			if (verb!.startsWith('revert') === (redundant === ' back')) {
				edit(1, match.index + verb!.length, redundant!, '', 'Repetition removal');
			}
		}
		// The preceding sentence names exactly one concrete object and
		// the following predicate can take that object as its subject.
		for (const match of visible.matchAll(/(?:^|[.!?] +)(The (?:questionnaire|survey|protocol|report|draft|manuscript|appendix)) was (?:prepared|revised|finalized|approved)\. +(This)(?= was (?:then )?(?:distributed|circulated|emailed)\b)/g)) {
			const pronoun = match[2]!;
			edit(1, match.index + match[0].length - pronoun.length, pronoun, match[1]!, 'Reference clarification');
		}

		for (const change of sectionNameEdits(visible)) {
			edit(1, change.start, change.original, change.replacement, 'Clarity', 'Medium', 'section-name');
		}
		for (const change of purposeOpeningEdits(visible)) {
			edit(2, change.start, change.original, change.replacement, 'Sentence restructuring', 'Medium', 'purpose-opening');
		}

		for (const match of visible.matchAll(reflectiveContrast)) {
			const before = visible.slice(0, match.index).split(/[.!?]/).pop() ?? '';
			if (!/^\s*(?:I was|We were) (?:surprised|pleased|relieved|disappointed|concerned|impressed|frustrated) (?:by|with|about|at) \S/.test(before)) continue;
			if (/[,;:]$|\b(?:but|not only|either|neither)\b/.test(line.slice(match.index - before.length, match.index))) continue;
			edit(1, match.index, match[0], `. However, ${match[1]!}`, 'Sentence restructuring');
		}
		for (const match of visible.matchAll(split)) {
			const marker = match[2]!;
			// If the next line also ends in an unfinished dependent
			// clause, a period could change its scope.
			const before = visible.slice(0, match.index);
			if (!/[a-z]$/i.test(before) || /(?:^|[.!?] )\s*(?:If|Unless|Although|While|Because)\b/.test(before)) continue;
			edit(1, match.index, match[0], `. ${SPLIT_TRANSITIONS.get(marker)!}`, 'Sentence restructuring');
		}

		for (const match of visible.matchAll(concessive)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const [, dependentSubject, dependent, mainSubject, main] = match;
			const clauses = `${dependent} ${main}`;
			if (/\b(?:and|or|but|if|unless|because|while|although|that|than|which|who|when|where)\b/.test(clauses)) continue;
			// Clause moves are declined when a pronoun changes its order
			// relative to a different pronoun or an explicit noun phrase.
			if (dependentSubject !== mainSubject || !/^(?:I|we|you)$/.test(dependentSubject ?? '')) continue;
			const replacement = (versions.Substantial ?? 0) % 2
				? `${capitalize(dependentSubject!)} ${dependent}. However, ${mainSubject} ${main}`
				: `${capitalize(mainSubject!)} ${main}, although ${dependentSubject} ${dependent}`;
			edit(2, match.index, match[0], replacement, 'Sentence restructuring');
		}
		for (const match of visible.matchAll(passive)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const [, object, verb, agent] = match;
			if (!object || /\b(?:and|or|of|by|with|that|which)\b/.test(object)) continue;
			edit(2, match.index, match[0], `${agents[agent as keyof typeof agents]} ${verb} the ${object}`, 'Sentence restructuring');
		}
		for (const match of line.matchAll(exampleResponse)) {
			const before = visible.slice(0, match.index).split(/[.!?]/).pop() ?? '';
			if (!/^\s*For (?:example|instance), (?:I|we) (?:[a-z]+ly )?(?:added|answered|entered|listed|recorded|reported|selected|submitted|typed|used|wrote) \S/.test(before)) continue;
			if (/[,;:].*[,;:]|\b(?:not only|either|neither)\b/.test(line.slice(match.index - before.length, match.index))) continue;
			if (visible.slice(match.index + match[0].length).match(/[.!?](?=[ \t]|$)/)?.[0] !== '.') continue;
			edit(2, match.index, match[0], '. The ', 'Sentence restructuring');
		}
		for (const match of visible.matchAll(joins)) {
			if (!/[a-z]/.test(visible.charAt(match.index - 1))) continue;
			const previous = visible.slice(0, match.index).split(/[.!?]/).pop() ?? '';
			const terminal = visible.slice(match.index + match[0].length).match(/[.!?](?=[ \t]|$)/)?.[0];
			if (terminal !== '.') continue;
			if (/^\s*(?:If|Unless|Although|While|Because)\b/.test(previous)) continue;
			edit(2, match.index, match[0], `; ${match[2]!.toLowerCase()}`, 'Sentence restructuring');
		}

		// A repeated connective can vary in an alternate version when
		// the passage already contains a structural improvement.
		const moderateStructural = byLevel(1).slice(moderateBefore).some((change) => change.kind === 'Sentence restructuring');
		const substantialStructural = byLevel(2).length > substantialBefore;
		for (const match of visible.matchAll(/For example(?=, )/g)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const repeated = seenExample;
			seenExample = true;
			if (!repeated || !transitionPool.includes('for instance')) continue;
			for (const rank of [1, 2]) {
				const level = REVISION_LEVELS[rank]!;
				if (!(versions[level] ?? 0) || (versions[level] ?? 0) % 2 === 0) continue;
				if (rank === 1 ? !moderateStructural : !moderateStructural && !substantialStructural) continue;
				edit(rank, match.index, match[0], 'For instance', 'Transition improvement');
			}
		}
		const wording = suggestWording(visible).filter((choice) => {
			const sentence = sentences.find((span) => choice.start >= span.start && choice.start < span.end);
			if (!sentence) return false;
			const sentencePosition = offset + sentence.start;
			const prior = phraseContexts.get(choice.headword) ?? new Map<string, number>();
			phraseContexts.set(choice.headword, prior);
			const repeatedInDifferentContext = [...prior].some(([context, location]) => context !== choice.contextKey && location !== sentencePosition);
			if (!prior.has(choice.contextKey)) prior.set(choice.contextKey, sentencePosition);
			return repeatedInDifferentContext && !Array.from(line.slice(sentence.start, sentence.end).matchAll(QUALIFICATION_PATTERN)).length;
		});
		if (wording.length) {
			const change = wording[(versions.Moderate ?? 0) % wording.length]!;
			edit(1, change.start, change.original, change.replacement, 'Vocabulary');
		}
	}

	const safeEdits = (base: RevisionEdit[], candidates: RevisionEdit[]): RevisionEdit[] => {
		const selected = selectRevisionEdits(base, candidates);
		return preservesProtectedSpans(text, renderRevision(text, selected), selected, locked) ? selected : base;
	};
	const light = safeEdits([], byLevel(0));
	const moderate = safeEdits(light, byLevel(1));
	const substantial = safeEdits(moderate, byLevel(2));
	const moderateEdits = new Set(moderate);
	const fallback = !substantial.some((edit) => edit.kind === 'Sentence restructuring' && !moderateEdits.has(edit));

	return REVISION_LEVELS.map((level, index) => {
		const changes = [light, moderate, fallback ? moderate : substantial][index]!;
		return {
			level,
			edits: changes,
			text: renderRevision(text, changes),
			confidence: changes.some((edit) => edit.confidence === 'Medium') ? 'Medium' : 'High',
			fallback: level === 'Substantial' && fallback,
			ambiguousReference,
		};
	});
}
