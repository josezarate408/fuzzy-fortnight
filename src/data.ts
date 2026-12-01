// Bundled paraphrase patterns and word banks.

import paraphraseJson from './data/paraphrases.json';
import bankJson from './data/bank.json';
import referenceSynonyms from './data/reference-synonyms.json';
import type { BankEntry, ParaphraseEntry } from './core/types';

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
