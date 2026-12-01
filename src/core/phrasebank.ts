import { readDocxXml } from './extract';

const WORD_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export interface PhrasebankEntry {
	group: string;
	category: string;
	topic: string;
	text: string;
	pattern: boolean;
	template?: boolean;
}

function wordChildren(parent: Element, name: string): Element[] {
	return Array.from(parent.children).filter((element) => element.namespaceURI === WORD_NAMESPACE && element.localName === name);
}

function paragraphText(paragraph: Element): string {
	const parts: string[] = [];
	for (const element of Array.from(paragraph.getElementsByTagNameNS(WORD_NAMESPACE, '*'))) {
		if (element.localName === 't') parts.push(element.textContent ?? '');
		else if (element.localName === 'tab') parts.push('\t');
		else if (element.localName === 'br' || element.localName === 'cr') parts.push('\n');
	}
	return parts.join('').trim();
}

function tableText(table: Element): string {
	return wordChildren(table, 'tr').map((row) => wordChildren(row, 'tc')
		.map((cell) => wordChildren(cell, 'p').map(paragraphText).filter(Boolean).join('\n'))
		.filter(Boolean).join('\n')
	).filter(Boolean).join('\n\n');
}

export async function importPhrasebank(buffer: ArrayBuffer, fallbackCategory: string): Promise<PhrasebankEntry[]> {
	const xml = new DOMParser().parseFromString(await readDocxXml(buffer), 'application/xml');
	const body = xml.getElementsByTagNameNS(WORD_NAMESPACE, 'body')[0];
	if (!body || xml.querySelector('parsererror')) throw new Error('The Word document has no readable content.');
	let group = '';
	let category = fallbackCategory;
	let topic = '';
	const entries: PhrasebankEntry[] = [];

	for (const block of Array.from(body.children)) {
		if (block.namespaceURI !== WORD_NAMESPACE) continue;
		if (block.localName === 'tbl') {
			const text = tableText(block);
			if (text) entries.push({ group, category, topic, text, pattern: true });
		} else if (block.localName === 'p') {
			const content = paragraphText(block);
			if (!content) continue;
			const style = block.getElementsByTagNameNS(WORD_NAMESPACE, 'pStyle')[0]?.getAttributeNS(WORD_NAMESPACE, 'val');
			switch (style?.toLowerCase()) {
				case 'heading1':
					group = content;
					category = content;
					topic = '';
					break;
				case 'heading2':
					category = content;
					topic = '';
					break;
				case 'heading3':
					topic = content;
					break;
				default:
					for (const line of content.split('\n')) {
						const text = line.trim();
						if (text) entries.push({ group, category, topic, text, pattern: false });
					}
			}
		}
	}
	return entries;
}

export function mergePhrasebank(
	existing: readonly PhrasebankEntry[],
	incoming: readonly PhrasebankEntry[],
): PhrasebankEntry[] {
	const unique = new Map(existing.map((entry) => [JSON.stringify(entry), entry]));
	for (const entry of incoming) unique.set(JSON.stringify(entry), entry);
	return [...unique.values()];
}

export function searchPhrasebank(
	entries: readonly PhrasebankEntry[],
	category: string,
	query: string,
): PhrasebankEntry[] {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return entries.filter((entry) => {
		if (category && category !== entry.category) return false;
		const searchable = `${entry.group}\n${entry.category}\n${entry.topic}\n${entry.text}`.toLowerCase();
		return terms.every((term) => searchable.includes(term));
	});
}
