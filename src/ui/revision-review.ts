import type { RevisionLevel, RevisionOption } from '../core/revision';

type Decision = 'accepted' | 'rejected';

export interface RevisionReview {
	original: string;
	options: RevisionOption[];
	versions: Partial<Record<RevisionLevel, number>>;
	decisions: Partial<Record<RevisionLevel, Decision>>;
	applied?: RevisionLevel;
}

export function renderRevisionReview(
	container: HTMLElement,
	review: RevisionReview,
	apply: (option: RevisionOption) => void,
	restore: () => boolean,
	setStatus: (message: string) => void,
): void {
	container.empty();
	container.createDiv({
		cls: 'reword-note',
		text: review.options.some((option) => option.edits.length)
			? 'Choose a preview below. Apply to note writes it into your note.'
			: 'The available rules found no safe edits for this text.',
	});
	const options = container.createDiv({ cls: 'reword-passage-actions', attr: { role: 'group', 'aria-label': 'Jump to a paraphrase option' } });
	for (const [index, option] of review.options.entries()) {
		const card = container.createDiv({ cls: 'reword-result-card' });
		const heading = card.createEl('h5', { text: `Option ${index + 1} — ${option.level}`, attr: { tabindex: '-1' } });
		const jump = options.createEl('button', { cls: 'reword-small-button' });
		jump.addEventListener('click', () => {
			heading.focus({ preventScroll: true });
			heading.scrollIntoView({ block: 'start' });
		});
		const indicator = card.createDiv({ cls: 'reword-note', attr: { 'aria-live': 'polite' } });
		const actions = card.createDiv({ cls: 'reword-passage-actions' });
		const clean = card.createDiv({ cls: 'reword-passage-preview' });
		const diff = card.createEl('details');
		diff.createEl('summary', { text: 'Tracked changes' });
		const changes = diff.createDiv({ cls: 'reword-passage-preview' });
		const button = (text: string) => actions.createEl('button', { text, cls: 'reword-small-button' });

		const copy = button('Copy');
		const write = button('Apply to note');
		const accept = button('Accept');
		const reject = button('Reject');
		const restoreOriginal = button('Restore original');

		const update = () => {
			const decision = review.decisions[option.level];
			const isOriginal = decision === 'rejected';
			const applied = review.applied === option.level;
			const count = isOriginal ? 0 : option.edits.length;
			jump.setText(`${option.level} · ${count ? `${count} ${count === 1 ? 'edit' : 'edits'}` : 'unchanged'}`);
			const reasons = [...new Set(option.edits.map((edit) => edit.kind))].join(', ');
			indicator.setText([
				option.edits.length ? `${option.confidence} confidence · ${reasons}` : 'Original wording',
				option.fallback ? (option.edits.length
					? 'Using the moderate revision because no further safe restructuring was found.'
					: 'No substantial revision recommended under the available rules.') : '',
				applied ? 'Applied to note.' : (decision === 'accepted' ? 'Accepted.' : (isOriginal ? 'Original restored in preview.' : '')),
			].filter(Boolean).join(' '));
			clean.setText(isOriginal ? review.original : option.text);
			changes.empty();
			if (isOriginal || !option.edits.length) {
				changes.setText('No changes in this preview.');
			} else {
				let cursor = 0;
				for (const edit of option.edits) {
					changes.createSpan({ text: review.original.slice(cursor, edit.start) });
					const title = `${edit.kind} · ${edit.confidence} confidence`;
					changes.createEl('del', { cls: 'reword-original', text: edit.original, attr: { title } });
					if (edit.replacement) changes.createEl('ins', { cls: 'reword-revision-insertion', text: edit.replacement, attr: { title } });
					cursor = edit.end;
				}
				changes.createSpan({ text: review.original.slice(cursor) });
			}
			accept.disabled = decision === 'accepted' || applied;
			reject.disabled = isOriginal || applied;
			write.disabled = isOriginal || applied;
			restoreOriginal.disabled = isOriginal && !applied;
		};

		copy.addEventListener('click', () => {
			const text = review.decisions[option.level] === 'rejected' ? review.original : option.text;
			void navigator.clipboard.writeText(text).then(
				() => setStatus('Copied to clipboard.'),
				() => setStatus('Could not copy. You can still select the clean text above.'),
			);
		});
		write.addEventListener('click', () => apply(option));
		accept.addEventListener('click', () => {
			review.decisions[option.level] = 'accepted';
			update();
		});
		reject.addEventListener('click', () => {
			review.decisions[option.level] = 'rejected';
			update();
		});
		restoreOriginal.addEventListener('click', () => {
			if (review.applied === option.level && !restore()) return;
			review.decisions[option.level] = 'rejected';
			update();
		});
		update();
	}
}
