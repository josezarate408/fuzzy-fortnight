// Apply only when the construction identifies an error without guessing the
// author's intended claim, tense, pronoun antecedent, or citation style.
type Correct = (start: number, original: string, replacement: string, kind?: 'Grammar' | 'Punctuation') => void;

const PREPOSITIONS: Record<string, string> = {
	'consist': 'of',
	'consists': 'of',
	'consisted': 'of',
	'depend': 'on',
	'depends': 'on',
	'depended': 'on',
	'responsible': 'for',
};

const INFINITIVES: Record<string, string> = {
	analyzing: 'analyze', analysing: 'analyse', examining: 'examine', reviewing: 'review',
	editing: 'edit', coding: 'code', measuring: 'measure', reporting: 'report', comparing: 'compare',
};

export function correctAcademicGrammar(line: string, visible: string, correct: Correct): void {
	for (const match of visible.matchAll(/(?:^|[.!?] +)(The (?:aim|purpose) was to (?:collect|review|measure|compare|code|document) [a-z]+, )(analy[sz]ing|examining|reviewing|editing|coding|measuring|reporting|comparing)( [a-z]+, and )(analy[sz]ing|examining|reviewing|editing|coding|measuring|reporting|comparing)(?= [a-z]+[.!](?: |$))/g)) {
		const [, prefix, second, between, third] = match;
		const at = match.index + match[0].length - prefix!.length - second!.length - between!.length - third!.length;
		correct(at + prefix!.length, second!, INFINITIVES[second!]!);
		correct(at + prefix!.length + second!.length + between!.length, third!, INFINITIVES[third!]!);
	}

	for (const match of line.matchAll(/\b([Aa]n?) (hour|honest|honor|honour|heir|university|uniform|European|one-(?:time|year|day))\b/g)) {
		const [, article, word] = match;
		const expected = /^(?:hour|honest|honor|honour|heir)$/.test(word!) ? 'an' : 'a';
		const replacement = article![0] === 'A' ? expected[0]!.toUpperCase() + expected.slice(1) : expected;
		if (article !== replacement) correct(match.index, article!, replacement);
	}

	for (const match of visible.matchAll(/\b((?:[Tt]he )?data )(was|is|has)(?= (?:analysed|analyzed|collected|coded|recorded|reported|obtained|been (?:analysed|analyzed|collected|coded|recorded|reported|obtained))\b)/g)) {
		const verb = match[2]!;
		const replacement = verb === 'was' ? 'were' : verb === 'is' ? 'are' : 'have';
		correct(match.index + match[1]!.length, verb, replacement);
	}

	for (const match of visible.matchAll(/(?:^|[.!?] +)(?:(?:[Pp]revious|[Rr]ecent) )?[Rr]esearch have(?= (?:shown|found|examined|demonstrated|documented|reported)\b)/g)) {
		correct(match.index + match[0].length - 'have'.length, 'have', 'has');
	}

	for (const match of visible.matchAll(/(?:^|[.!?] +|\b(?:shown|showed|found|reported|observed|noted|demonstrated|concluded) that )(?:(?:[Aa]nxiety|[Ee]vidence|[Ff]eedback|[Ii]nformation|[Tt]he (?:study|analysis|intervention)) )(affect|reduce|improve|depend|require|remain|provide)\b/g)) {
		const verb = match[1]!;
		correct(match.index + match[0].length - verb.length, verb, verb + 's');
	}

	for (const match of visible.matchAll(/\b([Ee]ach of (?:the|these|those) (?:participants|students|responses|groups|schools|articles|items|interviews) )(were|are|have)(?= (?:selected|included|assigned|coded|rated|interviewed|observed|been)\b)/g)) {
		if (/\b(?:if|wish|as though|as if) $/i.test(visible.slice(0, match.index))) continue;
		const verb = match[2]!;
		const replacement = verb === 'were' ? 'was' : verb === 'are' ? 'is' : 'has';
		correct(match.index + match[1]!.length, verb, replacement);
	}

	for (const match of visible.matchAll(/\b((?:[Bb]oth|two|three|four|five|six|seven|eight|nine|ten) )(school|student|participant|article|interview|item|response|survey|question)(?= *[.!?,;:]| (?:in|from|across|were|are|have)\b)/g)) {
		const noun = match[2]!;
		correct(match.index + match[1]!.length, noun, noun + 's');
	}

	for (const match of visible.matchAll(/\b([Ll]ess) (?:students|participants|responses|interviews|surveys|articles|schools)\b/g)) {
		if (/\b(?:one|or|and|no|nothing) $/i.test(visible.slice(0, match.index))) continue;
		correct(match.index, match[1]!, match[1] === 'Less' ? 'Fewer' : 'fewer');
	}

	for (const match of visible.matchAll(/\b((?:[Ss]tudents|[Pp]articipants|[Tt]eachers|[Rr]espondents) )which(?= (?:attended|reported|received|completed|were|had|took|participated)\b)/g)) {
		correct(match.index + match[1]!.length, 'which', 'who');
	}

	for (const match of visible.matchAll(/\b(consist(?:s|ed)?|depend(?:s|ed)?|responsible) (from|of)\b/g)) {
		const [, head, actual] = match;
		if (head!.startsWith('consist') && actual === 'of') continue;
		if (!head!.startsWith('consist') && actual !== 'of') continue;
		correct(match.index + head!.length + 1, actual!, PREPOSITIONS[head!]!);
	}

	for (const match of visible.matchAll(/, (however|nevertheless) (?=(?:I|we|they|it|he|she) (?:was|were|had|has|have|is|are|did|could|may|might)\b)/g)) {
		const before = visible.slice(0, match.index).split(/[.!?]/).pop() ?? '';
		if (!/^\s*(?:I|We|They|He|She|It|The [a-z]+) (?:was|were|is|are|had|has|have|did)\b[^,;:]+$/.test(before)) continue;
		correct(match.index, match[0], `; ${match[1]!}, `, 'Punctuation');
	}
}
