import type { BankEntry } from './types';

interface WordingRule {
	headword: string;
	context: RegExp;
	forms: Record<string, Record<string, string>>;
}

// The reference lists related senses as well as synonyms. Each rule validates
// a particular use and inflects only the alternatives approved for that use.
const WORDING_RULES: WordingRule[] = [
	{
		headword: 'use',
		context: /\b(use|used|uses|using) (?:a|an|the) (structured method|standard procedure|coding framework|analytic framework|questionnaire|protocol)\b/gi,
		forms: {
			employ: { use: 'employ', used: 'employed', uses: 'employs', using: 'employing' },
		},
	},
	{
		headword: 'analyze',
		context: /\b(analyze|analyzed|analyzes|analyzing) the (wording|language|phrasing) (?:of|in)\b/gi,
		forms: {
			examine: { analyze: 'examine', analyzed: 'examined', analyzes: 'examines', analyzing: 'examining' },
		},
	},
	{
		headword: 'show',
		context: /\b(?:figure|diagram|example|chart) (show|shows|showed|showing) (the steps|the process|how to)\b/gi,
		forms: {
			illustrate: { show: 'illustrate', shows: 'illustrates', showed: 'illustrated', showing: 'illustrating' },
		},
	},
	{
		headword: 'improve',
		context: /\b(improve|improves|improved|improving) the (wording) of\b/gi,
		forms: {
			refine: { improve: 'refine', improves: 'refines', improved: 'refined', improving: 'refining' },
		},
	},
];

interface WordingCandidate {
	start: number;
	original: string;
	replacement: string;
	headword: string;
	contextKey: string;
}

export function contextualWording(bank: readonly BankEntry[]): (line: string) => WordingCandidate[] {
	const active = WORDING_RULES.flatMap((rule) => {
		const alternatives = new Set(bank.filter((entry) => entry.register === 'Reference' && entry.headword === rule.headword).flatMap((entry) => entry.alternatives));
		const approved = Object.entries(rule.forms).find(([word]) => alternatives.has(word));
		return approved ? [{ context: rule.context, headword: rule.headword, forms: approved[1] }] : [];
	});
	return (line) => active.flatMap(({ context, headword, forms }) => Array.from(line.matchAll(context), (match) => {
		const original = match[1]!;
		const word = forms[original.toLowerCase()]!;
		const replacement = original[0] === original[0]?.toUpperCase() ? word[0]!.toUpperCase() + word.slice(1) : word;
		return {
			start: match.index + match[0].indexOf(original),
			original, replacement, headword, contextKey: match[2]!.toLowerCase(),
		};
	})).sort((first, second) => first.start - second.start);
}
