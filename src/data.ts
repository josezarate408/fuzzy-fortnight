// Bundled paraphrase patterns and word banks.

import paraphraseJson from './data/paraphrases.json';
import bankJson from './data/bank.json';
import referenceSynonyms from './data/reference-synonyms.json';
import introductionTemplates from './data/introduction-templates.json';
import type { BankEntry, ParaphraseEntry } from './core/types';
import type { PhrasebankEntry } from './core/phrasebank';

interface ParaphraseShape {
	entries: ParaphraseEntry[];
}

interface BankShape {
	entries: BankEntry[];
}

const paraphraseData = paraphraseJson as ParaphraseShape;
const bankData = bankJson as BankShape;
const referenceEntries = referenceSynonyms as BankEntry[];

export const PARAPHRASES: ParaphraseEntry[] = paraphraseData.entries;
export const BANK: BankEntry[] = bankData.entries;
export const SYNONYM_BANK: BankEntry[] = [...BANK, ...referenceEntries];
export const INTRODUCTION_TEMPLATES = introductionTemplates as PhrasebankEntry[];
export const PHRASEBANK_PATTERNS: PhrasebankEntry[] = PARAPHRASES.flatMap((entry) =>
	[...new Set([entry.base, ...entry.keys, ...entry.rewordings])].map((text) => ({
		group: 'Bundled academic phrases', category: entry.category, topic: '', text, pattern: false, template: true,
	})),
);
