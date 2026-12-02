import { BANK, SYNONYM_BANK } from '../src/data';
import { renderRevision, reviseText, REVISION_LEVELS } from '../src/core/revision';
import { filterTemplates, readTemplates } from '../src/core/templates';
import { analyzeRevision } from '../src/core/revision-analysis';
import { revisionScore, selectRevisionEdits, preservesProtectedSpans } from '../src/core/revision-safety';
import { protectedSpans } from '../src/core/revision-protection';
import type { RevisionEdit } from '../src/core/revision';

export function runRevisionTests(
	check: (name: string, condition: boolean, detail?: string) => void,
	eq: (name: string, actual: unknown, expected: unknown) => void,
): void {
	const options = (text: string, locked = '') => reviseText(text, BANK, locked);
	const outputs = (text: string, locked = '') => options(text, locked).map((option) => option.text);
	const unchanged = (name: string, text: string) => eq(name, outputs(text), [text, text, text]);

	const clear = 'The workshop begins after lunch.';
	unchanged('revision leaves a clear sentence alone', clear);
	eq('revision generates exactly three labeled options', options(clear).map((option) => option.level), REVISION_LEVELS);
	eq('revision corrects basic spelling, agreement and punctuation', options('We has recieved the report .')[0]?.text, 'We have received the report.');
	eq('revision fixes a verb after did and preserves negation', options('We did not went to the workshop.')[0]?.text, 'We did not go to the workshop.');
	eq('light revision corrects punctuation after an introductory phrase', options('For example we kept the draft.')[0]?.text, 'For example, we kept the draft.');
	unchanged('revision preserves a Markdown references section', '## References\n\nWe has teh archival title.');
	unchanged('revision preserves the scope of a question', 'Although we had time, we missed it?');
	eq('light grammar fix is high confidence', options('We has the files.')[0]?.confidence, 'High');
	unchanged('valid subjunctive or past-tense phrasing is preserved', 'I was uncertain. If I were there, I would wait.');
	unchanged('a certain singular noun can take subjunctive were', 'If a certain sample were available, we could test it.');
	unchanged('plural agreement keeps a singular subject with a singular verb', 'A certain document was ready.');
	eq('a protected singular term remains unchanged even with a plural verb', outputs('Certain sample were available.', 'sample'), Array<string>(3).fill('Certain sample were available.'));
	eq('a reflective paragraph receives progressively stronger edits', outputs('I doubted whether certain source were useful. I was frustrated by the comments but I had expected a discussion. For example, I entered the title, and the tutor told me to check it.'), [
		'I doubted whether certain sources were useful. I was frustrated by the comments but I had expected a discussion. For example, I entered the title, and the tutor told me to check it.',
		'I doubted whether certain sources were useful. I was frustrated by the comments. However, I had expected a discussion. For example, I entered the title, and the tutor told me to check it.',
		'I doubted whether certain sources were useful. I was frustrated by the comments. However, I had expected a discussion. For example, I entered the title. The tutor told me to check it.',
	]);

	eq('revision can combine short sentences without changing the transition', outputs('We prepared the draft. However, we needed feedback.'), [
		'We prepared the draft. However, we needed feedback.',
		'We prepared the draft. However, we needed feedback.',
		'We prepared the draft; however, we needed feedback.',
	]);
	eq('revision restructures a long sentence', options('We completed the first review with the time and materials available; nevertheless, we needed another meeting before we could circulate the findings.')[1]?.text,
		'We completed the first review with the time and materials available. Nevertheless, we needed another meeting before we could circulate the findings.');
	eq('revision removes repeated articles from a paragraph', options('The the first draft was ready. We reviewed the the draft.')[0]?.text,
		'The first draft was ready. We reviewed the draft.');
	eq('revision distinguishes the levels by structure', outputs('We has reviewed teh report; however, we still need feedback. Although we faced delays, we submitted the draft.'), [
		'We have reviewed the report; however, we still need feedback. Although we faced delays, we submitted the draft.',
		'We have reviewed the report. However, we still need feedback. Although we faced delays, we submitted the draft.',
		'We have reviewed the report. However, we still need feedback. We submitted the draft, although we faced delays.',
	]);

	const paragraphs = '## Methods\r\n\r\nIn order to test the setup, we secured the sensor.\r\n\r\nThe draft was reviewed by us.\r\n';
	eq('revision preserves paragraphs, headings and line endings', options(paragraphs)[2]?.text,
		'## Methods\r\n\r\nTo test the setup, we secured the sensor.\r\n\r\nWe reviewed the draft.\r\n');
	const citation = 'We has cited Smith and Jones (2024, p. 12) and [@garcia2021].';
	eq('revision fixes surrounding prose and preserves names and citations', options(citation)[0]?.text,
		'We have cited Smith and Jones (2024, p. 12) and [@garcia2021].');
	unchanged('revision preserves quotations and marked book titles', 'The author wrote “We has teh answer.” in *The the Report*. She called it \'a a surprise\'.');
	unchanged('revision preserves dates, numbers, statistics, variables and abbreviations', 'On May 12, 2021, 3.5% of 2,000 samples met the WHO threshold for x_1.');
	unchanged('revision preserves technical content, links and DOIs', 'The study measured the hazard ratio with RT-qPCR. See https://example.org/test or doi:10.1000/182.');
	unchanged('revision preserves cautious language', 'Although we might see an effect, we could still be uncertain. The findings may suggest that the effect is small.');
	unchanged('revision preserves names and headings even when they look like errors', 'Results and Discussion\nDr. Smith spoke about the The The album.\n\n# We has the report');
	unchanged('revision preserves an unclosed Markdown code fence', '~~~text\nWe has teh report.\nThe the code is valid.');
	unchanged('revision leaves unsafe restructuring unchanged', 'Although they interviewed us, we retained the records.');
	check('unsafe substantial change falls back to the moderate result', options('Although they interviewed us, we retained the records.')[2]?.fallback === true);
	eq('user locks protect punctuation and phrases case-insensitively', options('We has the case records and teh extract.', 'we has\nteh extract')[2]?.text,
		'We has the case records and teh extract.');
	eq('user lock can cover a matched restructuring span', options('The draft was reviewed by us.', 'reviewed by us')[2]?.text,
		'The draft was reviewed by us.');
	eq('revision preserves clear wording when a dictionary has many alternatives', options('Careful clinicians use different treatments for different patients.')[2]?.text,
		'Careful clinicians use different treatments for different patients.');

	const variation = 'Although I felt nervous, I asked for help.';
	const versions = reviseText(variation, BANK, '', { Substantial: 1 });
	eq('another substantial version alters only that level', versions.map((item) => item.text), [
		variation, variation, 'I felt nervous. However, I asked for help.',
	]);
	eq('another version is deterministic', versions, reviseText(variation, BANK, '', { Substantial: 1 }));
	eq('tracked changes retain original text and reconstruct the output', renderRevision(variation, versions[2]?.edits ?? []), versions[2]?.text);
	eq('clearing tracked changes restores the exact original', renderRevision(variation, []), variation);

	const content = '## Reflection\n\nI has a draft.  \n';
	const source = JSON.stringify({ phrases: ['other local data'], templates: { Reflection: [{ title: 'Opener', text: content }] } });
	const templates = readTemplates(source);
	eq('categorized user template retains its original wording and category', templates, [{ category: 'Reflection', title: 'Opener', text: content }]);
	eq('template search matches category and body', filterTemplates(templates, 'reflection draft'), templates);
	eq('template search leaves content untouched', filterTemplates(templates, 'inexistent'), []);
	eq('array user templates retain category and alternate field names', readTemplates(JSON.stringify({
		templates: [{ name: 'Opener', content, category: 'Reflection' }],
	})), templates);
	eq('a template can be passed as input without mutating stored wording', options(templates[0]?.text ?? '')[0]?.text, '## Reflection\n\nI have a draft.  \n');
	eq('template source still matches original after paraphrasing', readTemplates(source)[0]?.text, content);

	eq('handbook agreement corrections keep the rest of the sentence unchanged', options('The data was collected from four school. Research have shown that anxiety affect achievement.')[0]?.text,
		'The data were collected from four schools. Research has shown that anxiety affects achievement.');
	eq('handbook rules correct article sound, relative pronouns, and prepositions', options('We interviewed students which attended a hour. The team depends of funding from an university.')[0]?.text,
		'We interviewed students who attended an hour. The team depends on funding from a university.');
	eq('proofreading fixes a clear conjunctive-adverb comma splice', options('The survey was useful, however it was lengthy.')[0]?.text,
		'The survey was useful; however, it was lengthy.');
	unchanged('handbook edits preserve valid subjunctives and valid uses of research as a verb',
		'We require that the intervention remain available. If each of the participants were assigned fairly, we could proceed. Teams that research have shown progress.');
	unchanged('handbook rules leave quoted grammar examples untouched', 'The example states “The data was collected from four school.”');

	const repeated = 'We used a questionnaire to collect responses. We used a standard procedure to grade them.';
	const reduced = 'We used a questionnaire to collect responses. We employed a standard procedure to grade them.';
	eq('word changes require a local repetition and retain inflection',
		reviseText(repeated, SYNONYM_BANK).map((option) => option.text), [repeated, reduced, reduced]);
	for (const source of [
		'We used a questionnaire to collect responses.',
		'The device uses power.',
		'We used a questionnaire in spring. We used the questionnaire again in fall.',
		'We used a questionnaire.\n\nWe used a standard procedure.',
		'We used a questionnaire. We may use a standard procedure.',
		'We may use a questionnaire. The term “use a questionnaire” was quoted.',
	]) {
		eq(`wording remains when variation has no safe editorial reason in ${source}`,
			reviseText(source, SYNONYM_BANK).map((option) => option.text), [source, source, source]);
	}
	eq('parallel infinitives are restored in a clearly governed list',
		options('The aim was to collect data, analyzing responses, and reporting outcomes.')[0]?.text,
		'The aim was to collect data, analyze responses, and report outcomes.');
	eq('a duplicate function word is corrected', options('We heard from from the participants.')[0]?.text, 'We heard from the participants.');
	const clearReference = 'The questionnaire was prepared. This was then distributed.';
	eq('the sole concrete antecedent can clarify a demonstrative', options(clearReference)[1]?.text,
		'The questionnaire was prepared. The questionnaire was then distributed.');
	const unclear = 'The questionnaire and the interview were available. It was brief.';
	unchanged('a pronoun with competing antecedents keeps its wording', unclear);
	check('competing antecedents are flagged for review', options(unclear).every((option) => option.ambiguousReference));

	const qualifications = 'The findings may suggest a change. I was uncertain. The study discusses an odds ratio. The results appear to show a difference. They may be associated with age.';
	unchanged('epistemic qualifications are preserved exactly', qualifications);
	const protectedExample = 'Dr. Rivera recorded 12.5% and a hazard ratio in the file named Final survey 2024.csv.\r\n\r\nWe has a clear draft.';
	const expected = 'Dr. Rivera recorded 12.5% and a hazard ratio in the file named Final survey 2024.csv.\r\n\r\nWe have a clear draft.';
	eq('quantities, file names, terminology and line endings survive nearby edits', options(protectedExample).map((option) => option.text), [expected, expected, expected]);
	const parsed = 'Dr. Rivera agreed. We left.\r\n\r\nThey stayed.';
	const analyzed = analyzeRevision(parsed, protectedSpans(parsed, ''));
	eq('paragraph and sentence boundaries ignore honorific punctuation', analyzed.map((line) => [line.paragraph, line.sentences.length]), [[0, 2], [1, 1]]);
	eq('a single CRLF preserves the paragraph boundary', analyzeRevision('We wrote.\r\nThey read.', []).map((line) => line.paragraph), [0, 0]);
	unchanged('voice changes leave a question’s emphasis intact', 'The draft was reviewed by us?');
	check('tokenization identifies a pronoun and preserves its source offset', analyzed[0]?.tokens.some((token) =>
		token.text === 'We' && token.partOfSpeech === 'pronoun' && parsed.slice(token.start, token.end) === 'We') ?? false);

	const candidate = (original: string, replacement: string, kind: RevisionEdit['kind'], confidence: RevisionEdit['confidence'] = 'Medium'): RevisionEdit =>
		({ start: 0, end: original.length, original, replacement, kind, confidence });
	eq('safety rejects a candidate that changes a factual value', revisionScore(candidate('12.5%', '14.5%', 'Grammar')), null);
	eq('safety rejects a candidate that removes uncertainty', revisionScore(candidate('may suggest', 'shows', 'Clarity')), null);
	eq('safety rejects restructuring that discards a content word', revisionScore(candidate('I recorded attendance', 'I recorded scores', 'Sentence restructuring')), null);
	const grammar = candidate('has', 'have', 'Grammar', 'High');
	eq('overlapping candidates prefer grammar even when generated last',
		selectRevisionEdits([], [candidate('has', 'holds', 'Vocabulary'), grammar]), [grammar]);
	const gap: RevisionEdit = { ...candidate(' ', '', 'Punctuation'), start: 4, end: 5 };
	check('final validation blocks edits that attach text to a locked span',
		!preservesProtectedSpans('used DOI', 'usedDOI', [gap], [{ start: 5, end: 8 }]));

	const awkwardSection = 'I would strengthen my relevance to my research section by focusing on classroom participation and the effect size.';
	eq('clarifies an awkward section description and offers an optional purpose-first rewrite', outputs(awkwardSection), [
		awkwardSection,
		'I would strengthen the section on relevance to my research by focusing on classroom participation and the effect size.',
		'To strengthen the section on relevance to my research, I would focus on classroom participation and the effect size.',
	]);
	unchanged('an explicitly quoted section title keeps its wording', 'I would improve my “Relevance to My Research” section by focusing on methods.');
	eq('purpose opening keeps a coauthor’s conditional and scope', options('We would revise the methods section by focusing on sampling.')[2]?.text, 'To revise the methods section, we would focus on sampling.');
	eq('purpose opening rejects a change in commitment', revisionScore({ ...candidate(
		'I would revise the methods section by focusing on', 'To revise the methods section, I will focus on', 'Sentence restructuring'), rule: 'purpose-opening' }), null);

	const originalFetch = global.fetch;
	try {
		global.fetch = () => { throw new Error('Network is unavailable'); };
		eq('the revision pipeline runs without network access', outputs(variation)[2], 'I asked for help, although I felt nervous.');
	} finally {
		global.fetch = originalFetch;
	}
}
