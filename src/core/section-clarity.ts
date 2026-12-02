// The pattern is limited to unquoted descriptions of a section’s purpose.
const SECTION = /\bmy (relevance to my (?:study|research|project|analysis)) section\b/g;

export function sectionNameEdits(visible: string): { start: number; original: string; replacement: string }[] {
	return Array.from(visible.matchAll(SECTION), (match) => ({
		start: match.index,
		original: match[0],
		replacement: `the section on ${match[1]!}`,
	}));
}

export function purposeOpening(original: string): string | null {
	const match = /^(I|We) would (strengthen|improve|revise) (my relevance to my (?:study|research|project|analysis) section|(?:the|my|our) (?:discussion|methods|introduction|conclusion|literature review|background|limitations) section) by focusing on$/.exec(original);
	if (!match) return null;
	const [, subject, verb, section] = match;
	const subjectInClause = subject === 'We' ? 'we' : 'I';
	const clarified = sectionNameEdits(section!)[0]?.replacement ?? section!;
	return `To ${verb!} ${clarified}, ${subjectInClause} would focus on`;
}

export function purposeOpeningEdits(visible: string): { start: number; original: string; replacement: string }[] {
	const edits = [];
	for (const match of visible.matchAll(/(?:^|[.!?] +)((?:I|We) would (?:strengthen|improve|revise) (?:my relevance to my (?:study|research|project|analysis) section|(?:the|my|our) (?:discussion|methods|introduction|conclusion|literature review|background|limitations) section) by focusing on)(?= [a-zA-Z\0])/g)) {
		const original = match[1]!;
		const replacement = purposeOpening(original);
		if (replacement) edits.push({ start: match.index + match[0].length - original.length, original, replacement });
	}
	return edits;
}
