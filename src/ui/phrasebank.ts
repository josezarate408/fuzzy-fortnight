import type RewordPlugin from '../main';
import { importPhrasebank, mergePhrasebank, searchPhrasebank } from '../core/phrasebank';

const PAGE_SIZE = 25;

export function buildPhrasebank(
	container: HTMLElement,
	plugin: RewordPlugin,
	insert: (text: string) => void,
): HTMLDetailsElement {
	const section = container.createEl('details', { cls: 'reword-section' });
	section.createEl('summary', { text: 'Phrasebank', cls: 'reword-match-line' });

	const upload = section.createEl('button', { text: 'Import phrasebank (.docx)' });
	const picker = section.createEl('input', {
		cls: 'reword-hidden-input',
		attr: { type: 'file', accept: '.docx' },
	});
	const status = section.createDiv({ cls: 'reword-note', attr: { role: 'status' } });
	const filters = section.createDiv({ cls: 'reword-phrasebank-filters' });
	const categories = filters.createEl('select', {
		cls: 'dropdown',
		attr: { 'aria-label': 'Phrasebank category' },
	});
	const search = filters.createEl('input', {
		cls: 'reword-search-input',
		attr: { type: 'search', placeholder: 'Search phrasebank', 'aria-label': 'Search phrasebank' },
	});
	const results = section.createDiv();
	let limit = PAGE_SIZE;

	const render = () => {
		results.empty();
		const entries = plugin.data.importedPhrasebank ?? [];
		filters.hidden = entries.length === 0;
		if (!entries.length) return;
		const matches = searchPhrasebank(entries, categories.value, search.value);
		results.createDiv({
			cls: 'reword-note',
			text: !matches.length ? 'No matching phrases.' : `Showing ${Math.min(limit, matches.length)} of ${matches.length} entries.`,
		});
		let previousHeading = '';
		for (const entry of matches.slice(0, limit)) {
			const heading = [entry.category, entry.topic].filter(Boolean).join(' · ');
			if (heading !== previousHeading) {
				results.createEl('h5', { text: heading });
				previousHeading = heading;
			}
			const card = results.createDiv({ cls: 'reword-result-card' });
			if (entry.pattern) card.createDiv({ cls: 'reword-note', text: 'Phrase pattern' });
			card.createDiv({ cls: 'reword-passage-preview', text: entry.text });
			const button = card.createEl('button', { text: 'Insert phrase', cls: 'reword-small-button' });
			button.addEventListener('click', () => insert(entry.text));
		}
		if (matches.length > limit) {
			const more = results.createEl('button', { text: 'Show more' });
			more.addEventListener('click', () => {
				const firstNewIndex = limit;
				limit += PAGE_SIZE;
				render();
				results.querySelectorAll<HTMLButtonElement>('.reword-result-card button')[firstNewIndex]?.focus();
			});
		}
	};

	const refreshCategories = () => {
		const current = categories.value;
		categories.empty();
		categories.createEl('option', { text: 'All categories', value: '' });
		const categoryNames = new Set(plugin.data.importedPhrasebank?.map((entry) => entry.category));
		for (const category of categoryNames) categories.createEl('option', { text: category, value: category });
		if (categoryNames.has(current)) categories.value = current;
	};

	const filter = () => {
		limit = PAGE_SIZE;
		render();
	};
	search.addEventListener('input', filter);
	categories.addEventListener('change', filter);
	upload.addEventListener('click', () => picker.click());
	picker.addEventListener('change', () => {
		const file = picker.files?.[0];
		picker.value = '';
		if (!file) return;
		upload.disabled = true;
		void (async () => {
			try {
				const entries = await importPhrasebank(await file.arrayBuffer(), file.name.replace(/\.docx$/i, ''));
				if (!entries.length) {
					status.setText('No entries found in this document.');
					return;
				}
				const before = plugin.data.importedPhrasebank;
				const combined = mergePhrasebank(before ?? [], entries);
				const added = combined.length - (before?.length ?? 0);
				if (added === 0) {
					status.setText('This phrasebank is already imported.');
					return;
				}
				plugin.data.importedPhrasebank = combined;
				try {
					await plugin.savePluginData();
				} catch (error) {
					plugin.data.importedPhrasebank = before;
					throw error;
				}
				status.setText(`Added ${added} entries to your local phrasebank.`);
				refreshCategories();
				filter();
			} catch {
				status.setText('Could not import this file.');
			} finally {
				upload.disabled = false;
			}
		})();
	});
	refreshCategories();
	render();
	return section;
}
