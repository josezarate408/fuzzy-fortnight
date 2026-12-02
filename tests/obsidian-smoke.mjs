import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

// Point this script at an isolated Obsidian instance and a disposable fixture vault.
const [vaultArgument, port = '9337'] = process.argv.slice(2);
assert(vaultArgument && /^\d+$/.test(port) && Number(port) > 1024 && Number(port) <= 65535,
	'Usage: node tests/obsidian-smoke.mjs /path/to/disposable-fixture-vault [local-debug-port]');
const vault = await realpath(vaultArgument);
assert.equal(await readFile(join(vault, '.reword-smoke-fixture'), 'utf8'), 'Disposable Reword test vault\n');
const pluginPath = join(vault, '.obsidian', 'plugins', 'reword');
const manifest = JSON.parse(await readFile(join(pluginPath, 'manifest.json'), 'utf8'));
const templatePath = join(pluginPath, 'custom.json');
const originalTemplateFile = await readFile(templatePath, 'utf8');
const templateText = JSON.parse(originalTemplateFile).templates.Reflection[0].text;
const phrasebankFixture = process.env.REWORD_PHRASEBANK_FIXTURE;
const phrasebankBytes = phrasebankFixture ? (await readFile(phrasebankFixture)).toString('base64') : null;
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const page = targets.find((target) => target.url === 'app://obsidian.md/index.html');
assert(page, 'Obsidian note window');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	ws.addEventListener('open', resolve, { once: true });
	ws.addEventListener('error', reject, { once: true });
});
let id = 0;
function command(method, params = {}) {
	const call = ++id;
	return new Promise((resolve, reject) => {
		const listener = ({ data }) => {
			const message = JSON.parse(data);
			if (message.id !== call) return;
			ws.removeEventListener('message', listener);
			message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
		};
		ws.addEventListener('message', listener);
		ws.send(JSON.stringify({ id: call, method, params }));
	});
}
async function evaluate(expression) {
	const outcome = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
	if (outcome.exceptionDetails) throw Error(outcome.exceptionDetails.exception?.description ?? JSON.stringify(outcome.exceptionDetails));
	return outcome.result.value;
}
try {
	await command('Network.enable');
	await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
	console.log(await evaluate(`(async () => {
		const check = (value, label) => { if (!value) throw new Error(label); };
		const wait = async (predicate) => {
			for (let attempt = 0; attempt < 40; attempt++) {
				const result = predicate();
				if (result) return result;
				await new Promise((resolve) => setTimeout(resolve, 75));
			}
			throw new Error('Timed out waiting for Obsidian UI');
		};
		check(app.vault.adapter.getBasePath() === ${JSON.stringify(vault)}, 'The open vault must match the disposable fixture');
		await app.plugins.setEnable(true);
		await app.plugins.disablePlugin('reword');
		await app.plugins.loadManifests();
		await app.plugins.enablePlugin('reword');
		const loaded = app.plugins.plugins.reword?.manifest;
		check(loaded?.version === ${JSON.stringify(manifest.version)}, 'Production plugin version loaded');
		check(loaded?.name === ${JSON.stringify(manifest.name)}, 'Plugin display name matches the packaged manifest');
		const file = app.vault.getAbstractFileByPath('Smoke test.md');
		const leaf = app.workspace.getLeaf(false);
		await leaf.openFile(file);
		const editor = leaf.view.editor;
		const original = 'We has reviewed teh report; however, we still need feedback. Although we faced delays, we submitted the draft.';
		const full = original + '\\n';
		editor.setValue(full);
		editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: original.length });
		app.commands.executeCommandById('reword:open-panel');
		const panel = await wait(() => document.querySelector('.reword-panel'));
		check(panel.querySelector('.reword-title')?.textContent === ${JSON.stringify(manifest.name)}, 'Panel displays the plugin name');
		const button = (label, root = panel) => {
			const result = [...root.querySelectorAll('button')].find((button) => button.textContent === label);
			check(result, 'Button ' + label + ' exists');
			return result;
		};
		const press = (label, root = panel) => button(label, root).click();
		const cards = () => [...panel.querySelectorAll('.reword-results .reword-result-card')];
		const clean = (card) => card.querySelector('.reword-passage-preview').textContent;
		const type = (element, value) => {
			element.value = value;
			element.dispatchEvent(new Event('input', { bubbles: true }));
		};

		const writingActions = [...panel.querySelectorAll('.reword-writing-actions button')].map((element) => element.textContent);
		check(writingActions.join('|') === 'Academic proofread|Paraphrase', 'Two main writing actions are displayed');
		check(panel.querySelectorAll('textarea').length === 1, 'The panel only asks for the text to revise');
		const phrasebank = panel.querySelector('details.reword-section');
		check(phrasebank?.querySelector('summary').textContent === 'Phrasebank', 'Phrasebank is above the writing area');
		check(phrasebank.compareDocumentPosition(panel.querySelector('.reword-working-box')) & Node.DOCUMENT_POSITION_FOLLOWING, 'Phrasebank precedes input');
		press('Use selection');
		press('Academic proofread');
		check(cards().length === 1 && cards()[0].querySelector('h5').textContent === 'Proofread preview', 'Proofread produces one correction preview');
		check(clean(cards()[0]).includes('report; however,'), 'Proofread leaves structure unchanged');
		check(cards()[0].querySelector('mark.reword-highlight-grammar'), 'Proofread highlights grammar in the clean preview');

		press('Use selection');
		press('Paraphrase');
		check(cards().length === 3, 'Exactly three cards for a note selection');
		check(cards().map((card) => card.querySelector('h5').textContent).join('|') === 'Option 1|Option 2|Option 3', 'All previews are displayed and labeled by number');
		check(cards().every((card) => clean(card) && button('Apply to note', card)), 'Every numbered option displays its text and an Apply action');
		const [light, moderate, strong] = cards().map(clean);
		check(light === 'We have reviewed the report; however, we still need feedback. Although we faced delays, we submitted the draft.', 'Light correction');
		check(moderate.includes('report. However,'), 'Moderate restructuring');
		check(strong.includes('We submitted the draft, although'), 'Substantial restructuring');
		check(cards()[1].querySelector('mark.reword-highlight-structure'), 'Paraphrase highlights structure separately');
		check(cards()[0].querySelectorAll('del').length === 2 && cards()[0].querySelectorAll('ins').length === 2, 'Tracked changes mark exact edits');
		press('Reject', cards()[0]);
		check(clean(cards()[0]) === original, 'Reject restores original in preview');
		press('Accept', cards()[0]);
		check(clean(cards()[0]) === light, 'Accept restores the candidate in preview');
		press('Another version', cards()[2]);
		check(clean(cards()[0]) === light && clean(cards()[2]) !== strong, 'Another version varies only selected level');
		press('Apply to note', cards()[1]);
		check(editor.getValue() === moderate + '\\n', 'Apply replaces selected text in the real note');
		press('Restore original', cards()[1]);
		check(editor.getValue() === full, 'Restore returns the original note wording');
		editor.replaceRange('X', { line: 0, ch: 0 }, { line: 0, ch: 1 });
		press('Apply to note', cards()[0]);
		check(editor.getValue() === 'X' + full.slice(1), 'Stale preview cannot overwrite edited note');
		check(cards().length === 3, 'A stale target leaves copyable previews visible');

		const templateText = ${JSON.stringify(templateText)};
		phrasebank.open = true;
		check(!phrasebank.querySelector('.reword-reference-tools'), 'Phrasebank has no separate reference-tools section');
		press('Introduction templates', phrasebank);
		const search = phrasebank.querySelector('input[aria-label="Search phrasebank"]');
		const category = phrasebank.querySelector('select[aria-label="Phrasebank category"]');
		check(category.value === 'Introduction templates', 'Introduction templates has its own section');
		type(search, 'This essay argues that [claim].');
		const introduction = [...phrasebank.querySelectorAll('.reword-result-card')].find((item) => clean(item) === 'This essay argues that [claim].');
		check(introduction, 'Introduction starter matches the uploaded wording');
		editor.setValue('');
		editor.setCursor({ line: 0, ch: 0 });
		press('Insert template', introduction);
		check(editor.getValue() === 'This essay argues that [claim].', 'Introduction template inserts verbatim');
		await wait(() => [...category.options].find((option) => option.value === 'Reflection'));
		category.value = 'Reflection';
		category.dispatchEvent(new Event('change', { bubbles: true }));
		type(search, 'invented template name');
		check(panel.textContent.includes('No matching phrases.'), 'Search excludes unrelated templates');
		type(search, 'reflective opener');
		check(panel.textContent.includes('Reflective opener'), 'Search finds the preserved custom template');
		editor.setValue('');
		editor.setCursor({ line: 0, ch: 0 });
		press('Insert template');
		check(editor.getValue() === templateText, 'Template inserted verbatim with trailing whitespace');
		press('Use as paraphrase input');
		check(panel.querySelector('textarea[aria-label="Text to paraphrase"]').value === templateText, 'Explicit template action populates paraphrase input');
		press('Paraphrase');
		check(cards().length === 3 && clean(cards()[2]).includes('I asked for help, although'), 'Template text passes through the revision engine');
		check(editor.getValue() === templateText, 'Browsing and previewing do not modify the template in the note');

		const input = panel.querySelector('textarea[aria-label="Text to paraphrase"]');
		type(input, 'We has recieved the update. It may help (Lee, 2024).');
		press('Paraphrase');
		check(clean(cards()[0]) === 'We have received the update. It may help (Lee, 2024).', 'Citations and uncertainty are automatically protected');
		editor.setValue('');
		editor.setCursor({ line: 0, ch: 0 });
		press('Apply to note', cards()[0]);
		check(editor.getValue() === 'We have received the update. It may help (Lee, 2024).', 'Pasted draft can be inserted at the note cursor');

		type(input, 'The data was collected from four school. We used a questionnaire. We used a standard procedure.');
		press('Academic proofread');
		check(clean(cards()[0]) === 'The data were collected from four schools. We used a questionnaire. We used a standard procedure.', 'Academic proofread fixes agreement and keeps wording');
		press('Paraphrase');
		check(cards().length === 3 && clean(cards()[1]).includes('We employed a standard procedure.'), 'Paraphrase uses the contextual synonym bank automatically');
		check(cards()[1].querySelector('mark.reword-highlight-wording')?.textContent === 'employed', 'Contextual word changes are highlighted');
		type(input, 'The questionnaire and the interview were available. It was brief.');
		press('Paraphrase');
		check(panel.textContent.includes('Check the pronoun reference.'), 'The editor flags ambiguous references for review');
		check(clean(cards()[2]).endsWith('It was brief.'), 'The editor preserves the ambiguous text');

		type(input, 'I would strengthen my relevance to my research section by focusing on classroom participation.');
		press('Paraphrase');
		check(clean(cards()[1]).includes('the section on relevance to my research'), 'Paraphrase clarifies an awkward section description');
		check(clean(cards()[2]) === 'To strengthen the section on relevance to my research, I would focus on classroom participation.', 'Paraphrase offers a purpose-first rewrite and preserves would');

		const importFixture = ${JSON.stringify(phrasebankBytes)};
		if (importFixture) {
			phrasebank.open = true;
			const transfer = new DataTransfer();
			transfer.items.add(new File([Uint8Array.from(atob(importFixture), (character) => character.charCodeAt(0))], 'Reference.docx'));
			const picker = phrasebank.querySelector('input[type="file"][accept=".docx"]');
			picker.files = transfer.files;
			picker.dispatchEvent(new Event('change', { bubbles: true }));
			await wait(() => /Added \\d+ entries|already imported/.test(phrasebank.querySelector('[role="status"]').textContent));
			const stored = (await app.plugins.plugins.reword.loadData()).importedPhrasebank;
			check(stored.length > 20 && stored.some((entry) => entry.topic && entry.pattern), 'Word headings and phrase patterns were saved locally');
			const entry = stored.find((item) => item.topic && !item.pattern);
			category.value = entry.category;
			category.dispatchEvent(new Event('change', { bubbles: true }));
			type(search, entry.text);
			const match = [...phrasebank.querySelectorAll('.reword-result-card')].find((item) => clean(item) === entry.text);
			check(match, 'Phrasebank can filter by category and search for exact wording');
			editor.setValue('');
			editor.setCursor({ line: 0, ch: 0 });
			press('Insert phrase', match);
			check(editor.getValue() === entry.text, 'Phrasebank inserts the original wording');
		}
		return 'Obsidian smoke test passed with renderer network disabled';
	})()`));
	assert.equal(await readFile(templatePath, 'utf8'), originalTemplateFile);
	console.log('custom.json was preserved');
} finally {
	ws.close();
}
